export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireFullAdmin, logAdminAction } from "@/lib/admin";

const MAX_GROUPS = 150;
type Risk = "HIGH" | "MEDIUM" | "LOW";
const RISK_ORDER: Record<Risk, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

// GET /api/admin/multi-accounts?kind=ALL|DEVICE|IP&q=texte&showIgnored=1
// Regroupe les comptes qui partagent le même appareil (cookie) ou la même IP.
export async function GET(req: NextRequest) {
  try {
    const auth = await requireFullAdmin();
    if (!auth) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });

    const sp = req.nextUrl.searchParams;
    const kind = (sp.get("kind") || "ALL").toUpperCase();
    const q = (sp.get("q") || "").trim().slice(0, 80);
    const showIgnored = sp.get("showIgnored") === "1";
    const empty = { groups: [], stats: { high: 0, medium: 0, low: 0, users: 0 } };

    // Recherche : on ne garde que les groupes qui contiennent un utilisateur trouvé.
    let having = Prisma.empty;
    if (q) {
      const found = await prisma.user.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
          ],
        },
        select: { id: true },
        take: 30,
      });
      if (!found.length) return NextResponse.json(empty);
      having = Prisma.sql`AND bool_or("userId" IN (${Prisma.join(found.map((f) => f.id))}))`;
    }

    const ignored = new Set((await prisma.ignoredIp.findMany({ select: { ip: true } })).map((r) => r.ip));

    const [ipKeys, devKeys] = await Promise.all([
      kind === "ALL" || kind === "IP"
        ? prisma.$queryRaw<{ k: string }[]>(Prisma.sql`
            SELECT ip AS k FROM user_devices
            WHERE ip <> 'unknown'
            GROUP BY ip
            HAVING COUNT(DISTINCT "userId") >= 2 ${having}
            ORDER BY MAX("lastSeen") DESC
            LIMIT ${MAX_GROUPS}`)
        : Promise.resolve([] as { k: string }[]),
      kind === "ALL" || kind === "DEVICE"
        ? prisma.$queryRaw<{ k: string }[]>(Prisma.sql`
            SELECT "deviceId" AS k FROM user_devices
            WHERE "deviceId" <> ''
            GROUP BY "deviceId"
            HAVING COUNT(DISTINCT "userId") >= 2 ${having}
            ORDER BY MAX("lastSeen") DESC
            LIMIT ${MAX_GROUPS}`)
        : Promise.resolve([] as { k: string }[]),
    ]);

    const ipList = ipKeys.map((r) => r.k);
    const devList = devKeys.map((r) => r.k);
    if (!ipList.length && !devList.length) return NextResponse.json(empty);

    const rows = await prisma.userDevice.findMany({
      where: {
        OR: [
          ...(ipList.length ? [{ ip: { in: ipList } }] : []),
          ...(devList.length ? [{ deviceId: { in: devList } }] : []),
        ],
      },
      select: {
        userId: true,
        ip: true,
        deviceId: true,
        hits: true,
        firstSeen: true,
        lastSeen: true,
        user: {
          select: {
            id: true, name: true, email: true, phone: true, role: true,
            isActive: true, isSuspended: true, isVerified: true,
            balance: true, createdAt: true, referredById: true,
          },
        },
      },
      take: 20000,
    });

    type GroupUser = (typeof rows)[number]["user"] & { hits: number; firstSeen: Date; lastSeen: Date; ips: string[] };

    const build = (type: "DEVICE" | "IP", key: string) => {
      const map = new Map<string, GroupUser>();
      for (const r of rows) {
        if ((type === "IP" ? r.ip : r.deviceId) !== key) continue;
        const cur = map.get(r.userId);
        if (!cur) {
          map.set(r.userId, { ...r.user, hits: r.hits, firstSeen: r.firstSeen, lastSeen: r.lastSeen, ips: [r.ip] });
        } else {
          cur.hits += r.hits;
          if (r.firstSeen < cur.firstSeen) cur.firstSeen = r.firstSeen;
          if (r.lastSeen > cur.lastSeen) cur.lastSeen = r.lastSeen;
          if (!cur.ips.includes(r.ip) && cur.ips.length < 5) cur.ips.push(r.ip);
        }
      }
      const users = Array.from(map.values()).sort((a, b) => +a.createdAt - +b.createdAt);
      const ids = new Set(users.map((u) => u.id));
      // Un compte parrainé par un autre compte du même groupe = schéma classique d'auto-parrainage.
      const referralLink = users.some((u) => u.referredById && ids.has(u.referredById));
      const risk: Risk = type === "DEVICE" || referralLink ? "HIGH" : users.length <= 4 ? "MEDIUM" : "LOW";
      const isIgnored = type === "IP" && ignored.has(key);
      const last = users.reduce((m, u) => Math.max(m, +u.lastSeen), 0);
      return { type, key, risk, referralLink, ignored: isIgnored, userCount: users.length, lastSeen: new Date(last), users };
    };

    let groups = [
      ...devList.map((k) => build("DEVICE", k)),
      ...ipList.map((k) => build("IP", k)),
    ].filter((g) => g.userCount >= 2);
    if (!showIgnored) groups = groups.filter((g) => !g.ignored);

    groups.sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || +b.lastSeen - +a.lastSeen);

    const involved = new Set<string>();
    for (const g of groups) for (const u of g.users) involved.add(u.id);

    return NextResponse.json({
      groups,
      stats: {
        high: groups.filter((g) => g.risk === "HIGH").length,
        medium: groups.filter((g) => g.risk === "MEDIUM").length,
        low: groups.filter((g) => g.risk === "LOW").length,
        users: involved.size,
      },
    });
  } catch (err) {
    console.error("Multi-accounts error:", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

const bodySchema = z.object({
  action: z.enum(["ignore", "unignore"]),
  ip: z.string().trim().min(3).max(64),
});

// Marque / démarque une IP comme "réseau partagé" (cybercafé, wifi d'école, opérateur mobile…).
export async function POST(req: NextRequest) {
  try {
    const auth = await requireFullAdmin();
    if (!auth) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });

    const { action, ip } = bodySchema.parse(await req.json());
    if (action === "ignore") {
      await prisma.ignoredIp.upsert({ where: { ip }, update: {}, create: { ip } });
    } else {
      await prisma.ignoredIp.deleteMany({ where: { ip } });
    }
    await logAdminAction(auth, action === "ignore" ? "MULTI_IP_IGNORE" : "MULTI_IP_UNIGNORE", ip, undefined, req);
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.errors[0].message }, { status: 400 });
    console.error("Multi-accounts action error:", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

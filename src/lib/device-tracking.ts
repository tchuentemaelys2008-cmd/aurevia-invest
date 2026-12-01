import { NextRequest, NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { sendPushToAdmins } from "@/lib/push";

// Cookie "appareil" : identifiant aléatoire propre au navigateur. Beaucoup plus fiable
// que l'IP seule, car en Afrique de nombreux abonnés mobiles partagent la même IP publique.
export const DEVICE_COOKIE = "aurevia-did";
const UNKNOWN_IP = "unknown";

function expandV6(ip: string): string[] | null {
  const s = ip.split("%")[0].toLowerCase();
  if (s.includes(".")) return null;
  const parts = s.split("::");
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(":") : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  if (parts.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  return [...head, ...Array(missing).fill("0"), ...tail];
}

// IPv4 telle quelle ; IPv6 réduite à son préfixe /64 (les adresses IPv6 "privacy" changent
// en permanence à l'intérieur d'un même /64, donc la même connexion).
export function normalizeIp(raw?: string | null): string {
  if (!raw) return UNKNOWN_IP;
  let ip = raw.trim();
  if (!ip) return UNKNOWN_IP;
  if (ip.toLowerCase().startsWith("::ffff:") && ip.includes(".")) ip = ip.slice(7);
  if (ip.includes(":")) {
    const g = expandV6(ip);
    if (!g) return ip.slice(0, 64);
    return g.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":") + "::/64";
  }
  return ip.slice(0, 64);
}

export function getClientIp(req: NextRequest): string {
  const h = req.headers;
  const raw =
    h.get("x-vercel-forwarded-for")?.split(",")[0] ||
    h.get("x-real-ip") ||
    h.get("x-forwarded-for")?.split(",")[0];
  return normalizeIp(raw);
}

export function getDeviceId(req: NextRequest): { id: string; isNew: boolean } {
  const existing = req.cookies.get(DEVICE_COOKIE)?.value;
  if (existing && /^[A-Za-z0-9_-]{16,40}$/.test(existing)) return { id: existing, isNew: false };
  return { id: nanoid(24), isNew: true };
}

export function setDeviceCookie(res: NextResponse, id: string) {
  res.cookies.set(DEVICE_COOKIE, id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 730, // 2 ans
    path: "/",
  });
}

/**
 * Enregistre (ou met à jour) l'IP + l'appareil vus pour cet utilisateur.
 * Ne lève jamais d'erreur : le suivi ne doit jamais bloquer une connexion.
 * throttleMs > 0 : ignore si déjà vu dans cet intervalle (appels fréquents type /api/auth/me).
 */
export async function recordDevice(req: NextRequest, userId: string, throttleMs = 0) {
  const ip = getClientIp(req);
  const { id: deviceId, isNew } = getDeviceId(req);
  const result = { ip, deviceId, isNew };
  if (ip === UNKNOWN_IP && isNew) return result;
  try {
    const key = { userId_ip_deviceId: { userId, ip, deviceId } };
    if (throttleMs > 0 && !isNew) {
      const ex = await prisma.userDevice.findUnique({ where: key, select: { lastSeen: true } });
      if (ex && Date.now() - ex.lastSeen.getTime() < throttleMs) return result;
    }
    const now = new Date();
    const userAgent = (req.headers.get("user-agent") || "").slice(0, 300) || null;
    await prisma.userDevice.upsert({
      where: key,
      create: { userId, ip, deviceId, userAgent, firstSeen: now, lastSeen: now },
      update: { lastSeen: now, hits: { increment: 1 }, userAgent },
    });
  } catch (err) {
    console.error("recordDevice error:", err);
  }
  return result;
}

/**
 * À l'inscription : prévient les admins si le nouveau compte partage l'appareil d'un autre
 * compte, ou l'IP de son parrain (auto-parrainage probable). On ne bloque rien : simple alerte.
 */
export async function flagDuplicateOnSignup(
  user: { id: string; name: string; email: string },
  ip: string,
  deviceId: string,
  referredById?: string | null
) {
  try {
    const or: { ip?: string; deviceId?: string }[] = [];
    if (deviceId) or.push({ deviceId });
    if (ip !== UNKNOWN_IP) or.push({ ip });
    if (!or.length) return;

    const [sameDevice, referrerHit] = await Promise.all([
      deviceId
        ? prisma.userDevice.findMany({
            where: { deviceId, userId: { not: user.id } },
            select: { userId: true, user: { select: { name: true, email: true } } },
            take: 10,
          })
        : Promise.resolve([]),
      referredById
        ? prisma.userDevice.findFirst({
            where: { userId: referredById, OR: or },
            select: { userId: true, user: { select: { name: true, email: true } } },
          })
        : Promise.resolve(null),
    ]);
    if (!sameDevice.length && !referrerHit) return;

    const lines: string[] = [`Nouveau compte : ${user.name} (${user.email})`];
    const seen = new Set<string>();
    for (const o of sameDevice) {
      if (seen.has(o.userId)) continue;
      seen.add(o.userId);
      lines.push(`• Même appareil que ${o.user.name} (${o.user.email})`);
    }
    if (referrerHit) lines.push(`• Parrainé par ${referrerHit.user.name} (${referrerHit.user.email}) depuis le même appareil/réseau`);
    lines.push("", "Détails : Admin → Multi-comptes");

    const admins = await prisma.user.findMany({
      where: { role: { in: ["ADMIN", "SUPER_ADMIN"] }, isActive: true },
      select: { id: true },
    });
    if (!admins.length) return;
    const title = referrerHit && !sameDevice.length ? "⚠️ Auto-parrainage probable" : "⚠️ Doublon de compte probable";
    await prisma.notification.createMany({
      data: admins.map((a) => ({ userId: a.id, title, message: lines.join("\n"), type: "warning" })),
    });
    await sendPushToAdmins({ title, body: `${user.name} (${user.email})`, url: "/admin/multi-accounts" });
  } catch (err) {
    console.error("flagDuplicateOnSignup error:", err);
  }
}

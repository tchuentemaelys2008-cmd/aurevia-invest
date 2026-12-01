export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import { getVapidPublicKey, isPushConfigured, sendPushToUser } from "@/lib/push";

// GET : état (clés VAPID configurées ?) + appareils de l'admin connecté.
export async function GET() {
  try {
    const auth = await requireAdmin();
    if (!auth) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });

    const devices = await prisma.pushSubscription.findMany({
      where: { userId: auth.userId },
      orderBy: { createdAt: "desc" },
      select: { id: true, endpoint: true, userAgent: true, createdAt: true },
    });
    return NextResponse.json({
      configured: isPushConfigured(),
      publicKey: getVapidPublicKey(),
      devices,
    });
  } catch {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("subscribe"),
    subscription: z.object({
      endpoint: z.string().url().max(1000).refine((u) => u.startsWith("https://"), "Endpoint invalide"),
      keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
    }),
  }),
  z.object({ action: z.literal("unsubscribe"), endpoint: z.string().max(1000) }),
  z.object({ action: z.literal("remove"), id: z.string().max(100) }),
  z.object({ action: z.literal("test") }),
]);

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (!auth) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });

    const body = bodySchema.parse(await req.json());

    if (body.action === "subscribe") {
      if (!isPushConfigured()) {
        return NextResponse.json({ error: "Clés VAPID non configurées sur le serveur" }, { status: 400 });
      }
      const { endpoint, keys } = body.subscription;
      const userAgent = (req.headers.get("user-agent") || "").slice(0, 300) || null;
      // Un même navigateur peut changer de compte : l'endpoint est unique, il est rattaché à l'admin actuel.
      await prisma.pushSubscription.upsert({
        where: { endpoint },
        update: { userId: auth.userId, p256dh: keys.p256dh, auth: keys.auth, userAgent },
        create: { userId: auth.userId, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent },
      });
      return NextResponse.json({ success: true });
    }

    if (body.action === "unsubscribe") {
      await prisma.pushSubscription.deleteMany({ where: { endpoint: body.endpoint, userId: auth.userId } });
      return NextResponse.json({ success: true });
    }

    if (body.action === "remove") {
      await prisma.pushSubscription.deleteMany({ where: { id: body.id, userId: auth.userId } });
      return NextResponse.json({ success: true });
    }

    // test : uniquement vers les appareils de l'admin connecté
    if (!isPushConfigured()) {
      return NextResponse.json({ error: "Clés VAPID non configurées sur le serveur" }, { status: 400 });
    }
    const r = await sendPushToUser(auth.userId, {
      title: "✅ Notifications actives",
      body: "Test réussi : vous recevrez ici l'activité du site Aurevia.",
      url: "/admin/push",
    });
    return NextResponse.json({ success: true, ...r });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.errors[0].message }, { status: 400 });
    console.error("Admin push error:", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

import webpush from "web-push";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/utils";

// Notifications push (Web Push + clés VAPID).
// Variables d'environnement : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:… ou https://…)
// Génération des clés : npx web-push generate-vapid-keys

export interface PushPayload {
  title: string;
  body: string;
  url?: string; // page ouverte au clic (ex: /admin/support)
  tag?: string; // même tag = la notification remplace la précédente
}

// "full" = ADMIN + SUPER_ADMIN (argent, comptes) ; "all" = + MODERATOR (tickets)
export type PushAudience = "full" | "all";

const ROLES: Record<PushAudience, Role[]> = {
  full: ["ADMIN", "SUPER_ADMIN"],
  all: ["ADMIN", "SUPER_ADMIN", "MODERATOR"],
};

let configured: boolean | null = null;

export function isPushConfigured(): boolean {
  if (configured !== null) return configured;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (configured = false);
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@aurevia-invest.online", pub, priv);
    configured = true;
  } catch (err) {
    console.error("VAPID configuration invalid:", err);
    configured = false;
  }
  return configured;
}

export function getVapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

interface SubRow { id: string; endpoint: string; p256dh: string; auth: string }

async function deliver(subs: SubRow[], payload: PushPayload) {
  if (!subs.length || !isPushConfigured()) return { sent: 0, failed: 0 };
  const body = JSON.stringify({
    title: payload.title.slice(0, 80),
    body: payload.body.slice(0, 220),
    url: payload.url || "/admin/dashboard",
    tag: payload.tag,
  });
  const gone: string[] = [];
  const results = await Promise.allSettled(
    subs.map((s) =>
      webpush
        .sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
          TTL: 60 * 60 * 12,
          urgency: "high",
          timeout: 5000,
        })
        .catch((err: { statusCode?: number }) => {
          // 404/410 : l'abonnement n'existe plus (app désinstallée, permission retirée) → on le supprime.
          if (err?.statusCode === 404 || err?.statusCode === 410) gone.push(s.id);
          throw err;
        })
    )
  );
  if (gone.length) await prisma.pushSubscription.deleteMany({ where: { id: { in: gone } } }).catch(() => {});
  const sent = results.filter((r) => r.status === "fulfilled").length;
  return { sent, failed: results.length - sent };
}

/** Envoie une notification push aux appareils abonnés des admins. Ne lève JAMAIS d'erreur. */
export async function sendPushToAdmins(payload: PushPayload, audience: PushAudience = "full") {
  try {
    if (!isPushConfigured()) return;
    const subs = await prisma.pushSubscription.findMany({
      where: { user: { role: { in: ROLES[audience] }, isActive: true, isSuspended: false } },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
      take: 300,
    });
    await deliver(subs, payload);
  } catch (err) {
    console.error("sendPushToAdmins error:", err);
  }
}

/** Envoie une notification push aux appareils d'un seul utilisateur (test). */
export async function sendPushToUser(userId: string, payload: PushPayload) {
  try {
    const subs = await prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    return await deliver(subs, payload);
  } catch (err) {
    console.error("sendPushToUser error:", err);
    return { sent: 0, failed: 0 };
  }
}

// ── Évènements du site ────────────────────────────────────────────────────────

/** Un pass vient d'être acheté / activé (solde ou paiement mobile). */
export async function pushPassPurchase(userId: string, passName: string | undefined, amount: number, method: string) {
  try {
    if (!isPushConfigured()) return;
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    await sendPushToAdmins({
      title: "🛒 Nouveau pass acheté",
      body: `${u?.name ?? "Utilisateur"} (${u?.email ?? "?"}) — ${passName ?? "Pass"} · ${formatCurrency(amount)} · ${method}`,
      url: "/admin/payments",
    });
  } catch (err) {
    console.error("pushPassPurchase error:", err);
  }
}

/** Un dépôt de solde vient d'être confirmé. */
export async function pushDeposit(userId: string, amount: number) {
  try {
    if (!isPushConfigured()) return;
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    await sendPushToAdmins({
      title: "💰 Dépôt confirmé",
      body: `${u?.name ?? "Utilisateur"} (${u?.email ?? "?"}) — ${formatCurrency(amount)}`,
      url: "/admin/payments",
    });
  } catch (err) {
    console.error("pushDeposit error:", err);
  }
}

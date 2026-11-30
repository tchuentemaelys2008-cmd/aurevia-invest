export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// Léger et SANS effet de bord (contrairement à GET /api/notifications qui marque
// tout comme lu) : sert uniquement au clignotement de la cloche.
export async function GET() {
  try {
    const auth = await getAuthUser();
    if (!auth) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

    const [count, latest] = await Promise.all([
      prisma.notification.count({ where: { userId: auth.userId, isRead: false } }),
      prisma.notification.findFirst({
        where: { userId: auth.userId, isRead: false },
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, message: true, type: true, createdAt: true },
      }),
    ]);

    return NextResponse.json({ count, latest });
  } catch {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

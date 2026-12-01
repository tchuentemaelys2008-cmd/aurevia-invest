export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthUser } from "@/lib/auth";

async function requireAdmin() {
  const auth = await getAuthUser();
  if (!auth || !["ADMIN", "SUPER_ADMIN"].includes(auth.role)) return null;
  return auth;
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { title, message, type = "info", targetEmail } = await req.json();
  if (!title || !message) return NextResponse.json({ error: "Titre et message requis" }, { status: 400 });

  const email = typeof targetEmail === "string" ? targetEmail.toLowerCase().trim() : "";
  let targetUserId: string | undefined;

  if (email) {
    const target = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!target) return NextResponse.json({ error: "Aucun utilisateur avec cet email" }, { status: 404 });
    targetUserId = target.id;
    await prisma.notification.create({ data: { userId: target.id, title, message, type } });
  } else {
    const users = await prisma.user.findMany({ where: { isActive: true }, select: { id: true } });
    await prisma.notification.createMany({ data: users.map((u) => ({ userId: u.id, title, message, type })) });
  }

  await prisma.adminLog.create({ data: { adminId: auth.userId, adminEmail: auth.email, action: email ? "SEND_NOTIF_TARGETED" : "SEND_NOTIF_GLOBAL", details: { title, message, targetEmail: email || undefined, targetUserId } } });
  return NextResponse.json({ success: true });
}

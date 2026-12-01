export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, signToken } from "@/lib/auth";
import { rateLimit } from "@/lib/admin";
import { recordDevice, setDeviceCookie, flagDuplicateOnSignup } from "@/lib/device-tracking";
import { sendPushToAdmins } from "@/lib/push";
import { z } from "zod";
import { nanoid } from "nanoid";

const schema = z.object({
  name: z.string().min(2, "Nom trop court").max(80, "Nom trop long"),
  email: z.string().email("Email invalide").transform((v) => v.trim().toLowerCase()),
  phone: z.string().max(30).optional(),
  password: z.string().min(8, "Mot de passe trop court").max(128),
  referralCode: z.string().max(20).optional(),
});

export async function POST(req: NextRequest) {
  try {
    // Throttle mass account creation (per IP).
    const limited = rateLimit(req, "register", 6, 60_000);
    if (limited) return limited;

    const body = await req.json();
    const data = schema.parse(body);

    const existing = await prisma.user.findFirst({
      where: { OR: [{ email: data.email }, ...(data.phone ? [{ phone: data.phone }] : [])] },
    });
    if (existing) return NextResponse.json({ error: "Email ou téléphone déjà utilisé" }, { status: 400 });

    let referredById: string | undefined;
    if (data.referralCode) {
      const referrer = await prisma.user.findUnique({ where: { referralCode: data.referralCode } });
      if (referrer) referredById = referrer.id;
    }

    const hashedPassword = await hashPassword(data.password);
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone,
        password: hashedPassword,
        referralCode: nanoid(8).toUpperCase(),
        referredById,
      },
    });

    // La commission parrainage sera versée au moment de l'achat du pass

    // Message de bienvenue (notification persistante, visible dans la cloche).
    await prisma.notification.create({
      data: {
        userId: user.id,
        title: "Bienvenue sur Aurevia Invest 🎉",
        message: `Bonjour ${user.name} ! Votre compte est créé. Achetez un pass pour démarrer vos revenus quotidiens. Une question ? Ouvrez un ticket depuis la page Support. Bonne route avec Aurevia 🚀`,
        type: "success",
      },
    }).catch(() => {});

    const token = signToken({ userId: user.id, email: user.email, role: user.role });
    const response = NextResponse.json({ success: true, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
    response.cookies.set("auth-token", token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 604800 });

    // Détection multi-comptes : mémorise l'IP + l'appareil et alerte les admins si doublon probable.
    const dev = await recordDevice(req, user.id);
    if (dev.isNew) setDeviceCookie(response, dev.deviceId);
    await flagDuplicateOnSignup(user, dev.ip, dev.deviceId, referredById);
    await sendPushToAdmins({ title: "👤 Nouveau compte", body: `${user.name} (${user.email})`, url: "/admin/users" });
    return response;
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.errors[0].message }, { status: 400 });
    console.error(err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

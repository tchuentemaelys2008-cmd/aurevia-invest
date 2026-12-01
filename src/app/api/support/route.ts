export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendPushToAdmins } from "@/lib/push";
import { z } from "zod";

const schema = z.object({
  subject: z.string().trim().min(3, "Sujet trop court").max(120),
  message: z.string().trim().min(5, "Message trop court").max(2000),
  category: z.string().trim().max(60).optional(),
});

// Anti-spam : chaque ticket notifie toute l'équipe admin.
const MAX_TICKETS_PER_HOUR = 5;

// Liste des tickets de l'utilisateur connecté.
export async function GET() {
  try {
    const auth = await getAuthUser();
    if (!auth) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

    const tickets = await prisma.supportTicket.findMany({
      where: { userId: auth.userId },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: {
        id: true,
        subject: true,
        category: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    });
    return NextResponse.json({ tickets });
  } catch {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

// Création d'un ticket.
export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthUser();
    if (!auth) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

    const body = await req.json();
    const { subject, message, category } = schema.parse(body);

    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: { name: true, email: true, isVerified: true },
    });
    if (!user) return NextResponse.json({ error: "Utilisateur introuvable" }, { status: 404 });

    const recent = await prisma.supportTicket.count({
      where: { userId: auth.userId, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
    });
    if (recent >= MAX_TICKETS_PER_HOUR) {
      return NextResponse.json({ error: "Trop de tickets envoyés. Réessayez dans une heure." }, { status: 429 });
    }

    const ticket = await prisma.supportTicket.create({
      data: {
        userId: auth.userId,
        subject,
        category: category || null,
        priority: user.isVerified,
        messages: { create: { senderId: auth.userId, isAdmin: false, message } },
      },
      select: { id: true },
    });

    // Notifie l'équipe admin (la cloche clignote + badge dans Admin → Support).
    const admins = await prisma.user.findMany({
      where: { role: { in: ["ADMIN", "SUPER_ADMIN", "MODERATOR"] }, isActive: true },
      select: { id: true },
    });
    const priority = user.isVerified ? "⭐ PRIORITAIRE " : "";
    const cat = category ? `[${category}] ` : "";
    if (admins.length) {
      await prisma.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          title: `🎫 ${priority}Ticket: ${cat}${subject}`,
          message: `De ${user.name} (${user.email})\n\n${message.slice(0, 300)}${message.length > 300 ? "…" : ""}\n\nRépondre : Admin → Support`,
          type: "ticket",
        })),
      });
    }

    // Push (PWA) : tickets → tous les admins, modérateurs inclus.
    await sendPushToAdmins(
      { title: `🎫 ${priority}Nouveau ticket`, body: `${user.name} : ${cat}${subject}`, url: "/admin/support", tag: `ticket-${ticket.id}` },
      "all"
    );

    await prisma.adminLog.create({
      data: {
        adminId: auth.userId,
        adminEmail: user.email,
        adminRole: "USER",
        action: "SUPPORT_TICKET",
        target: subject,
        details: { ticketId: ticket.id, category: category || null, priority: user.isVerified },
      },
    }).catch(() => {});

    await prisma.notification.create({
      data: {
        userId: auth.userId,
        title: "Ticket envoyé ✅",
        message: `Votre demande « ${subject} » a bien été transmise à notre équipe. Vous serez notifié dès qu'une réponse sera publiée.`,
        type: "success",
      },
    });

    return NextResponse.json({ success: true, ticketId: ticket.id });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.errors[0].message }, { status: 400 });
    console.error("Support ticket error:", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

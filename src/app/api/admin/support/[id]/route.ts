export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reply"), message: z.string().trim().min(1, "Réponse vide").max(2000) }),
  z.object({ action: z.literal("close") }),
  z.object({ action: z.literal("reopen") }),
]);

// Ticket + fil complet + infos de l'utilisateur.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await requireAdmin();
    if (!auth) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });

    const ticket = await prisma.supportTicket.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        subject: true,
        category: true,
        status: true,
        priority: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { id: true, name: true, email: true, phone: true, isVerified: true } },
        messages: {
          orderBy: { createdAt: "asc" },
          select: { id: true, isAdmin: true, message: true, createdAt: true },
        },
      },
    });
    if (!ticket) return NextResponse.json({ error: "Ticket introuvable" }, { status: 404 });
    return NextResponse.json({ ticket });
  } catch {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

// Actions admin : répondre, clôturer, rouvrir.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await requireAdmin();
    if (!auth) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });

    const body = bodySchema.parse(await req.json());

    const ticket = await prisma.supportTicket.findUnique({
      where: { id: params.id },
      select: { id: true, userId: true, subject: true, status: true },
    });
    if (!ticket) return NextResponse.json({ error: "Ticket introuvable" }, { status: 404 });

    if (body.action === "reply") {
      if (ticket.status === "CLOSED") {
        return NextResponse.json({ error: "Ticket fermé : rouvrez-le avant de répondre." }, { status: 400 });
      }
      await prisma.$transaction([
        prisma.supportMessage.create({
          data: { ticketId: ticket.id, senderId: auth.userId, isAdmin: true, message: body.message },
        }),
        prisma.supportTicket.update({ where: { id: ticket.id }, data: { status: "ANSWERED" } }),
        // La cloche de l'utilisateur clignote et la réponse est lisible dans ses notifications.
        prisma.notification.create({
          data: {
            userId: ticket.userId,
            title: "💬 Réponse à votre ticket",
            message: `« ${ticket.subject} »\n\n${body.message}`,
            type: "support",
          },
        }),
      ]);
      await logAdminAction(auth, "SUPPORT_REPLY", ticket.subject, { ticketId: ticket.id }, req);
      return NextResponse.json({ success: true, status: "ANSWERED" });
    }

    if (body.action === "close") {
      await prisma.$transaction([
        prisma.supportTicket.update({ where: { id: ticket.id }, data: { status: "CLOSED" } }),
        prisma.notification.create({
          data: {
            userId: ticket.userId,
            title: "Ticket clôturé",
            message: `Votre ticket « ${ticket.subject} » a été clôturé. Besoin d'autre chose ? Ouvrez un nouveau ticket depuis la page Support.`,
            type: "info",
          },
        }),
      ]);
      await logAdminAction(auth, "SUPPORT_CLOSE", ticket.subject, { ticketId: ticket.id }, req);
      return NextResponse.json({ success: true, status: "CLOSED" });
    }

    // reopen : retourne dans la file "OPEN" si le dernier mot est à l'utilisateur, sinon "ANSWERED".
    const last = await prisma.supportMessage.findFirst({
      where: { ticketId: ticket.id },
      orderBy: { createdAt: "desc" },
      select: { isAdmin: true },
    });
    const status = last?.isAdmin ? "ANSWERED" : "OPEN";
    await prisma.supportTicket.update({ where: { id: ticket.id }, data: { status } });
    await logAdminAction(auth, "SUPPORT_REOPEN", ticket.subject, { ticketId: ticket.id }, req);
    return NextResponse.json({ success: true, status });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.errors[0].message }, { status: 400 });
    console.error("Admin support action error:", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

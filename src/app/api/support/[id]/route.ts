export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendPushToAdmins } from "@/lib/push";
import { z } from "zod";

const replySchema = z.object({
  message: z.string().trim().min(1, "Message vide").max(2000),
});

// Fil de discussion d'un ticket (uniquement le propriétaire).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await getAuthUser();
    if (!auth) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

    const ticket = await prisma.supportTicket.findFirst({
      where: { id: params.id, userId: auth.userId },
      select: {
        id: true,
        subject: true,
        category: true,
        status: true,
        createdAt: true,
        updatedAt: true,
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

// L'utilisateur ajoute un message : le ticket repasse "en attente de réponse admin".
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await getAuthUser();
    if (!auth) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

    const { message } = replySchema.parse(await req.json());

    const ticket = await prisma.supportTicket.findFirst({
      where: { id: params.id, userId: auth.userId },
      select: { id: true, status: true, subject: true, user: { select: { name: true } } },
    });
    if (!ticket) return NextResponse.json({ error: "Ticket introuvable" }, { status: 404 });
    if (ticket.status === "CLOSED") {
      return NextResponse.json({ error: "Ce ticket est fermé. Ouvrez-en un nouveau." }, { status: 400 });
    }

    await prisma.$transaction([
      prisma.supportMessage.create({
        data: { ticketId: ticket.id, senderId: auth.userId, isAdmin: false, message },
      }),
      prisma.supportTicket.update({ where: { id: ticket.id }, data: { status: "OPEN" } }),
    ]);

    await sendPushToAdmins(
      { title: "💬 Réponse sur un ticket", body: `${ticket.user.name} — ${ticket.subject}`, url: "/admin/support", tag: `ticket-${ticket.id}` },
      "all"
    );

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.errors[0].message }, { status: 400 });
    console.error("Support reply error:", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

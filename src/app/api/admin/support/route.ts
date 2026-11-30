export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";

const STATUSES = ["OPEN", "ANSWERED", "CLOSED"] as const;

// GET /api/admin/support?summary=1            → { open }  (badge clignotant du menu)
// GET /api/admin/support?status=OPEN|ANSWERED|CLOSED|ALL&q=texte → liste des tickets
export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (!auth) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });

    const sp = req.nextUrl.searchParams;

    if (sp.get("summary")) {
      const open = await prisma.supportTicket.count({ where: { status: "OPEN" } });
      return NextResponse.json({ open });
    }

    const statusParam = (sp.get("status") || "OPEN").toUpperCase();
    const q = (sp.get("q") || "").trim().slice(0, 80);

    const where: Prisma.SupportTicketWhereInput = {};
    if ((STATUSES as readonly string[]).includes(statusParam)) where.status = statusParam;
    if (q) {
      where.OR = [
        { subject: { contains: q, mode: "insensitive" } },
        { user: { name: { contains: q, mode: "insensitive" } } },
        { user: { email: { contains: q, mode: "insensitive" } } },
      ];
    }

    const [rows, grouped] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        // File d'attente : prioritaires d'abord, puis les plus anciens ; ailleurs les plus récents.
        orderBy: statusParam === "OPEN" ? [{ priority: "desc" }, { updatedAt: "asc" }] : [{ updatedAt: "desc" }],
        take: 100,
        select: {
          id: true,
          subject: true,
          category: true,
          status: true,
          priority: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { id: true, name: true, email: true } },
          messages: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { message: true, isAdmin: true, createdAt: true },
          },
          _count: { select: { messages: true } },
        },
      }),
      prisma.supportTicket.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);

    const counts = { OPEN: 0, ANSWERED: 0, CLOSED: 0 } as Record<string, number>;
    for (const g of grouped) counts[g.status] = g._count._all;

    const tickets = rows.map(({ messages, _count, ...t }) => ({
      ...t,
      messageCount: _count.messages,
      lastMessage: messages[0]
        ? { message: messages[0].message.slice(0, 140), isAdmin: messages[0].isAdmin, createdAt: messages[0].createdAt }
        : null,
    }));

    return NextResponse.json({ tickets, counts });
  } catch (err) {
    console.error("Admin support list error:", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

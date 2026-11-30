"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { LifeBuoy, Search, Send, ArrowLeft, CheckCircle2, RotateCcw, Star, Mail, Phone, BadgeCheck, Inbox } from "lucide-react";
import toast from "react-hot-toast";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n";
import { BlinkingBadge } from "@/components/ui/NotificationBell";

type Status = "OPEN" | "ANSWERED" | "CLOSED";
type Filter = Status | "ALL";

interface TicketRow {
  id: string;
  subject: string;
  category: string | null;
  status: Status;
  priority: boolean;
  createdAt: string;
  updatedAt: string;
  user: { id: string; name: string; email: string };
  messageCount: number;
  lastMessage: { message: string; isAdmin: boolean; createdAt: string } | null;
}
interface Msg { id: string; isAdmin: boolean; message: string; createdAt: string }
interface TicketDetail {
  id: string;
  subject: string;
  category: string | null;
  status: Status;
  priority: boolean;
  createdAt: string;
  updatedAt: string;
  user: { id: string; name: string; email: string; phone: string | null; isVerified: boolean };
  messages: Msg[];
}

const REFRESH_MS = 30_000;
// Prévient le menu admin (badge clignotant) qu'il doit se rafraîchir tout de suite.
const notifyLayout = () => window.dispatchEvent(new Event("aurevia:admin-support-refresh"));

export default function AdminSupportPage() {
  const { lang } = useLanguage();
  const tr = (fr: string, en: string) => (lang === "fr" ? fr : en);
  const dateFmt = new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  const fmt = (d: string) => dateFmt.format(new Date(d));

  const [filter, setFilter] = useState<Filter>("OPEN");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({ OPEN: 0, ANSWERED: 0, CLOSED: 0 });
  const [loadingList, setLoadingList] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<TicketDetail | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [acting, setActing] = useState(false);

  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;
  const bottomRef = useRef<HTMLDivElement>(null);

  const statusMeta: Record<Status, { label: string; cls: string }> = {
    OPEN: { label: tr("À traiter", "To handle"), cls: "bg-red-500/15 text-red-400 border-red-500/30" },
    ANSWERED: { label: tr("Répondu", "Answered"), cls: "bg-[#3b6fd4]/15 text-[#7d9be8] border-[#3b6fd4]/30" },
    CLOSED: { label: tr("Fermé", "Closed"), cls: "bg-white/5 text-white/40 border-white/10" },
  };

  // Recherche avec petit délai pour ne pas interroger l'API à chaque frappe.
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadList = useCallback(async (silent = false) => {
    if (!silent) setLoadingList(true);
    try {
      const res = await fetch(`/api/admin/support?status=${filter}&q=${encodeURIComponent(q)}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const d = await res.json();
      setTickets(d.tickets || []);
      if (d.counts) setCounts(d.counts);
    } catch {
      if (!silent) toast.error(tr("Impossible de charger les tickets", "Could not load tickets"));
    } finally {
      if (!silent) setLoadingList(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, q]);

  const loadThread = useCallback(async (id: string, silent = false) => {
    if (!silent) setLoadingThread(true);
    try {
      const res = await fetch(`/api/admin/support/${id}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const d = await res.json();
      if (selectedRef.current === id) setThread(d.ticket);
    } catch {
      if (!silent) toast.error(tr("Impossible de charger le ticket", "Could not load the ticket"));
    } finally {
      if (!silent) setLoadingThread(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { loadList(); }, [loadList]);

  useEffect(() => {
    if (!selectedId) return;
    setThread(null);
    setReply("");
    loadThread(selectedId);
  }, [selectedId, loadThread]);

  // Rafraîchissement automatique (liste + ticket ouvert) quand l'onglet est visible.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      loadList(true);
      if (selectedRef.current) loadThread(selectedRef.current, true);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [loadList, loadThread]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [thread?.messages.length, thread?.id]);

  const act = async (body: { action: "reply"; message: string } | { action: "close" } | { action: "reopen" }) => {
    if (!selectedId) return false;
    const res = await fetch(`/api/admin/support/${selectedId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(d.error || tr("Erreur", "Error")); return false; }
    await Promise.all([loadThread(selectedId, true), loadList(true)]);
    notifyLayout();
    return true;
  };

  const sendReply = async () => {
    const message = reply.trim();
    if (!message || sending) return;
    setSending(true);
    const ok = await act({ action: "reply", message });
    if (ok) { setReply(""); toast.success(tr("Réponse envoyée à l'utilisateur", "Reply sent to the user")); }
    setSending(false);
  };

  const closeTicket = async () => {
    if (!window.confirm(tr("Fermer ce ticket ? L'utilisateur sera notifié.", "Close this ticket? The user will be notified."))) return;
    setActing(true);
    if (await act({ action: "close" })) toast.success(tr("Ticket fermé", "Ticket closed"));
    setActing(false);
  };

  const reopenTicket = async () => {
    setActing(true);
    if (await act({ action: "reopen" })) toast.success(tr("Ticket rouvert", "Ticket reopened"));
    setActing(false);
  };

  const tabs: { key: Filter; label: string; count?: number }[] = [
    { key: "OPEN", label: tr("À traiter", "To handle"), count: counts.OPEN },
    { key: "ANSWERED", label: tr("Répondus", "Answered"), count: counts.ANSWERED },
    { key: "CLOSED", label: tr("Fermés", "Closed"), count: counts.CLOSED },
    { key: "ALL", label: tr("Tous", "All") },
  ];

  return (
    <div className="p-4 lg:p-6 h-[calc(100dvh-3.5rem)] lg:h-screen flex flex-col gap-4">
      {/* En-tête */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-9 h-9 bg-[#3b6fd4]/20 rounded-xl flex items-center justify-center"><LifeBuoy size={18} className="text-[#3b6fd4]" /></div>
        <div className="mr-auto">
          <h1 className="font-display font-bold text-white text-lg">Support</h1>
          <p className="text-white/40 text-xs">{tr("Tickets des utilisateurs : consultez et répondez", "User tickets: read and reply")}</p>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid lg:grid-cols-[360px_1fr] gap-4">
        {/* ── Liste ── */}
        <section className={cn("flex flex-col min-h-0 bg-[#0c1428] border border-white/10 rounded-2xl overflow-hidden", selectedId && "hidden lg:flex")}>
          <div className="p-3 space-y-3 border-b border-white/5">
            <div className="flex gap-1 overflow-x-auto">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setFilter(t.key)}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all",
                    filter === t.key ? "bg-[#3b6fd4] text-white" : "text-white/40 hover:text-white hover:bg-white/5"
                  )}
                >
                  {t.label}
                  {t.count !== undefined && t.count > 0 && (
                    t.key === "OPEN" && filter !== "OPEN"
                      ? <BlinkingBadge count={t.count} className="ml-0 h-4 min-w-[16px] text-[9px]" />
                      : <span className="text-[10px] opacity-70">{t.count}</span>
                  )}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tr("Rechercher (sujet, nom, email)", "Search (subject, name, email)")}
                className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-white text-sm placeholder:text-white/30 outline-none focus:border-[#3b6fd4]/50"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-white/5">
            {loadingList ? (
              [...Array(5)].map((_, i) => <div key={i} className="skeleton h-20 m-3 rounded-xl" />)
            ) : tickets.length === 0 ? (
              <div className="text-center py-14 px-4">
                <Inbox size={28} className="mx-auto text-white/20 mb-2" />
                <p className="text-sm text-white/40">{tr("Aucun ticket", "No tickets")}</p>
              </div>
            ) : (
              tickets.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSelectedId(t.id)}
                  className={cn("w-full text-left p-3.5 hover:bg-white/5 transition-all", selectedId === t.id && "bg-[#3b6fd4]/10")}
                >
                  <div className="flex items-start gap-2">
                    <p className="flex-1 min-w-0 text-sm font-semibold text-white truncate">
                      {t.priority && <Star size={12} className="inline -mt-0.5 mr-1 text-yellow-400 fill-yellow-400" />}
                      {t.subject}
                    </p>
                    <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full border flex-shrink-0", statusMeta[t.status].cls)}>
                      {statusMeta[t.status].label}
                    </span>
                  </div>
                  <p className="text-xs text-white/50 mt-0.5 truncate">{t.user.name} · {t.user.email}</p>
                  {t.lastMessage && (
                    <p className="text-xs text-white/35 mt-1 line-clamp-2">
                      {t.lastMessage.isAdmin ? tr("Vous : ", "You: ") : ""}{t.lastMessage.message}
                    </p>
                  )}
                  <p className="text-[10px] text-white/25 mt-1.5">
                    {t.category ? `${t.category} · ` : ""}{t.messageCount} msg · {fmt(t.updatedAt)}
                  </p>
                </button>
              ))
            )}
          </div>
        </section>

        {/* ── Fil de discussion ── */}
        <section className={cn("flex flex-col min-h-0 bg-[#0c1428] border border-white/10 rounded-2xl overflow-hidden", !selectedId && "hidden lg:flex")}>
          {!selectedId ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
              <LifeBuoy size={32} className="text-white/15 mb-3" />
              <p className="text-sm text-white/40">{tr("Sélectionnez un ticket pour lire la conversation et répondre.", "Select a ticket to read the conversation and reply.")}</p>
            </div>
          ) : loadingThread || !thread ? (
            <div className="p-4 space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-16 rounded-xl" />)}</div>
          ) : (
            <>
              <div className="p-4 border-b border-white/5 space-y-2">
                <div className="flex items-start gap-2">
                  <button onClick={() => { setSelectedId(null); setThread(null); }} className="lg:hidden mt-0.5 text-white/50 hover:text-white" aria-label={tr("Retour", "Back")}>
                    <ArrowLeft size={18} />
                  </button>
                  <div className="flex-1 min-w-0">
                    <h2 className="font-display font-bold text-white text-base break-words">
                      {thread.priority && <Star size={14} className="inline -mt-0.5 mr-1 text-yellow-400 fill-yellow-400" />}
                      {thread.subject}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-white/45">
                      <span className="inline-flex items-center gap-1">
                        {thread.user.name}
                        {thread.user.isVerified && <BadgeCheck size={13} className="text-emerald-400" />}
                      </span>
                      <span className="inline-flex items-center gap-1"><Mail size={12} />{thread.user.email}</span>
                      {thread.user.phone && <span className="inline-flex items-center gap-1"><Phone size={12} />{thread.user.phone}</span>}
                      {thread.category && <span>· {thread.category}</span>}
                    </div>
                  </div>
                  <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full border flex-shrink-0", statusMeta[thread.status].cls)}>
                    {statusMeta[thread.status].label}
                  </span>
                </div>
                <div className="flex justify-end">
                  {thread.status === "CLOSED" ? (
                    <button onClick={reopenTicket} disabled={acting} className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/60 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg px-3 py-1.5 transition-all disabled:opacity-50">
                      <RotateCcw size={13} /> {tr("Rouvrir", "Reopen")}
                    </button>
                  ) : (
                    <button onClick={closeTicket} disabled={acting} className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300 bg-emerald-400/10 hover:bg-emerald-400/15 border border-emerald-400/20 rounded-lg px-3 py-1.5 transition-all disabled:opacity-50">
                      <CheckCircle2 size={13} /> {tr("Fermer le ticket", "Close ticket")}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {thread.messages.map((m) => (
                  <div key={m.id} className={cn("flex", m.isAdmin ? "justify-end" : "justify-start")}>
                    <div className={cn(
                      "max-w-[85%] rounded-2xl px-4 py-2.5 border",
                      m.isAdmin ? "bg-[#3b6fd4]/20 border-[#3b6fd4]/30 rounded-br-md" : "bg-white/5 border-white/10 rounded-bl-md"
                    )}>
                      <p className="text-[10px] font-semibold mb-0.5 text-white/40">
                        {m.isAdmin ? tr("Équipe support", "Support team") : thread.user.name} · {fmt(m.createdAt)}
                      </p>
                      <p className="text-sm text-white whitespace-pre-wrap break-words">{m.message}</p>
                    </div>
                  </div>
                ))}
                <div ref={bottomRef} />
              </div>

              <div className="p-3 border-t border-white/5">
                {thread.status === "CLOSED" ? (
                  <p className="text-xs text-white/40 text-center py-2">{tr("Ticket fermé. Rouvrez-le pour répondre.", "Ticket closed. Reopen it to reply.")}</p>
                ) : (
                  <div className="space-y-2">
                    <textarea
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) sendReply(); }}
                      rows={3}
                      maxLength={2000}
                      placeholder={tr("Votre réponse à l'utilisateur… (Ctrl+Entrée pour envoyer)", "Your reply to the user… (Ctrl+Enter to send)")}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-white/30 outline-none focus:border-[#3b6fd4]/50 resize-none"
                    />
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-white/30">{reply.length}/2000</span>
                      <button
                        onClick={sendReply}
                        disabled={sending || !reply.trim()}
                        className="inline-flex items-center gap-2 bg-gradient-to-r from-[#3b6fd4] to-[#2d5bcc] text-white text-sm font-semibold px-5 py-2.5 rounded-xl hover:opacity-90 disabled:opacity-50 transition-all"
                      >
                        <Send size={15} /> {sending ? tr("Envoi…", "Sending…") : tr("Répondre", "Reply")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

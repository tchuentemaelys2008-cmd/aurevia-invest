"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { LifeBuoy, Send, MessageSquare, CheckCircle2, ArrowLeft, ChevronRight, Inbox } from "lucide-react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import CommunityLinks from "@/components/ui/CommunityLinks";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";

type Status = "OPEN" | "ANSWERED" | "CLOSED";
interface TicketRow {
  id: string;
  subject: string;
  category: string | null;
  status: Status;
  updatedAt: string;
  _count: { messages: number };
}
interface Msg { id: string; isAdmin: boolean; message: string; createdAt: string }
interface TicketDetail { id: string; subject: string; category: string | null; status: Status; messages: Msg[] }

export default function SupportPage() {
  const { lang } = useLanguage();
  const fr = lang === "fr";
  const tr = (a: string, b: string) => (fr ? a : b);
  const fmt = (d: string) =>
    new Intl.DateTimeFormat(fr ? "fr-FR" : "en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(d));

  const [tab, setTab] = useState<"new" | "tickets">("new");
  const [subject, setSubject] = useState("");
  const [catIndex, setCatIndex] = useState(0);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [thread, setThread] = useState<TicketDetail | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<string | null>(null);
  openRef.current = openId;

  const categories = fr
    ? ["Général", "Paiement / Dépôt", "Retrait", "Compte", "Pass / Investissement", "Autre"]
    : ["General", "Payment / Deposit", "Withdrawal", "Account", "Pass / Investment", "Other"];

  const statusMeta: Record<Status, { label: string; cls: string }> = {
    OPEN: { label: tr("En attente", "Pending"), cls: "bg-yellow-400/10 text-yellow-400 border-yellow-400/30" },
    ANSWERED: { label: tr("Réponse reçue", "Answered"), cls: "bg-emerald-400/10 text-emerald-400 border-emerald-400/30" },
    CLOSED: { label: tr("Fermé", "Closed"), cls: "bg-white/5 text-white/40 border-white/10" },
  };

  // Arrivée depuis une notification de réponse : /support?tab=tickets
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "tickets") setTab("tickets");
  }, []);

  const loadList = useCallback(async (silent = false) => {
    if (!silent) setLoadingList(true);
    try {
      const res = await fetch("/api/support", { cache: "no-store" });
      if (res.ok) setTickets((await res.json()).tickets || []);
    } catch { /* silencieux */ }
    if (!silent) setLoadingList(false);
  }, []);

  const loadThread = useCallback(async (id: string, silent = false) => {
    if (!silent) setLoadingThread(true);
    try {
      const res = await fetch(`/api/support/${id}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const d = await res.json();
      if (openRef.current === id) setThread(d.ticket);
    } catch {
      if (!silent) toast.error(tr("Impossible de charger le ticket", "Could not load the ticket"));
    }
    if (!silent) setLoadingThread(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (tab === "tickets") loadList(); }, [tab, loadList]);

  useEffect(() => {
    if (!openId) { setThread(null); return; }
    setThread(null);
    setReply("");
    loadThread(openId);
  }, [openId, loadThread]);

  // Rafraîchit la conversation ouverte pour voir arriver la réponse de l'équipe.
  useEffect(() => {
    if (!openId) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") loadThread(openId, true); }, 30_000);
    return () => clearInterval(timer);
  }, [openId, loadThread]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [thread?.messages.length]);

  const submit = async () => {
    if (subject.trim().length < 3) { toast.error(tr("Sujet trop court", "Subject too short")); return; }
    if (message.trim().length < 5) { toast.error(tr("Message trop court", "Message too short")); return; }
    setSending(true);
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, message, category: categories[catIndex] }),
      });
      const json = await res.json();
      if (!res.ok) { toast.error(json.error || "Erreur"); return; }
      setDone(true);
      setSubject("");
      setMessage("");
    } catch {
      toast.error("Erreur");
    } finally {
      setSending(false);
    }
  };

  const sendReply = async () => {
    const text = reply.trim();
    if (!openId || !text || replying) return;
    setReplying(true);
    try {
      const res = await fetch(`/api/support/${openId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(json.error || "Erreur"); return; }
      setReply("");
      await Promise.all([loadThread(openId, true), loadList(true)]);
    } catch {
      toast.error("Erreur");
    } finally {
      setReplying(false);
    }
  };

  const openTicketsList = () => { setDone(false); setTab("tickets"); };

  return (
    <div className="max-w-xl mx-auto px-4 pt-8 pb-10 space-y-5">
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
        <p className="text-white/40 text-xs mb-0.5">{tr("Aide & assistance", "Help & support")}</p>
        <h1 className="text-2xl font-display font-bold text-white flex items-center gap-2">
          <LifeBuoy size={22} className="text-[#3b6fd4]" /> Support
        </h1>
        <p className="text-sm text-white/50 mt-1">
          {tr(
            "Ouvrez un ticket : notre équipe le reçoit immédiatement et vous répond ici, avec une notification.",
            "Open a ticket: our team receives it instantly and replies here, with a notification."
          )}
        </p>
      </motion.div>

      <CommunityLinks />

      {/* Onglets */}
      <div className="flex rounded-xl overflow-hidden border border-white/10">
        {([["new", tr("Nouveau ticket", "New ticket")], ["tickets", tr("Mes tickets", "My tickets")]] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => { setTab(key); setOpenId(null); }}
            className={cn("flex-1 py-2.5 text-sm font-semibold transition-all", tab === key ? "bg-[#3b6fd4] text-white" : "text-white/40 hover:text-white")}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "new" && (done ? (
        <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}>
          <Card className="text-center py-10 space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-emerald-400/10 flex items-center justify-center mx-auto">
              <CheckCircle2 size={30} className="text-emerald-400" />
            </div>
            <h2 className="font-display font-bold text-white text-lg">{tr("Ticket envoyé !", "Ticket sent!")}</h2>
            <p className="text-sm text-white/55 max-w-xs mx-auto">
              {tr(
                "Votre demande a été transmise à l'équipe. Vous serez notifié dès qu'elle répond.",
                "Your request was sent to the team. You'll be notified as soon as they reply."
              )}
            </p>
            <div className="pt-2 flex justify-center gap-2">
              <Button variant="primary" size="sm" onClick={openTicketsList}>{tr("Voir mes tickets", "View my tickets")}</Button>
              <Button variant="secondary" size="sm" onClick={() => setDone(false)}>{tr("Nouveau ticket", "New ticket")}</Button>
            </div>
          </Card>
        </motion.div>
      ) : (
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <Card className="space-y-4">
            <div>
              <label className="text-sm font-medium text-white/70 mb-1.5 block">{tr("Catégorie", "Category")}</label>
              <select
                value={catIndex}
                onChange={(e) => setCatIndex(Number(e.target.value))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-[#3b6fd4]/50"
              >
                {categories.map((c, i) => <option key={c} value={i}>{c}</option>)}
              </select>
            </div>

            <Input
              label={tr("Sujet", "Subject")}
              placeholder={tr("Résumé de votre demande", "Summary of your request")}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={120}
            />

            <div>
              <label className="text-sm font-medium text-white/70 mb-1.5 flex items-center gap-1.5">
                <MessageSquare size={14} /> Message
              </label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={6}
                maxLength={2000}
                placeholder={tr("Décrivez votre problème ou votre question en détail…", "Describe your issue or question in detail…")}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm placeholder:text-white/30 focus:outline-none focus:border-[#3b6fd4]/50 resize-none"
              />
              <p className="text-[11px] text-white/30 mt-1 text-right">{message.length}/2000</p>
            </div>

            <Button variant="primary" size="lg" className="w-full" loading={sending} onClick={submit}>
              <Send size={16} /> {tr("Envoyer le ticket", "Send ticket")}
            </Button>
          </Card>
        </motion.div>
      ))}

      {tab === "tickets" && !openId && (
        loadingList ? (
          <div className="space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-20 rounded-2xl" />)}</div>
        ) : tickets.length === 0 ? (
          <Card className="text-center py-12">
            <Inbox size={28} className="mx-auto text-white/20 mb-2" />
            <p className="text-sm text-white/40">{tr("Vous n'avez aucun ticket.", "You have no tickets.")}</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {tickets.map((t) => (
              <Card key={t.id} onClick={() => setOpenId(t.id)} className="flex items-center gap-3 !p-4">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{t.subject}</p>
                  <p className="text-[11px] text-white/35 mt-0.5">
                    {t.category ? `${t.category} · ` : ""}{fmt(t.updatedAt)}
                  </p>
                </div>
                <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full border flex-shrink-0", statusMeta[t.status].cls)}>
                  {statusMeta[t.status].label}
                </span>
                <ChevronRight size={16} className="text-white/25 flex-shrink-0" />
              </Card>
            ))}
          </div>
        )
      )}

      {tab === "tickets" && openId && (
        <div className="space-y-3">
          <button onClick={() => setOpenId(null)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/50 hover:text-white">
            <ArrowLeft size={14} /> {tr("Mes tickets", "My tickets")}
          </button>

          {loadingThread || !thread ? (
            <div className="space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-16 rounded-2xl" />)}</div>
          ) : (
            <Card className="space-y-4">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <h2 className="font-display font-bold text-white text-base break-words">{thread.subject}</h2>
                  {thread.category && <p className="text-[11px] text-white/35 mt-0.5">{thread.category}</p>}
                </div>
                <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full border flex-shrink-0", statusMeta[thread.status].cls)}>
                  {statusMeta[thread.status].label}
                </span>
              </div>

              <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
                {thread.messages.map((m) => (
                  <div key={m.id} className={cn("flex", m.isAdmin ? "justify-start" : "justify-end")}>
                    <div className={cn(
                      "max-w-[88%] rounded-2xl px-4 py-2.5 border",
                      m.isAdmin ? "bg-[#3b6fd4]/15 border-[#3b6fd4]/30 rounded-bl-md" : "bg-white/5 border-white/10 rounded-br-md"
                    )}>
                      <p className="text-[10px] font-semibold mb-0.5 text-white/40">
                        {m.isAdmin ? tr("Équipe Aurevia", "Aurevia team") : tr("Vous", "You")} · {fmt(m.createdAt)}
                      </p>
                      <p className="text-sm text-white whitespace-pre-wrap break-words">{m.message}</p>
                    </div>
                  </div>
                ))}
                <div ref={bottomRef} />
              </div>

              {thread.status === "CLOSED" ? (
                <p className="text-xs text-white/40 text-center">
                  {tr("Ce ticket est fermé. Ouvrez un nouveau ticket si besoin.", "This ticket is closed. Open a new ticket if needed.")}
                </p>
              ) : (
                <div className="space-y-2">
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder={tr("Écrire un message…", "Write a message…")}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm placeholder:text-white/30 focus:outline-none focus:border-[#3b6fd4]/50 resize-none"
                  />
                  <Button variant="primary" className="w-full" loading={replying} disabled={!reply.trim()} onClick={sendReply}>
                    <Send size={15} /> {tr("Envoyer", "Send")}
                  </Button>
                </div>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

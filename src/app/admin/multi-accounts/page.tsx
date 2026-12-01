"use client";
import { useCallback, useEffect, useState } from "react";
import { Fingerprint, Search, Smartphone, Globe, Link2, EyeOff, Eye, Ban, RotateCcw, Info, ShieldAlert } from "lucide-react";
import toast from "react-hot-toast";
import { cn, formatCurrency } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n";

type Risk = "HIGH" | "MEDIUM" | "LOW";
type Kind = "ALL" | "DEVICE" | "IP";

interface GUser {
  id: string; name: string; email: string; phone: string | null; role: string;
  isActive: boolean; isSuspended: boolean; isVerified: boolean; balance: number;
  createdAt: string; referredById: string | null;
  hits: number; firstSeen: string; lastSeen: string; ips: string[];
}
interface Group {
  type: "DEVICE" | "IP"; key: string; risk: Risk; referralLink: boolean; ignored: boolean;
  userCount: number; lastSeen: string; users: GUser[];
}
interface Stats { high: number; medium: number; low: number; users: number }

export default function AdminMultiAccountsPage() {
  const { lang } = useLanguage();
  const tr = (fr: string, en: string) => (lang === "fr" ? fr : en);
  const dateFmt = new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const fmt = (d: string) => dateFmt.format(new Date(d));

  const [kind, setKind] = useState<Kind>("ALL");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [showIgnored, setShowIgnored] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [stats, setStats] = useState<Stats>({ high: 0, medium: 0, low: 0, users: 0 });
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const riskMeta: Record<Risk, { label: string; cls: string }> = {
    HIGH: { label: tr("Risque élevé", "High risk"), cls: "bg-red-500/15 text-red-400 border-red-500/30" },
    MEDIUM: { label: tr("À vérifier", "To review"), cls: "bg-yellow-400/10 text-yellow-400 border-yellow-400/30" },
    LOW: { label: tr("Probable réseau partagé", "Likely shared network"), cls: "bg-white/5 text-white/45 border-white/10" },
  };

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/admin/multi-accounts?kind=${kind}&q=${encodeURIComponent(q)}&showIgnored=${showIgnored ? 1 : 0}`, { cache: "no-store" });
      if (res.status === 403) { setForbidden(true); return; }
      if (!res.ok) throw new Error();
      const d = await res.json();
      setGroups(d.groups || []);
      setStats(d.stats || { high: 0, medium: 0, low: 0, users: 0 });
    } catch {
      if (!silent) toast.error(tr("Impossible de charger les données", "Could not load data"));
    } finally {
      if (!silent) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, q, showIgnored]);

  useEffect(() => { load(); }, [load]);

  const toggleIgnore = async (g: Group) => {
    const res = await fetch("/api/admin/multi-accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: g.ignored ? "unignore" : "ignore", ip: g.key }),
    });
    if (res.ok) { toast.success(g.ignored ? tr("IP de nouveau surveillée", "IP monitored again") : tr("IP ignorée", "IP ignored")); load(true); }
    else toast.error(tr("Erreur", "Error"));
  };

  const toggleSuspend = async (u: GUser) => {
    const msg = u.isSuspended
      ? tr(`Réactiver le compte de ${u.name} ?`, `Reactivate ${u.name}'s account?`)
      : tr(`Suspendre le compte de ${u.name} ?`, `Suspend ${u.name}'s account?`);
    if (!window.confirm(msg)) return;
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: u.id, isSuspended: !u.isSuspended }),
    });
    if (res.ok) { toast.success(u.isSuspended ? tr("Compte réactivé", "Account reactivated") : tr("Compte suspendu", "Account suspended")); load(true); }
    else toast.error(tr("Erreur", "Error"));
  };

  const shortKey = (g: Group) => (g.type === "DEVICE" ? `…${g.key.slice(-8)}` : g.key);

  const tabs: { key: Kind; label: string }[] = [
    { key: "ALL", label: tr("Tous", "All") },
    { key: "DEVICE", label: tr("Même appareil", "Same device") },
    { key: "IP", label: tr("Même IP", "Same IP") },
  ];

  if (forbidden) {
    return (
      <div className="p-6 max-w-xl">
        <div className="bg-[#0c1428] border border-white/10 rounded-2xl p-6 text-center">
          <ShieldAlert size={28} className="mx-auto text-white/25 mb-2" />
          <p className="text-sm text-white/50">{tr("Cette page est réservée aux administrateurs.", "This page is restricted to administrators.")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 lg:p-6 max-w-4xl space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 bg-[#3b6fd4]/20 rounded-xl flex items-center justify-center"><Fingerprint size={18} className="text-[#3b6fd4]" /></div>
        <div>
          <h1 className="font-display font-bold text-white text-lg">{tr("Multi-comptes", "Multi-accounts")}</h1>
          <p className="text-white/40 text-xs">{tr("Comptes qui partagent le même appareil ou la même IP", "Accounts sharing the same device or IP")}</p>
        </div>
      </div>

      <div className="flex gap-2.5 bg-[#3b6fd4]/10 border border-[#3b6fd4]/20 rounded-xl p-3 text-xs text-white/60 leading-relaxed">
        <Info size={15} className="text-[#3b6fd4] flex-shrink-0 mt-0.5" />
        <p>
          {tr(
            "« Même appareil » (cookie du navigateur) est un indice fort. « Même IP » est un indice faible : sur mobile, beaucoup d'abonnés partagent la même IP publique, et les cybercafés ou wifi d'école aussi. Un lien de parrainage entre deux comptes du même groupe est un signal d'auto-parrainage. Vérifiez avant de suspendre.",
            "“Same device” (browser cookie) is a strong signal. “Same IP” is weak: on mobile many subscribers share one public IP, as do internet cafés and school wifi. A referral link between two accounts in the same group suggests self-referral. Review before suspending."
          )}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        {([["high", tr("Risque élevé", "High risk"), "text-red-400"], ["medium", tr("À vérifier", "To review"), "text-yellow-400"], ["low", tr("Réseau partagé", "Shared network"), "text-white/50"]] as const).map(([k, label, cls]) => (
          <div key={k} className="bg-[#0c1428] border border-white/10 rounded-xl p-3">
            <p className={cn("text-xl font-bold font-display", cls)}>{stats[k]}</p>
            <p className="text-[11px] text-white/40">{label}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1">
          {tabs.map((t) => (
            <button key={t.key} onClick={() => setKind(t.key)}
              className={cn("px-3 py-1.5 rounded-lg text-xs font-semibold transition-all", kind === t.key ? "bg-[#3b6fd4] text-white" : "text-white/40 hover:text-white hover:bg-white/5")}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder={tr("Chercher un utilisateur (nom, email, tél.)", "Find a user (name, email, phone)")}
            className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-white text-sm placeholder:text-white/30 outline-none focus:border-[#3b6fd4]/50" />
        </div>
        <label className="flex items-center gap-2 text-xs text-white/50 cursor-pointer select-none">
          <input type="checkbox" checked={showIgnored} onChange={(e) => setShowIgnored(e.target.checked)} className="accent-[#3b6fd4]" />
          {tr("Afficher les IP ignorées", "Show ignored IPs")}
        </label>
      </div>

      {loading ? (
        <div className="space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-28 rounded-2xl" />)}</div>
      ) : groups.length === 0 ? (
        <div className="bg-[#0c1428] border border-white/10 rounded-2xl text-center py-14">
          <Fingerprint size={28} className="mx-auto text-white/20 mb-2" />
          <p className="text-sm text-white/40">{tr("Aucun doublon détecté pour le moment.", "No duplicates detected yet.")}</p>
          <p className="text-xs text-white/25 mt-1 px-6">
            {tr("Les IP et appareils sont enregistrés à partir de maintenant, à chaque inscription, connexion et visite.", "IPs and devices are recorded from now on, at every sign-up, login and visit.")}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => (
            <div key={`${g.type}-${g.key}`} className={cn("bg-[#0c1428] border rounded-2xl overflow-hidden", g.ignored ? "border-white/5 opacity-60" : "border-white/10")}>
              <div className="flex flex-wrap items-center gap-2 p-3.5 border-b border-white/5">
                <span className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center text-white/60 flex-shrink-0">
                  {g.type === "DEVICE" ? <Smartphone size={15} /> : <Globe size={15} />}
                </span>
                <div className="mr-auto min-w-0">
                  <p className="text-sm font-semibold text-white">
                    {g.type === "DEVICE" ? tr("Même appareil", "Same device") : tr("Même IP", "Same IP")}
                    <span className="font-mono text-xs text-white/50 ml-2 break-all">{shortKey(g)}</span>
                  </p>
                  <p className="text-[11px] text-white/35">{g.userCount} {tr("comptes", "accounts")} · {tr("dernière activité", "last seen")} {fmt(g.lastSeen)}</p>
                </div>
                {g.referralLink && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-purple-400/10 text-purple-300 border-purple-400/30">
                    <Link2 size={11} /> {tr("Parrainage entre ces comptes", "Referral between these accounts")}
                  </span>
                )}
                <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full border", riskMeta[g.risk].cls)}>{riskMeta[g.risk].label}</span>
                {g.type === "IP" && (
                  <button onClick={() => toggleIgnore(g)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/50 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg px-2.5 py-1 transition-all">
                    {g.ignored ? <><Eye size={12} /> {tr("Resurveiller", "Monitor again")}</> : <><EyeOff size={12} /> {tr("Ignorer cette IP", "Ignore this IP")}</>}
                  </button>
                )}
              </div>

              <div className="divide-y divide-white/5">
                {g.users.map((u) => (
                  <div key={u.id} className="p-3.5 flex flex-wrap items-start gap-3">
                    <div className="flex-1 min-w-[200px]">
                      <p className="text-sm font-semibold text-white flex flex-wrap items-center gap-1.5">
                        {u.name}
                        {(u.isSuspended || !u.isActive) && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full text-red-400 bg-red-400/10">{u.isSuspended ? tr("Suspendu", "Suspended") : tr("Banni", "Banned")}</span>}
                        {u.isVerified && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full text-emerald-400 bg-emerald-400/10">{tr("Vérifié", "Verified")}</span>}
                        {u.role !== "USER" && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full text-purple-300 bg-purple-400/10">{u.role}</span>}
                      </p>
                      <p className="text-xs text-white/50 break-all">{u.email}{u.phone ? ` · ${u.phone}` : ""}</p>
                      <p className="text-[11px] text-white/30 mt-1">
                        {tr("Inscrit le", "Joined")} {fmt(u.createdAt)} · {tr("Solde", "Balance")} {formatCurrency(u.balance)}
                      </p>
                      <p className="text-[11px] text-white/30">
                        {tr("Vu", "Seen")} {fmt(u.firstSeen)} → {fmt(u.lastSeen)} · {u.hits} {tr("visites", "visits")}
                        {g.type === "DEVICE" && u.ips.length > 0 && <span className="font-mono"> · IP : {u.ips.join(", ")}</span>}
                      </p>
                    </div>
                    {u.role === "USER" && (
                      <button onClick={() => toggleSuspend(u)}
                        className={cn("inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg px-3 py-1.5 border transition-all",
                          u.isSuspended ? "text-emerald-400 bg-emerald-400/10 border-emerald-400/20 hover:bg-emerald-400/15" : "text-red-400 bg-red-400/10 border-red-400/20 hover:bg-red-400/15")}>
                        {u.isSuspended ? <><RotateCcw size={13} /> {tr("Réactiver", "Reactivate")}</> : <><Ban size={13} /> {tr("Suspendre", "Suspend")}</>}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

  

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { BarChart3, Users, ShoppingBag, ArrowDownCircle, LogOut, Home, Settings, Menu, X, CreditCard, Target, Zap, Sparkles, Trophy, Bell, Shield, Gift, LifeBuoy, Fingerprint, BellRing } from "lucide-react";
import toast from "react-hot-toast";
import { useEffect, useRef, useState } from "react";
import LangToggle from "@/components/ui/LangToggle";
import ThemeToggle from "@/components/ui/ThemeToggle";
import { useLanguage } from "@/lib/i18n";
import NotificationBell, { BlinkingBadge } from "@/components/ui/NotificationBell";

const adminNav = (lang: "fr" | "en") => [
  { href: "/admin/dashboard", label: lang === "fr" ? "Tableau de bord" : "Dashboard", icon: BarChart3 },
  { href: "/admin/users", label: lang === "fr" ? "Utilisateurs" : "Users", icon: Users },
  { href: "/admin/support", label: "Support", icon: LifeBuoy },
  { href: "/admin/multi-accounts", label: lang === "fr" ? "Multi-comptes" : "Multi-accounts", icon: Fingerprint },
  { href: "/admin/passes", label: "Passes", icon: ShoppingBag },
  { href: "/admin/payments", label: lang === "fr" ? "Paiements" : "Payments", icon: CreditCard },
  { href: "/admin/withdrawals", label: lang === "fr" ? "Retraits" : "Withdrawals", icon: ArrowDownCircle },
  { href: "/admin/missions", label: "Missions", icon: Target },
  { href: "/admin/gifts", label: lang === "fr" ? "Cadeaux" : "Gifts", icon: Gift },
  { href: "/admin/events", label: lang === "fr" ? "Evenements" : "Events", icon: Zap },
  { href: "/admin/spin", label: "Spin Wheel", icon: Sparkles },
  { href: "/admin/leaderboard-manage", label: lang === "fr" ? "Classement" : "Leaderboard", icon: Trophy },
  { href: "/admin/notifications-send", label: "Notifications", icon: Bell },
  { href: "/admin/push", label: lang === "fr" ? "Notifs push (PWA)" : "Push (PWA)", icon: BellRing },
  { href: "/admin/logs", label: "Logs", icon: Shield },
  { href: "/admin/settings", label: lang === "fr" ? "Parametres" : "Settings", icon: Settings },
];

function Sidebar({ onClose, openTickets }: { onClose?: () => void; openTickets: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const { lang } = useLanguage();

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    toast.success(lang === "fr" ? "Deconnecte" : "Logged out");
    router.push("/login");
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-white/5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img src="/photo_2026-05-25_14-14-19.jpg" alt="Aurevia" className="w-8 h-8 rounded-lg object-cover flex-shrink-0" />
          <div>
            <p className="font-display font-bold text-white text-sm">Aurevia Admin</p>
            <p className="text-[10px] text-white/30">{lang === "fr" ? "Panneau de gestion" : "Control panel"}</p>
          </div>
        </div>
        {onClose && (
          <button onClick={onClose} className="lg:hidden w-8 h-8 flex items-center justify-center text-white/40 hover:text-white">
            <X size={18} />
          </button>
        )}
      </div>
      <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
        {adminNav(lang).map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(href + "/");
          return (
            <Link key={href} href={href} onClick={onClose} className={cn(
              "flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-all",
              active ? "bg-[#3b6fd4]/15 text-white border border-[#3b6fd4]/20" : "text-white/40 hover:text-white hover:bg-white/5"
            )}>
              <Icon size={16} className={active ? "text-[#3b6fd4]" : ""} />
              {label}
              {href === "/admin/support" && <BlinkingBadge count={openTickets} />}
            </Link>
          );
        })}
      </nav>
      <div className="p-3 border-t border-white/5 space-y-0.5">
        <Link href="/dashboard" onClick={onClose} className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm text-white/40 hover:text-white hover:bg-white/5 transition-all">
          <Home size={16} /> {lang === "fr" ? "Site utilisateur" : "User site"}
        </Link>
        <button onClick={logout} className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm text-white/40 hover:text-red-400 hover:bg-red-400/10 transition-all">
          <LogOut size={16} /> {lang === "fr" ? "Deconnexion" : "Logout"}
        </button>
        <div className="hidden lg:flex gap-2 px-3 pt-2">
          <ThemeToggle />
          <LangToggle />
        </div>
      </div>
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const [openTickets, setOpenTickets] = useState(0);
  const prevTickets = useRef<number | null>(null);

  // Tickets support en attente d'une réponse : le badge du menu clignote tant
  // qu'il en reste, et un toast s'affiche quand un nouveau ticket/message arrive.
  useEffect(() => {
    if (pathname === "/admin/login") return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const res = await fetch("/api/admin/support?summary=1", { cache: "no-store" });
        if (!res.ok) return;
        const { open: n } = await res.json();
        if (cancelled || typeof n !== "number") return;
        if (prevTickets.current !== null && n > prevTickets.current) {
          toast(lang === "fr" ? "🎫 Nouveau message dans Support" : "🎫 New message in Support");
        }
        prevTickets.current = n;
        setOpenTickets(n);
      } catch {
        // réessai au prochain cycle
      }
    };
    refresh();
    const timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 30_000);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("aurevia:admin-support-refresh", refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("aurevia:admin-support-refresh", refresh);
    };
  }, [pathname, lang]);

  if (pathname === "/admin/login") return <>{children}</>;

  return (
    <div className="min-h-screen flex">
      <aside className="hidden lg:flex w-56 bg-[var(--surface-panel)] border-r border-white/5 flex-col fixed h-screen z-40">
        <Sidebar openTickets={openTickets} />
      </aside>

      {open && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="relative w-64 bg-[var(--surface-panel)] border-r border-white/5 flex flex-col h-full z-50">
            <Sidebar onClose={() => setOpen(false)} openTickets={openTickets} />
          </aside>
        </div>
      )}

      <div className="lg:hidden fixed top-0 left-0 right-0 z-30 bg-[var(--surface-nav)] backdrop-blur border-b border-white/5 px-4 py-3 flex items-center gap-2">
        <button onClick={() => setOpen(true)} className="ui-action-button w-8 h-8 flex items-center justify-center rounded-lg">
          <Menu size={20} />
        </button>
        <div className="flex items-center gap-2 flex-1">
          <img src="/photo_2026-05-25_14-14-19.jpg" alt="Aurevia" className="w-6 h-6 rounded-md object-cover" />
          <span className="font-display font-bold text-white text-sm">Admin</span>
        </div>
        <NotificationBell count={openTickets} href="/admin/support" icon={LifeBuoy} />
        <ThemeToggle />
        <LangToggle />
      </div>

      <main className="lg:pl-56 flex-1 min-h-screen pt-14 lg:pt-0">{children}</main>
    </div>
  );
}

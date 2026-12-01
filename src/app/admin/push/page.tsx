"use client";
import { useCallback, useEffect, useState } from "react";
import { BellRing, BellOff, Send, Smartphone, Trash2, Download, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import toast from "react-hot-toast";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n";

interface Device { id: string; endpoint: string; userAgent: string | null; createdAt: string }
type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void> };

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function deviceLabel(ua: string | null) {
  if (!ua) return "Appareil";
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad|iPod/i.test(ua) ? "iPhone/iPad" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "Appareil";
  const br = /Edg\//i.test(ua) ? "Edge" : /OPR\//i.test(ua) ? "Opera" : /Firefox/i.test(ua) ? "Firefox" : /Chrome/i.test(ua) ? "Chrome" : /Safari/i.test(ua) ? "Safari" : "";
  return br ? `${os} · ${br}` : os;
}

export default function AdminPushPage() {
  const { lang } = useLanguage();
  const tr = (fr: string, en: string) => (lang === "fr" ? fr : en);

  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [supported, setSupported] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [installEvt, setInstallEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/push", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setConfigured(!!d.configured);
        setPublicKey(d.publicKey || null);
        setDevices(d.devices || []);
      }
      if ("serviceWorker" in navigator && "PushManager" in window) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        setCurrentEndpoint(sub?.endpoint ?? null);
      }
    } catch {
      /* silencieux */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setSupported(ok);
    if (ok) setPermission(Notification.permission);
    setStandalone(window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
    setIsIos(/iPhone|iPad|iPod/i.test(navigator.userAgent));
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvt(e as BeforeInstallPromptEvent); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    load();
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [load]);

  const post = (body: Record<string, unknown>) =>
    fetch("/api/admin/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const enable = async () => {
    if (!publicKey) { toast.error(tr("Clés VAPID manquantes sur le serveur", "VAPID keys missing on the server")); return; }
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") { toast.error(tr("Autorisation refusée par le navigateur", "Permission denied by the browser")); return; }

      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const key = urlBase64ToUint8Array(publicKey) as unknown as BufferSource;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }
      let res = await post({ action: "subscribe", subscription: sub.toJSON() });
      if (!res.ok) {
        // Clés VAPID changées depuis l'ancien abonnement : on repart d'un abonnement neuf.
        await sub.unsubscribe();
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        res = await post({ action: "subscribe", subscription: sub.toJSON() });
      }
      if (!res.ok) { const d = await res.json().catch(() => ({})); toast.error(d.error || tr("Erreur", "Error")); return; }
      toast.success(tr("Notifications activées sur cet appareil", "Notifications enabled on this device"));
      await load();
    } catch (err) {
      console.error(err);
      toast.error(tr("Impossible d'activer les notifications", "Could not enable notifications"));
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await post({ action: "unsubscribe", endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      toast.success(tr("Notifications désactivées sur cet appareil", "Notifications disabled on this device"));
      await load();
    } catch {
      toast.error(tr("Erreur", "Error"));
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    setBusy(true);
    try {
      const res = await post({ action: "test" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) toast.error(d.error || tr("Erreur", "Error"));
      else if (!d.sent) toast.error(tr("Aucun appareil n'a reçu le test", "No device received the test"));
      else toast.success(tr(`Test envoyé (${d.sent} appareil${d.sent > 1 ? "s" : ""})`, `Test sent (${d.sent} device${d.sent > 1 ? "s" : ""})`));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const removeDevice = async (id: string) => {
    await post({ action: "remove", id });
    await load();
  };

  const install = async () => {
    if (!installEvt) return;
    await installEvt.prompt();
    setInstallEvt(null);
  };

  const active = !!currentEndpoint && devices.some((d) => d.endpoint === currentEndpoint);

  const events: [string, string][] = [
    [tr("Nouveau ticket ou réponse d'un utilisateur", "New ticket or user reply"), tr("tous les admins", "all admins")],
    [tr("Nouveau compte (email ou Google)", "New account (email or Google)"), "admin"],
    [tr("Pass acheté (solde ou mobile money)", "Pass purchased (balance or mobile money)"), "admin"],
    [tr("Virement bancaire à valider", "Bank transfer to validate"), "admin"],
    [tr("Demande de retrait", "Withdrawal request"), "admin"],
    [tr("Dépôt confirmé", "Deposit confirmed"), "admin"],
    [tr("Badge de vérification acheté", "Verification badge purchased"), "admin"],
    [tr("Doublon de compte probable", "Probable duplicate account"), "admin"],
  ];

  return (
    <div className="p-4 lg:p-6 max-w-2xl space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 bg-[#3b6fd4]/20 rounded-xl flex items-center justify-center"><BellRing size={18} className="text-[#3b6fd4]" /></div>
        <div>
          <h1 className="font-display font-bold text-white text-lg">{tr("Notifications push", "Push notifications")}</h1>
          <p className="text-white/40 text-xs">{tr("Recevez l'activité du site sur votre téléphone ou ordinateur", "Get site activity on your phone or computer")}</p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">{[...Array(3)].map((_, i) => <div key={i} className="skeleton h-24 rounded-2xl" />)}</div>
      ) : (
        <>
          {!configured && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 space-y-2">
              <p className="text-sm font-semibold text-red-400 flex items-center gap-2"><AlertTriangle size={15} /> {tr("Clés VAPID non configurées", "VAPID keys not configured")}</p>
              <ol className="text-xs text-white/60 list-decimal pl-5 space-y-1">
                <li>{tr("Dans un terminal :", "In a terminal:")} <code className="bg-white/10 rounded px-1.5 py-0.5 text-white/80">npx web-push generate-vapid-keys</code></li>
                <li>{tr("Ajoutez dans Vercel → Environment Variables :", "Add in Vercel → Environment Variables:")} <code className="bg-white/10 rounded px-1.5 py-0.5 text-white/80">VAPID_PUBLIC_KEY</code>, <code className="bg-white/10 rounded px-1.5 py-0.5 text-white/80">VAPID_PRIVATE_KEY</code>, <code className="bg-white/10 rounded px-1.5 py-0.5 text-white/80">VAPID_SUBJECT</code> (mailto:votre@email)</li>
                <li>{tr("Redéployez, puis revenez sur cette page.", "Redeploy, then come back to this page.")}</li>
              </ol>
            </div>
          )}

          {isIos && !standalone && (
            <div className="flex gap-2.5 bg-yellow-400/10 border border-yellow-400/30 rounded-2xl p-3.5 text-xs text-white/70 leading-relaxed">
              <Info size={15} className="text-yellow-400 flex-shrink-0 mt-0.5" />
              <p>{tr("Sur iPhone/iPad, installez d'abord l'application : bouton Partager → « Sur l'écran d'accueil », puis ouvrez-la depuis son icône et revenez ici.", "On iPhone/iPad, install the app first: Share button → “Add to Home Screen”, then open it from its icon and come back here.")}</p>
            </div>
          )}

          {!supported && !(isIos && !standalone) && (
            <div className="flex gap-2.5 bg-yellow-400/10 border border-yellow-400/30 rounded-2xl p-3.5 text-xs text-white/70">
              <AlertTriangle size={15} className="text-yellow-400 flex-shrink-0 mt-0.5" />
              <p>{tr("Ce navigateur ne supporte pas les notifications push. Utilisez Chrome, Edge, Firefox ou Safari récent.", "This browser does not support push notifications. Use a recent Chrome, Edge, Firefox or Safari.")}</p>
            </div>
          )}

          <div className="bg-[#0c1428] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center", active ? "bg-emerald-400/10" : "bg-white/5")}>
                {active ? <CheckCircle2 size={20} className="text-emerald-400" /> : <BellOff size={20} className="text-white/30" />}
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-white">{active ? tr("Actif sur cet appareil", "Active on this device") : tr("Non activé sur cet appareil", "Not enabled on this device")}</p>
                <p className="text-xs text-white/40">
                  {permission === "denied"
                    ? tr("Notifications bloquées dans les réglages du navigateur : autorisez-les pour ce site.", "Notifications are blocked in the browser settings: allow them for this site.")
                    : standalone ? tr("Application installée (PWA)", "Installed app (PWA)") : tr("Navigateur (pas encore installé en application)", "Browser (not installed as an app yet)")}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {!active ? (
                <button onClick={enable} disabled={busy || !supported || !configured || permission === "denied"}
                  className="inline-flex items-center gap-2 bg-gradient-to-r from-[#3b6fd4] to-[#2d5bcc] text-white text-sm font-semibold px-5 py-2.5 rounded-xl hover:opacity-90 disabled:opacity-50 transition-all">
                  <BellRing size={15} /> {busy ? tr("Activation…", "Enabling…") : tr("Activer sur cet appareil", "Enable on this device")}
                </button>
              ) : (
                <>
                  <button onClick={sendTest} disabled={busy}
                    className="inline-flex items-center gap-2 bg-gradient-to-r from-[#3b6fd4] to-[#2d5bcc] text-white text-sm font-semibold px-5 py-2.5 rounded-xl hover:opacity-90 disabled:opacity-50 transition-all">
                    <Send size={15} /> {tr("Envoyer un test", "Send a test")}
                  </button>
                  <button onClick={disable} disabled={busy}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-white/60 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 px-4 py-2.5 rounded-xl transition-all disabled:opacity-50">
                    <BellOff size={15} /> {tr("Désactiver", "Disable")}
                  </button>
                </>
              )}
              {installEvt && !standalone && (
                <button onClick={install}
                  className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-400 bg-emerald-400/10 hover:bg-emerald-400/15 border border-emerald-400/20 px-4 py-2.5 rounded-xl transition-all">
                  <Download size={15} /> {tr("Installer l'application", "Install the app")}
                </button>
              )}
            </div>

            {!standalone && !isIos && (
              <p className="text-[11px] text-white/35 leading-relaxed">
                {tr("Pour des notifications plus fiables, installez le site en application : menu du navigateur (⋮) → « Installer l'application ».", "For more reliable notifications, install the site as an app: browser menu (⋮) → “Install app”.")}
              </p>
            )}
          </div>

          <div className="bg-[#0c1428] border border-white/10 rounded-2xl p-5">
            <p className="text-sm font-semibold text-white mb-3">{tr("Mes appareils", "My devices")} <span className="text-white/30 font-normal">({devices.length})</span></p>
            {devices.length === 0 ? (
              <p className="text-xs text-white/35">{tr("Aucun appareil enregistré.", "No registered devices.")}</p>
            ) : (
              <div className="divide-y divide-white/5">
                {devices.map((d) => (
                  <div key={d.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                    <Smartphone size={16} className="text-white/40 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-white truncate">
                        {deviceLabel(d.userAgent)}
                        {d.endpoint === currentEndpoint && <span className="ml-2 text-[10px] font-semibold text-emerald-400 bg-emerald-400/10 px-1.5 py-0.5 rounded-full">{tr("cet appareil", "this device")}</span>}
                      </p>
                      <p className="text-[11px] text-white/30">{new Date(d.createdAt).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB")}</p>
                    </div>
                    <button onClick={() => removeDevice(d.id)} className="text-white/30 hover:text-red-400 transition-colors" aria-label={tr("Supprimer", "Remove")}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#0c1428] border border-white/10 rounded-2xl p-5">
            <p className="text-sm font-semibold text-white mb-3">{tr("Ce qui déclenche une notification", "What triggers a notification")}</p>
            <ul className="space-y-1.5">
              {events.map(([label, who]) => (
                <li key={label} className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-white/60">{label}</span>
                  <span className="text-[10px] text-white/30 whitespace-nowrap">{who === "admin" ? tr("admins (pas modérateurs)", "admins (not moderators)") : who}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export interface LatestNotification {
  id: string;
  title: string;
  message: string;
  type: string;
  createdAt: string;
}

// Évènement à déclencher (window.dispatchEvent) pour forcer un rafraîchissement
// immédiat du compteur, par ex. juste après avoir lu les notifications.
export const NOTIFICATIONS_REFRESH_EVENT = "aurevia:notifications-refresh";

const POLL_MS = 30_000;

/**
 * Compte les notifications non lues de l'utilisateur connecté.
 * - interroge /api/notifications/unread toutes les 30 s (uniquement onglet visible)
 * - rafraîchit au retour sur l'onglet et sur NOTIFICATIONS_REFRESH_EVENT
 * - appelle onNew quand une NOUVELLE notification arrive après le 1er chargement
 */
export function useUnreadNotifications(onNew?: (n: LatestNotification, count: number) => void) {
  const [count, setCount] = useState(0);
  const lastId = useRef<string | null>(null);
  const ready = useRef(false);
  const onNewRef = useRef(onNew);
  onNewRef.current = onNew;

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications/unread", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const c = Number(data.count) || 0;
      const latest: LatestNotification | null = data.latest ?? null;
      setCount(c);
      if (latest && latest.id !== lastId.current) {
        if (ready.current) onNewRef.current?.(latest, c);
        lastId.current = latest.id;
      } else if (!latest) {
        lastId.current = null;
      }
      ready.current = true;
    } catch {
      // réseau indisponible : on réessaiera au prochain cycle
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    const onRefresh = () => { refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NOTIFICATIONS_REFRESH_EVENT, onRefresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(NOTIFICATIONS_REFRESH_EVENT, onRefresh);
    };
  }, [refresh]);

  return { count, refresh };
}

/* Aurevia — service worker : réception des notifications push (admin) */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Aurevia Admin";
  const options = {
    body: data.body || "",
    icon: "/icons/icon-192.png",
    data: { url: data.url || "/admin/dashboard" },
  };
  if (data.tag) {
    options.tag = data.tag;
    options.renotify = true;
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

// Clic sur la notification : on réutilise une fenêtre ouverte de l'app, sinon on en ouvre une.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/admin/dashboard", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows) {
        if (w.url.startsWith(self.location.origin) && "focus" in w) {
          await w.focus();
          if ("navigate" in w) {
            try { await w.navigate(target); } catch (e) { /* ignore */ }
          }
          return;
        }
      }
      await self.clients.openWindow(target);
    })()
  );
});

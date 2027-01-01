// Notifiche di PCoach (ADR 0098). Questo file fa solo questo: niente copie dell'app e niente uso senza rete, cosi' una
// versione vecchia non resta mai sul dispositivo. Il testo arriva gia' scritto dal server.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let n = {};
  try { n = event.data.json(); } catch { /* vuota o illeggibile: si mostra comunque qualcosa, o il telefono toglie il permesso */ }
  event.waitUntil(self.registration.showNotification(n.title || "PCoach", {
    body: n.body || "", lang: "it", icon: "icons/2/icon-192.png", badge: "icons/2/badge-96.png", data: { url: n.url || "#/" }, ...(n.tag ? { tag: n.tag, renotify: true } : {})
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = String(event.notification.data?.url || "");
  const page = url.startsWith("#/") ? url : "#/";
  event.waitUntil((async () => {
    // Sullo stesso indirizzo possono esserci altri siti: conta solo una pagina di PCoach.
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find((c) => c.url.startsWith(self.registration.scope));
    // PCoach e' gia' aperto: ci si va da li', cosi' le modifiche non salvate si chiedono prima.
    if (open) { await open.focus().catch(() => {}); open.postMessage({ type: "pcoach-open", url: page }); return; }
    await self.clients.openWindow(new URL(page, self.registration.scope).href);
  })());
});

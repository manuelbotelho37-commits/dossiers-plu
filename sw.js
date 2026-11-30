// Réseau d'abord : chaque mise à jour arrive dès que le téléphone a du réseau ; sinon l'appli s'ouvre depuis le cache.
const C = "plu-app-v4";
self.addEventListener("install", e => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || (u.origin !== location.origin && !/cdnjs|fonts\.(googleapis|gstatic)/.test(u.host))) return;
  e.respondWith(fetch(u.origin === location.origin ? new Request(e.request, { cache: "no-cache" }) : e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});

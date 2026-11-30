// Réseau d'abord : chaque mise à jour arrive dès que le téléphone a du réseau ; sinon l'appli s'ouvre depuis le cache.
const C = "plu-app-v5";
// Partage depuis Chrome ou la galerie (« Partager » > Dossiers PLU) : on garde l'image et on ouvre l'appli.
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "POST" || !u.pathname.endsWith("/partage")) return;
  e.respondWith((async () => {
    try {
      const f = await e.request.formData(), c = await caches.open("plu-partage");
      let i = 0;
      for (const x of f.getAll("images")) if (x && x.size) await c.put("./partage-img-" + (i++), new Response(x, { headers: { "content-type": x.type || "image/jpeg" } }));
      const t = [f.get("title"), f.get("text"), f.get("url")].filter(Boolean).join("\n");
      if (t) await c.put("./partage-txt", new Response(t));
    } catch (err) {}
    return Response.redirect("./?partage=1", 303);
  })());
});
self.addEventListener("install", e => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || (u.origin !== location.origin && !/cdnjs|fonts\.(googleapis|gstatic)/.test(u.host))) return;
  e.respondWith(fetch(u.origin === location.origin ? new Request(e.request, { cache: "no-cache" }) : e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});

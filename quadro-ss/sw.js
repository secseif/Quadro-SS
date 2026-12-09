// Service worker do app: guarda a "casca" para abrir rápido e funcionar como app instalado.
// Os dados (/api) nunca ficam em cache: sempre vêm atualizados do servidor.
const VERSAO = "qss-v4-1";
const CASCA = ["/", "/app.css", "/app.js", "/qrcode.js", "/caderno.json", "/manifest.webmanifest", "/icons/icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSAO).then(c => c.addAll(CASCA)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  // rede primeiro (para pegar atualizações); cache só se estiver sem internet
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSAO).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match("/"))));
});

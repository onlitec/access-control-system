// Service worker do app do visitante (escopo /v/): deixa o app instalável, abre sem internet
// mostrando o último estado e recebe o aviso de aprovação. Chamadas /api nunca passam pelo cache.
const CACHE = 'visitante-shell-v1';
const SHELL = ['/v/', '/visitor.js', '/style.css', '/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('visitante-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    // Páginas de convite: sempre da rede; sem internet, o mesmo HTML guardado (ele lê o convite da URL).
    event.respondWith(fetch(req).catch(() => caches.match('/v/')));
    return;
  }
  if (!SHELL.includes(url.pathname)) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req)),
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* corpo inesperado */ }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Sua visita', {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag || 'visita',
      data: { url: data.url || '/v/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/v/', self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (new URL(c.url).pathname === target.pathname && 'focus' in c) return c.navigate(target.href).then((w) => (w || c).focus());
      }
      return self.clients.openWindow(target.href);
    }),
  );
});

// Keeps the app opening when the shop internet is down. Only the logged-in app page is stored.
const CACHE = 'scanbill-app';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.mode !== 'navigate' || new URL(req.url).pathname !== '/') return;
  e.respondWith(fetch(req).then((res) => {
    if (res.ok && res.headers.get('X-App') === '1') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); }
    return res;
  }).catch(() => caches.match('/').then((hit) => hit || Response.error())));
});

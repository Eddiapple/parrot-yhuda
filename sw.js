/* Offline + fast repeat visits.
   Pages, code and the product list: network first (always fresh), cached copy when offline.
   Pictures, fonts and the Excel library: from the cache first (their names change when they change). */
const CACHE = 'py-v20';
const CORE = ['./', 'index.html', 'print.html', 'guide.html', 'style.css', 'excel.js', 'app.js', 'products.csv', 'img/logo.png', 'img/icon-192.png', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === location.origin;
  const fonts = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!same && !fonts) return;                       // GitHub API, WhatsApp, etc.: never touched
  if (same && /\/admin(\.html|\.js|\.css)?$/.test(url.pathname)) return;   // management: always live

  const fresh = same && (req.mode === 'navigate' || /\.(html|js|css|csv|txt|json|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/'));
  const key = same && /\.(csv|txt|json)$/.test(url.pathname) ? new Request(url.origin + url.pathname) : req;   // ignore ?t=

  if (fresh) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
      return res;
    }).catch(() => caches.match(key, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
  } else {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
});

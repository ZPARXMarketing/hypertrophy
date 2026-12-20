// Offline shell. Bump VERSION whenever a shipped file changes so phones pick up the new build.
const VERSION = 'hyp-v25';
const SHELL = [
  './', 'index.html', 'app.css', 'app.js', 'logic.js', 'data.js', 'body.js', 'bodymap.js', 'plan.js', 'browse.js', 'sync.js', 'ai.js', 'library.json', 'manifest.webmanifest',
  'vendor/legible/tokens.css', 'vendor/legible/legible-reader.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Cache first, refreshed in the background, so the app opens instantly with no signal.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Exercise photos (jsDelivr) are cached as they are viewed, so anything opened once works offline.
  const cacheable = url.origin === location.origin || url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com') || url.hostname === 'cdn.jsdelivr.net';
  // Never cache the accounts API: it must always hit the server.
  if (!cacheable || (url.origin === location.origin && url.pathname.startsWith('/api/'))) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(e.request, { ignoreSearch: url.origin === location.origin });
    const net = fetch(e.request).then((res) => { if (res.ok || res.type === 'opaque') cache.put(e.request, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});

// Tapping the rest-over notification brings the app back.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('./'))));
});

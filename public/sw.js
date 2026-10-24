// Bump CACHE on every deploy: files are only ever replaced together, so the
// app code and the encrypted data never get out of step on a phone.
const CACHE = 'flc-shirts-v2';
const SHELL = ['/', '/index.html', '/app.js', '/style.css', '/data.enc.json', '/manifest.webmanifest', '/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

// Serve app files from the cache straight away (the church network is slow).
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const key = e.request.mode === 'navigate' ? '/index.html' : url.pathname;
  e.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(key)) || fetch(e.request)));
});

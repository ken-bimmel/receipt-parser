// Service worker: precache the app shell; cache the OCR engine files on first use. Works under any subpath.

// Replaced at build time with [{ url, revision }] for every built file except the OCR engine.
const FILES = self.__WB_MANIFEST;

// Any change to any file changes the cache name, so each build gets a fresh shell cache.
const version = [...JSON.stringify(FILES)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 0).toString(16);
const SHELL = `shell-${version}`;
const ENGINE = 'engine-v1'; // vendor/tesseract: large and rarely changes

self.addEventListener('install', (event) => {
  // cache: 'reload' bypasses the HTTP cache, which could still hold the previous build's index.html.
  const requests = ['./', ...FILES.map((f) => f.url)].map((url) => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(requests)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('shell-') && key !== SHELL) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const isEngine = url.pathname.includes('/vendor/tesseract/');
  event.respondWith((async () => {
    const cache = await caches.open(isEngine ? ENGINE : SHELL);
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(request);
      if (res.ok && (isEngine || request.mode === 'navigate' || url.pathname.match(/\.(js|css|png|svg|webmanifest)$/))) cache.put(request, res.clone());
      return res;
    } catch (err) {
      if (request.mode === 'navigate') {
        const shell = await caches.open(SHELL);
        const index = await shell.match('./');
        if (index) return index;
      }
      throw err;
    }
  })());
});

const CACHE = 'parkingskill-1.19.0';
const SHELL = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './physics.mjs',
  './geometry.mjs',
  './generator.mjs',
  './static-levels.mjs',
  './renderer.mjs',
  './game-state.mjs',
  './storage.mjs',
  './recording.mjs',
  './audio.mjs',
  './manifest.json',
  './icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('parkingskill-') && k !== CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/stats/')) return;

  // Network-first with offline cache fallback so updates apply immediately when online
  // and full offline PWA gameplay works seamlessly without connectivity.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(event.request);
        if (response.ok) {
          await cache.put(event.request, response.clone());
        }
        return response;
      } catch {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          const index = await cache.match('./index.html');
          if (index) return index;
        }
        throw new Error('Offline and not cached');
      }
    })()
  );
});

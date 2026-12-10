/* Sponsor service worker — offline-first shell.
 * The build injects the full precache list (every shipped file), so after the
 * first visit the entire app, including the safety core, works in airplane
 * mode. API calls (/v1/) are NEVER cached: health data must not linger in a
 * shared cache, and sync must always reflect the live server.
 */
const CACHE = 'sponsor-__VERSION__';
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      // cache:'reload' bypasses the browser HTTP cache: precache must reflect
      // the server's current bytes, not a max-age response from an old build.
      await Promise.all(
        PRECACHE.map(async (url) => {
          const response = await fetch(url, { cache: 'reload' });
          if (!response.ok) throw new Error(`precache failed: ${url} ${response.status}`);
          await cache.put(url, response);
        }),
      );
    }).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/v1/')) return; // network only, never cached
  // The worker script itself must ALWAYS come from the network: the browser's
  // update check fetches it through the controlling worker, so caching it here
  // would freeze the app on the first build forever.
  if (url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/index.html').then((hit) => hit ?? Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});

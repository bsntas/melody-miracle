// ─── Melody Miracle Service Worker ───────────────────────────────────────────
// Cache version — bump this string whenever assets change (same cadence as ?v= query strings).
const CACHE = 'melody-miracle-20261222.1'; // Session edits survive sync conflicts; Done uploads

// Per-file version strings — must match exactly what index.html and app.js request.
const V_APP        = '20261222.1'; // app.js (Done / leaving a past session uploads its edits)
const V_GH         = '20261222.1'; // github-store.js (conflicts merge unsent edits)
const V_SYNC       = '20261222.1'; // session-sync.js (tracks and merges unsent session edits)
const V_CSS        = '20261206.8'; // style.css (Watch's inline player and Up next)
const V_FUNDS_LIVE = '20260903.1'; // funds-live.js (Firebase pending queue for funds)
const V_AUTH       = '20260818.3'; // auth.js (unchanged)
const V_LIVE       = '20260816.2'; // live.js (unchanged)
const V_CORE       = '20261222.1'; // store.js (reload keeps unsent edits)
const V_FAV        = '20261201.5'; // favourites.js (PlaylistStore: users/<uid>/playlist)
const PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  `./css/style.css?v=${V_CSS}`,
  `./js/app.js?v=${V_APP}`,
  `./js/store.js?v=${V_CORE}`,
  `./js/github-store.js?v=${V_GH}`,
  `./js/session-sync.js?v=${V_SYNC}`,
  `./js/live.js?v=${V_LIVE}`,
  `./js/auth.js?v=${V_AUTH}`,
  `./js/favourites.js?v=${V_FAV}`,
  `./js/funds-live.js?v=${V_FUNDS_LIVE}`,
  './icons/icon-192.png',
  './icons/icon-512.png',
  './favicon.png',
];

// ── Install: pre-cache the app shell ─────────────────────────────────────────
// Use cache:'reload' so every install always fetches from the server, bypassing
// any HTTP/CDN cache. Without this, a stale CDN response for index.html could
// be baked into the new SW cache even after the version string has changed.
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(PRECACHE.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

// ── Activate: delete stale caches, then tell open windows to reload ───────────
// postMessage is used instead of client.navigate() because navigate() can fail
// silently in installed PWA contexts. The page listens for SW_UPDATED and calls
// window.location.reload() itself, which always works.
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => {
        const stale = keys.filter(k => k !== CACHE);
        const isUpdate = stale.length > 0;
        return Promise.all(stale.map(k => caches.delete(k)))
          .then(() => self.clients.claim())
          .then(() => {
            if (!isUpdate) return;
            return self.clients.matchAll({ type: 'window' }).then(clients =>
              Promise.all(clients.map(c => c.postMessage({ type: 'SW_UPDATED' })))
            );
          });
      })
  );
});

// ── Fetch strategy ────────────────────────────────────────────────────────────
// Data files (bhajans.json, sessions.json): network-first so updates are seen immediately.
// Everything else: cache-first for offline reliability.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Cross-origin requests (GitHub API, raw.githubusercontent.com, Firebase) go
  // straight to the network — never cache them here.
  if (url.origin !== self.location.origin) return;
  const isData = url.pathname.endsWith('.json') && url.pathname.includes('/data/');

  if (isData) {
    // Network-first: fresh data when online, fall back to cache when offline.
    e.respondWith(
      fetch(e.request)
        .then(res => {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
          return res;
        })
        .catch(() => caches.match(e.request))
    );
  } else {
    // Cache-first: fast loads, works offline.
    e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request))
    );
  }
});

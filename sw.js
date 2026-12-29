// ─── Melody Miracle Service Worker ───────────────────────────────────────────
// Cache version — bump this string whenever assets change (same cadence as ?v= query strings).
const CACHE = 'melody-miracle-20261229.8'; // Live session, funds and sync fixes

// Bhajans and session history, kept across app updates so an update doesn't leave the
// app without them until it is next online.
const DATA_CACHE = 'melody-miracle-data';
const isData = url => url.pathname.endsWith('.json') && url.pathname.includes('/data/');

// Per-file version strings — must match exactly what index.html and app.js request.
const V_APP        = '20261229.8'; // app.js (live edits merged, host handover, funds amounts by week)
const V_GH         = '20261229.8'; // github-store.js (limited retries, files over 1 MB)
const V_SYNC       = '20261229.6'; // session-sync.js (missing ids)
const V_CSS        = '20261229.5'; // style.css (singer aliases removed)
const V_FUNDS_LIVE = '20261229.8'; // funds-live.js (amounts by week, receipts approved in one write)
const V_AUTH       = '20261229.8'; // auth.js (profile that could not be read)
const V_LIVE       = '20261229.8'; // live.js (edits merged, one host at a time)
const V_CORE       = '20261229.8'; // store.js (fields edited in the app)
const V_SERIES     = '20261229.4'; // series.js (roles, sync per series)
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
  `./js/series.js?v=${V_SERIES}`,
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
      .then(async keys => {
        // Only this app's: other pages on this origin have caches too
        const stale = keys.filter(k => k.startsWith('melody-miracle-') && k !== CACHE && k !== DATA_CACHE);
        const isUpdate = stale.length > 0;
        // Versions before DATA_CACHE kept the data with the app shell
        if (isUpdate && !keys.includes(DATA_CACHE)) await moveData(stale).catch(() => {});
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

async function moveData(from) {
  const data = await caches.open(DATA_CACHE);
  for (const name of from) {
    const old = await caches.open(name);
    for (const req of await old.keys()) {
      const res = isData(new URL(req.url)) && await old.match(req);
      if (res?.ok) await data.put(req, res);
    }
  }
}

// ── Fetch strategy ────────────────────────────────────────────────────────────
// Data files (bhajans.json, sessions.json): network-first so updates are seen immediately.
// Everything else: cache-first for offline reliability.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Cross-origin requests (GitHub API, raw.githubusercontent.com, Firebase) go
  // straight to the network — never cache them here.
  if (url.origin !== self.location.origin) return;

  if (isData(url)) {
    // Network-first: fresh data when online, fall back to cache when offline.
    // Only good answers are kept: an error page would replace the last good copy.
    e.respondWith(
      fetch(e.request)
        .then(res => {
          if (res.ok) {
            const clone = res.clone();
            e.waitUntil(caches.open(DATA_CACHE).then(c => c.put(e.request, clone)).catch(() => {}));
          }
          return res;
        })
        .catch(async () => {
          const saved = await caches.match(e.request);
          if (!saved) return Response.error();
          const headers = new Headers(saved.headers);
          headers.set('x-mm-saved-copy', '1'); // SessionStore.load() reads this
          return new Response(saved.body, { status: saved.status, headers });
        })
    );
  } else {
    // Cache-first: fast loads, works offline.
    e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request))
    );
  }
});

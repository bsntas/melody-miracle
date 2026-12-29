// ─── Melody Miracle Service Worker ───────────────────────────────────────────
// One version for the whole app: `npm run bump` sets it here and in every ?v=, so a
// change to any file reaches everyone, and no file is ever loaded under two versions.
const VERSION = '20261229.10';
const CACHE = `melody-miracle-${VERSION}`;

// Bhajans and session history, kept across app updates so an update doesn't leave the
// app without them until it is next online.
const DATA_CACHE = 'melody-miracle-data';
const isData = url => url.pathname.endsWith('.json') && url.pathname.includes('/data/');

// Every file requested with ?v= (tests/unit/version.test.mjs checks none is missing)
const CODE = [
  'css/style.css',
  'js/app.js',
  'js/auth.js',
  'js/favourites.js',
  'js/firebase.js',
  'js/funds-live.js',
  'js/github-store.js',
  'js/live.js',
  'js/series.js',
  'js/session-base.js',
  'js/session-sync.js',
  'js/store.js',
  'js/app/account.js',
  'js/app/add-bhajan.js',
  'js/app/bhajan-form.js',
  'js/app/bhajan.js',
  'js/app/browse.js',
  'js/app/dashboard.js',
  'js/app/funds.js',
  'js/app/history.js',
  'js/app/install.js',
  'js/app/live-session.js',
  'js/app/player.js',
  'js/app/series.js',
  'js/app/settings.js',
  'js/app/shared.js',
];
const PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  ...CODE.map(f => `./${f}?v=${VERSION}`),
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
// Data files (bhajans.json, series/*.json): network-first so updates are seen immediately.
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

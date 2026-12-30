// ─── Melody Miracle Service Worker ───────────────────────────────────────────
// One version for the whole app: `npm run bump` sets it here and in every ?v=, so a
// change to any file reaches everyone, and no file is ever loaded under two versions.
const VERSION = '20261230.4';
const CACHE = `melody-miracle-${VERSION}`;

// The bhajan catalog, which js/store.js keeps there itself: not this app's shell, so
// updates leave it alone.
const DATA_CACHE = 'melody-miracle-data';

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
  'js/app/entry.js',
  'js/app/funds.js',
  'js/app/funds-dues.js',
  'js/app/funds-forms.js',
  'js/app/history.js',
  'js/app/reorder.js',
  'js/app/install.js',
  'js/app/live-session.js',
  'js/app/player.js',
  'js/app/series.js',
  'js/app/session-home.js',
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
      .then(keys => {
        // Only this app's: other pages on this origin have caches too
        const stale = keys.filter(k => k.startsWith('melody-miracle-') && k !== CACHE && k !== DATA_CACHE);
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

// ── Fetch: cache first, for fast loads that work offline ─────────────────────
self.addEventListener('fetch', e => {
  // Cross-origin requests (the data on GitHub, Firebase) go straight to the network
  if (new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    // A link to the app may carry a query (?source=…): it is the same page
    caches.match(e.request, { cacheName: CACHE, ignoreSearch: e.request.mode === 'navigate' }).then(cached => cached || fetch(e.request))
  );
});

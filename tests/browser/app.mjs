// Opens the app in Chromium as a given person, with a stand-in for Firebase
// (firebase-stub.js) and tests/fixtures in place of the catalog and the history, so
// changing the real data can't break a test. Nothing outside localhost is reached.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { currentVersion } from '../../scripts/bump.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '../..');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
};
const fixture = async name => JSON.parse(await readFile(path.join(HERE, '../fixtures', name), 'utf8'));

export const BHAJANS = await fixture('bhajans.json');
export const SESSIONS = await fixture('sessions.json');
export const SERIES_ID = 'weekendbhajansecityhsr';
export const SERIES = `melody-miracle/series/${SERIES_ID}`;
export const ROOMS = `${SERIES}/rooms`;
// A device's copy of the history
export const SAVED = `bm-sessions-v2:${SERIES_ID}`;

// The days as the browser has them: same clock, same time zone
export const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('en-CA');
};
export const TODAY = day();
export const ROOM = `${SERIES_ID}-${TODAY}`;

const USER = { uid: 'u1', email: 'tester@example.com', displayName: 'Asha Test', photoURL: '' };

// What Firebase holds at the start: one series, with the tester as admin and cashier
export const seed = () => ({
  'melody-miracle': {
    series: {
      [SERIES_ID]: {
        meta: { name: 'Weekend Bhajans E-City HSR', createdBy: 'u1' },
        members: {
          u1: { name: 'Asha', email: USER.email, addedAt: 1 },
          u2: { name: 'Ravi', email: 'r@example.com', addedAt: 2 },
        },
        admins: { u1: true },
        funds: { settings: { cashier: USER.email, rate: 100, startDate: '2026-10-01' }, households: {} },
      },
    },
    series_index: { [SERIES_ID]: 'Weekend Bhajans E-City HSR', other: 'Other Satsang' },
    memberships: { u1: { [SERIES_ID]: true } },
    users: { u1: { profile: { singerName: 'Isha' } } },
  },
});

export async function serve(handler = null) {
  const server = http.createServer(async (req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html');
    if (await handler?.(url, req, res)) return;
    const file = path.join(ROOT, path.normalize(url));
    if (!existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'text/plain' });
    res.end(await readFile(file));
  });
  await new Promise(done => server.listen(0, done));
  return { url: `http://localhost:${server.address().port}/`, close: () => server.close() };
}

let browser, site;
export function useBrowser() {
  before(async () => {
    [browser, site] = await Promise.all([chromium.launch(), serve()]);
  });
  after(async () => {
    await browser?.close();
    site?.close();
  });
}
export const newContext = options => browser.newContext(options);

const CORS = { 'access-control-allow-origin': '*' };

// The app, open and ready. `page.errors` collects anything that went wrong in it.
export async function open({ guest = false, viewport = { width: 390, height: 844 }, dark = false, data = seed(), workers = false, url = site.url } = {}) {
  const context = await browser.newContext({
    viewport,
    colorScheme: dark ? 'dark' : 'light',
    serviceWorkers: workers ? 'allow' : 'block', // a worker would serve cached files
    hasTouch: viewport.width < 700,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on('pageerror', e => page.errors.push(`Page error: ${e.message}`));
  page.on('console', m => {
    if (m.type() === 'error' && !/ERR_FAILED|Failed to load/.test(m.text())) page.errors.push(m.text());
  });
  await page.addInitScript(([tree, user, version]) => {
    window.__seed = tree;
    window.__user = user;
    // The app's own copy of a module, not a second one
    window.__import = name => import(`/js/${name}?v=${version}`);
  }, [data, guest ? null : USER, currentVersion()]);
  await context.route(u => u.hostname !== 'localhost', route => {
    if (!route.request().url().includes('gstatic.com/firebasejs')) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', headers: CORS, body: `export * from '${url}tests/browser/firebase-stub.js'` });
  });
  // The data repository. The API stays out of reach unless a test answers for it.
  await context.route('https://raw.githubusercontent.com/bsntas/melody-miracle-data/**', route =>
    route.fulfill({ json: route.request().url().endsWith('/data/bhajans.json') ? BHAJANS : SESSIONS }));
  await context.route('**/firebase-stub.js', async route =>
    route.fulfill({ contentType: 'text/javascript', headers: CORS, body: await readFile(path.join(HERE, 'firebase-stub.js'), 'utf8') }));
  await page.goto(url);
  await page.waitForSelector('#app:not(.hidden)', { timeout: 20000 });
  await wait(page, 700);
  return page;
}

// A test whose body returns { ok, ...whatever helps to see why not }
export const check = (name, body) => test(name, async () => {
  const { ok, ...details } = await body();
  assert.ok(ok, JSON.stringify(details, null, 2));
});

// ── Doing things in the app ─────────────────────────────────────────────────
export const wait = (page, ms = 500) => page.waitForTimeout(ms);
// A click that doesn't mind what is on top (a toast, mostly)
export const click = (page, selector) => page.evaluate(s => document.querySelector(s).click(), selector);
export const goTo = async (page, hash) => {
  await page.evaluate(h => { location.hash = h; }, hash);
  await wait(page);
};
export const hashOf = page => page.evaluate(() => location.hash);
export const toast = page => page.$eval('#toast', e => e.textContent);
export const dbGet = (page, at) => page.evaluate(a => window.__fb.get(a), at);
export const dbSet = (page, at, value) => page.evaluate(([a, v]) => window.__fb.set(a, v), [at, value]);
export const stored = (page, key) => page.evaluate(k => JSON.parse(localStorage[k] || 'null'), key);
export const history = page => stored(page, SAVED);
export const sessionText = async page => (await page.innerText('#session-content')).replace(/\s+/g, ' ').slice(0, 200);
export const dialog = async page => (await page.isVisible('#modal-confirm')
  ? `${await page.innerText('#mconfirm-title')} | ${await page.innerText('#mconfirm-body')}` : null);
export const openModals = page => page.$$eval('.modal-overlay:not(.hidden)', all => all.map(e => e.id).join());

// "This will stay on this device" comes up without GitHub sync
export const acceptNoSync = async page => {
  if (!(await page.isVisible('#btn-mnopat-ok'))) return;
  await click(page, '#btn-mnopat-ok');
  await wait(page);
};

// Start hosting a session, for today unless a date is given
export async function host(page, date = null) {
  await goTo(page, '#session');
  await click(page, '#btn-session-start');
  await wait(page);
  await acceptNoSync(page);
  if (date) await page.fill('#sf-date', date);
  await click(page, '#btn-mform-submit');
  await wait(page, 700);
}
export const entry = (id, more = {}) => ({
  id, bhajan_id: 'aao-aao-nandalala', bhajan_title: `Song ${id}`, singers: ['Isha'], pitch: '1 Pancham / C', ...more,
});

// Host a session with n bhajans e0, e1, …; returns where Firebase keeps them
export async function hostWith(page, n = 4) {
  await host(page);
  const key = `${ROOMS}/${ROOM}/state/bhajans`;
  await dbSet(page, key, Array.from({ length: n }, (_, i) => ({
    id: `e${i}`, bhajan_id: `b${i}`, bhajan_title: `Song ${i}`, bhajan_deity: 'Sai', singers: ['Isha'], notes: '', addedAt: 'x',
  })));
  await wait(page);
  return key;
}
export const idsAt = (page, key) => page.evaluate(k => Object.values(window.__fb.get(k) || {}).map(b => b.id).join(), key);
// The element with the focus, and the dialog it is in
export const focusOf = page => page.evaluate(() => {
  const e = document.activeElement;
  return `${e.id ? `#${e.id}` : e.className}|${e.closest('.modal-overlay')?.id || ''}`;
});

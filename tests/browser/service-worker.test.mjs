// Updating the service worker, and what it answers offline
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { currentVersion } from '../../scripts/bump.mjs';
import { ROOT, newContext, open, serve, useBrowser, wait } from './app.mjs';

useBrowser();

test('an update replaces the app and leaves the catalog and other caches alone', async () => {
  let version = 'old';
  const sw = await readFile(`${ROOT}/sw.js`, 'utf8');
  const site = await serve((url, req, res) => {
    if (url === '/t.html') return res.writeHead(200, { 'content-type': 'text/html' }).end('<p>x');
    if (url !== '/sw.js') return false;
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
    return res.end(version === 'old' ? sw.replace(/const VERSION = '[^']*'/, "const VERSION = 'old'") : sw);
  });
  const context = await newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${site.url}t.html`);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js');
      if (!navigator.serviceWorker.controller) await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r));
      await (await caches.open('melody-miracle-data')).put('/data/bhajans.json', new Response('kept'));
      await (await caches.open('someone-elses')).put('/zz', new Response('1'));
    });
    version = 'new';
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration()).update();
      for (let i = 0; i < 100 && (await caches.keys()).includes('melody-miracle-old'); i++) await new Promise(r => setTimeout(r, 100));
    });
    await wait(page, 300);
    const names = await page.evaluate(() => caches.keys());
    assert.deepEqual(names.sort(), [`melody-miracle-${currentVersion()}`, 'melody-miracle-data', 'someone-elses'].sort());
    assert.equal(await page.evaluate(async () => (await caches.match('/data/bhajans.json')).text()), 'kept');
  } finally {
    await context.close();
    site.close();
  }
});

test('the app opens offline', async () => {
  const page = await open({ guest: true, workers: true });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async v => (await (await caches.open(`melody-miracle-${v}`)).keys()).length > 20, currentVersion());
  await page.context().route('https://raw.githubusercontent.com/**', route => route.abort());
  await page.context().route('http://localhost:*/**', route =>
    (route.request().url().includes('firebase-stub') ? route.fallback() : route.abort()));
  await page.reload();
  await page.waitForSelector('#app:not(.hidden)');
  await page.waitForSelector('#view-browse .bhajan-item');
  // the same from a link with a query
  await page.goto(`${page.url().split('#')[0]}?source=link`);
  await page.waitForSelector('#view-browse .bhajan-item');
  assert.deepEqual(page.errors, []);
});

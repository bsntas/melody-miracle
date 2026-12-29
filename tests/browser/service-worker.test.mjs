// Updating the service worker, and what it answers offline
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { currentVersion } from '../../scripts/bump.mjs';
import { ROOT, newContext, open, serve, useBrowser, wait } from './app.mjs';

useBrowser();

const DATA = '[{"n":1}]';

test('an update replaces the app and keeps the data', async () => {
  let version = 'old', data = 'ok';
  const sw = await readFile(`${ROOT}/sw.js`, 'utf8');
  const site = await serve((url, req, res) => {
    if (url === '/t.html') return res.writeHead(200, { 'content-type': 'text/html' }).end('<p>x');
    if (url === '/sw.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
      return res.end(version === 'old' ? sw.replace(/const VERSION = '[^']*'/, "const VERSION = 'old'") : sw);
    }
    if (!url.startsWith('/data/')) return false;
    if (data === 'down') return req.socket.destroy();
    if (data === 'error') return res.writeHead(500).end('oops');
    return res.writeHead(200, { 'content-type': 'application/json' }).end(DATA);
  });
  const context = await newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${site.url}t.html`);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js');
      if (!navigator.serviceWorker.controller) await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r));
    });
    // [status, "came from the saved copy", body]
    const get = (url = '/data/bhajans.json') => page.evaluate(async u => {
      try {
        const res = await fetch(u);
        return [res.status, res.headers.get('x-mm-saved-copy'), await res.text()];
      } catch { return 'network error'; }
    }, url);

    assert.deepEqual(await get(), [200, null, DATA]);
    await wait(page, 300);
    await page.evaluate(async () => (await caches.open('someone-elses')).put('/zz', new Response('1')));

    version = 'new';
    data = 'down';
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration()).update();
      for (let i = 0; i < 100 && (await caches.keys()).includes('melody-miracle-old'); i++) await new Promise(r => setTimeout(r, 100));
    });
    await wait(page, 300);
    const caches_ = await page.evaluate(() => caches.keys());
    assert.deepEqual(caches_.sort(), [`melody-miracle-${currentVersion()}`, 'melody-miracle-data', 'someone-elses'].sort());
    assert.deepEqual(await get(), [200, '1', DATA], 'offline: the saved copy');
    data = 'error';
    assert.equal((await get())[0], 500);
    data = 'down';
    assert.deepEqual(await get(), [200, '1', DATA], 'an error does not replace the saved copy');
    assert.equal(await get('/data/other.json'), 'network error');
  } finally {
    await context.close();
    site.close();
  }
});

test('the app opens offline', async () => {
  const page = await open({ guest: true, workers: true });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async v => (await (await caches.open(`melody-miracle-${v}`)).keys()).length > 20, currentVersion());
  await page.reload(); // now through the worker, which keeps the data
  await wait(page, 1000);
  await page.context().route('http://localhost:*/**', route =>
    (route.request().url().includes('firebase-stub') ? route.fallback() : route.abort()));
  await page.reload();
  await page.waitForSelector('#app:not(.hidden)');
  await page.waitForSelector('#view-browse .bhajan-item');
  assert.deepEqual(page.errors, []);
});

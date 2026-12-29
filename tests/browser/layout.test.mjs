// Every screen, checked for text contrast (light and dark), tap targets and width
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROOM, ROOMS, SERIES_ID, acceptNoSync, click, dbSet, day, goTo, history, open, seed, useBrowser, wait } from './app.mjs';

useBrowser();

const data = () => {
  const tree = seed();
  const [paid, late] = [day(-21), day(-14)];
  tree['melody-miracle'].series[SERIES_ID].funds = {
    settings: { cashier: 'tester@example.com', rate: 100, startWeek: paid },
    households: { h1: { name: 'H1', members: ['Isha'], since: paid }, h2: { name: 'H2', members: ['Ravi'], since: paid } },
    payments: { p1: { household: 'h1', member: 'Isha', amount: 250, date: late, transactionId: 't', weeks: paid, recordedAt: '1' } },
    pending: { x: { id: 'x', household: 'h2', member: 'Ravi', amount: 100, date: late, transactionId: 'R' } },
  };
  return tree;
};

// Opens one screen after the other and calls `look(name)` on each
async function tour(page, look) {
  const tap = async (selector, ms = 300) => {
    if (await page.$(selector)) await click(page, selector);
    await wait(page, ms);
  };
  for (const view of ['dashboard', 'browse', 'browse/listen', 'browse/watch', 'history', 'singers', 'singer/Isha', 'sung', 'funds', 'series', 'session']) {
    await goTo(page, `#${view}`);
    await look(view);
    if (view === 'funds') {
      await page.evaluate(() => [...document.querySelectorAll('#funds-content button')].find(b => b.textContent.trim() === 'Transactions').click());
      await wait(page, 300);
      await look('funds, transactions');
    }
  }
  const saved = (await history(page)).find(s => s.id);
  await goTo(page, `#session-detail/${saved.id}`);
  await look('saved session');
  await tap('#btn-detail-edit-toggle');
  await acceptNoSync(page);
  await look('saved session, editing');
  await goTo(page, '#browse');
  await tap('.bhajan-item .bhajan-item-title', 400);
  await look('bhajan sheet');
  await tap('#mbhajan-close');
  await tap('#btn-new-bhajan');
  await look('no-sync warning');
  await tap('#btn-mnopat-ok');
  await look('new bhajan');
  await tap('#mnb-close');
  await tap('#btn-clear-filters');
  await look('filters');
  await tap('#mfilter-close');
  await page.evaluate(() => document.querySelector('#modal-settings').classList.remove('hidden'));
  await look('settings');
  await page.evaluate(() => document.querySelector('#modal-settings').classList.add('hidden'));
  await goTo(page, '#session');
  await tap('#btn-session-start');
  await acceptNoSync(page);
  await look('new session');
  await tap('#btn-mform-submit', 600);
  await dbSet(page, `${ROOMS}/${ROOM}/state/bhajans`, [
    { id: '1', bhajan_id: 'aao-aao-nandalala', bhajan_title: 'Aao', bhajan_deity: 'Krishna', singers: ['Isha'], pitch: '1 Pancham / C', notes: 'n' },
    { id: '2', bhajan_id: 'aa-gyen-baba-ji', bhajan_title: 'Aa Gyen', bhajan_deity: 'Sai', singers: ['Ravi'], pitch: '2 Pancham / D' },
  ]);
  await wait(page, 300);
  await look('live session');
  await tap('#btn-live-edit-toggle');
  await look('live session, editing');
  await tap('#btn-add-bhajan-live');
  await look('add bhajan');
  await tap('#mab-close');
  await tap('#btn-live-edit-toggle');
  await tap('#btn-start-playing', 500);
  await look('playing');
}

// Text below 4.5:1 (3:1 when large), as { element: ratio }
const lowContrast = () => {
  const channel = c => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const luminance = c => 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = colour => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = '#000';
    canvas.fillStyle = colour;
    canvas.fillRect(0, 0, 1, 1);
    const d = canvas.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const backdrop = element => {
    const layers = [];
    for (let e = element; e && layers.at(-1)?.[3] !== 1; e = e.parentElement) {
      const style = getComputedStyle(e);
      // Of a gradient, the lightest colour: the hardest for the white text on them
      const gradient = style.backgroundImage.match(/(rgba?|color|oklab)\([^)]*\)/g);
      if (gradient) layers.push(gradient.map(rgba).sort((a, b) => luminance(b) - luminance(a))[0]);
      else if (rgba(style.backgroundColor)[3] > 0) layers.push(rgba(style.backgroundColor));
    }
    return layers.reduceRight((under, layer) => over(layer, under), rgba(getComputedStyle(document.body).backgroundColor));
  };
  const found = {};
  for (const e of document.querySelectorAll('body *')) {
    const text = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!text || e.closest(':disabled') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (e.getBoundingClientRect().width <= 1) continue;
    const style = getComputedStyle(e), behind = backdrop(e);
    const [a, b] = [luminance(over(rgba(style.color), behind)), luminance(behind)];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(style.fontSize);
    if (ratio < (size >= 24 || (size >= 18.6 && style.fontWeight >= 700) ? 3 : 4.5)) {
      found[e.id ? `#${e.id}` : `${e.localName}.${[...e.classList].join('.')}`] = ratio.toFixed(2);
    }
  }
  return found;
};

// Controls that answer to a tap in less than 30 × 40 px, as { element: size }. Measured
// by hitting the page around their middle, so an invisible ::after counts. Left out:
// links in text and titles (their whole row can be tapped) and overlapping avatars.
const smallTargets = () => {
  const found = {}, seen = {};
  for (const e of document.querySelectorAll('button:not(.sdh-avatar), select, input:not([type=hidden])')) {
    const name = e.id ? `#${e.id}` : `${e.localName}.${[...e.classList].join('.')}`;
    if (!e.checkVisibility({ visibilityProperty: true }) || e.closest(':disabled') || /checkbox|radio/.test(e.type)) continue;
    if ((seen[name] = (seen[name] || 0) + 1) > 3) continue; // rows of a list are alike
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const box = e.getBoundingClientRect();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const hit = (dx, dy) => {
      const t = document.elementFromPoint(x + dx, y + dy);
      return t && (t === e || e.contains(t));
    };
    if (!hit(0, 0)) continue; // behind something
    const reach = (dx, dy) => {
      let n = 0;
      while (n < 30 && hit(dx * (n + 1), dy * (n + 1))) n++;
      return n;
    };
    const [width, height] = [reach(-1, 0) + reach(1, 0) + 1, reach(0, -1) + reach(0, 1) + 1];
    if (width < 30 || height < 40) found[name] = `${width}×${height}`;
  }
  return found;
};

// What sticks out of the screen, apart from rows that scroll sideways
const overflow = () => {
  const found = {};
  if (document.documentElement.scrollWidth > innerWidth) found.page = document.documentElement.scrollWidth;
  const top = document.querySelector('.modal-overlay:not(.hidden)') || document.body;
  for (const e of top.querySelectorAll('button, a, h2, h3')) {
    if (!e.checkVisibility() || e.closest('.browse-listen-chips, .funds-grid-wrap, .watch-chips, .filter-active-chips, .sr-only')) continue;
    const box = e.getBoundingClientRect();
    if (box.width && (box.right > innerWidth + 1 || box.left < -1)) found[e.id || e.className] = `${box.left}–${box.right}`;
  }
  return found;
};

// A sheet that is still sliding in measures wrong. Spinners and the like never finish.
const settled = () => Promise.all(document.getAnimations()
  .filter(a => a.effect?.getComputedTiming().endTime < Infinity).map(a => a.finished.catch(() => {})));

const look = (name, options, ...checks) => test(name, async () => {
  const page = await open({ data: data(), ...options });
  const found = {};
  await tour(page, async view => {
    await page.evaluate(settled);
    for (const f of checks) for (const [k, v] of Object.entries(await page.evaluate(f))) (found[`${k} ${v}`] ||= []).push(view);
  });
  assert.deepEqual(found, {});
  assert.deepEqual(page.errors, []);
});

look('light: contrast and tap targets', {}, lowContrast, smallTargets);
look('dark: contrast', { dark: true }, lowContrast);
look('nothing sticks out at 320 px', { viewport: { width: 320, height: 740 } }, overflow);

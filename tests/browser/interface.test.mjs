// Keyboard, dialogs and messages
import { check, click, focusOf, goTo, hashOf, hostWith, idsAt, open, openModals, seed, SERIES_ID, useBrowser, wait } from './app.mjs';

useBrowser();

const toast = page =>
  page.evaluate(() => {
    const t = document.querySelector('#toast');
    return t.classList.contains('show') ? t.textContent : '';
  });

check('the singer name is asked for once', async () => {
  const s = seed();
  s['melody-miracle'].users = {};
  const p = await open({ data: s });
  const a = await p.isVisible('#modal-onboarding');
  await click(p, '#btn-onboard-skip');
  await p.reload();
  await wait(p, 1500);
  const b = await p.isVisible('#modal-onboarding');
  const q = await open({ data: seed() });
  await q.addInitScript(() => (window.__getFail = '/profile'));
  await q.reload();
  await wait(q, 1500);
  return { ok: a && !b && !(await q.isVisible('#modal-onboarding')), a, b, errors: [...p.errors, ...q.errors] };
});

check('Browse by keyboard: open a bhajan, stay in it, come back', async () => {
  const p = await open();
  const r = {};
  await goTo(p, '#browse');
  const sel = '#view-browse .bhajan-item';
  await p.focus(sel);
  await p.keyboard.press('Enter');
  await wait(p);
  r.open = await openModals(p);
  r.focus = await focusOf(p);
  r.hash = await p.evaluate(() => location.hash);
  r.role = await p.$eval('#modal-bhajan .modal-box', b =>
    [b.getAttribute('role'), document.getElementById(b.getAttribute('aria-labelledby')).textContent].join(),
  );
  const inside = [];
  for (let i = 0; i < 25; i++) {
    await p.keyboard.press('Tab');
    inside.push(
      await p.evaluate(() => {
        const e = document.activeElement;
        return e === document.body || !!e.closest('.modal-overlay');
      }),
    );
  }
  r.trapped = inside.every(Boolean);
  await p.keyboard.press('Escape');
  await wait(p);
  r.closed = await openModals(p);
  r.back = await p.evaluate(() => document.activeElement === document.querySelector('#view-browse .bhajan-item'));
  r.hash2 = await p.evaluate(() => location.hash);
  r.inert = await p.evaluate(() => document.getElementById('app').inert);
  await p.focus(sel + ':nth-of-type(3)').catch(() => {});
  await p.keyboard.press(' ');
  await wait(p);
  r.space = await openModals(p);
  return {
    ok:
      r.open === 'modal-bhajan' &&
      /modal-bhajan$/.test(r.focus) &&
      /^dialog,./.test(r.role) &&
      r.trapped &&
      !r.closed &&
      r.back &&
      r.hash2.startsWith('#browse') &&
      !r.inert &&
      r.space === 'modal-bhajan' &&
      !p.errors.length,
    ...r,
    errors: p.errors,
  };
});

check('History, singers and dashboard by keyboard', async () => {
  const p = await open();
  const r = {};
  await goTo(p, '#history');
  await p.focus('#view-history .session-card-label');
  await p.keyboard.press('Enter');
  await wait(p);
  r.h = await p.evaluate(() => location.hash);
  await p.focus('.tl-title-link');
  await p.keyboard.press('Enter');
  await wait(p);
  r.m = await openModals(p);
  await p.keyboard.press('Escape');
  await wait(p);
  r.h2 = await p.evaluate(() => location.hash);
  await goTo(p, '#singers');
  await p.focus('.singer-card');
  await p.keyboard.press('Enter');
  await wait(p);
  r.s = await p.evaluate(() => location.hash);
  await goTo(p, '#dashboard');
  await p.focus('#stat-singers-card');
  await p.keyboard.press('Enter');
  await wait(p);
  r.st = await p.evaluate(() => location.hash);
  await goTo(p, '#dashboard');
  await p.focus('#dash-recent-sessions a.singer-link');
  await p.keyboard.press('Enter');
  await wait(p);
  r.link = await p.evaluate(() => location.hash);
  return {
    ok:
      /^#session-detail/.test(r.h) &&
      r.m === 'modal-bhajan' &&
      r.h2 === r.h &&
      /^#singer\//.test(r.s) &&
      r.st === '#singers' &&
      /^#singer\//.test(r.link) &&
      !p.errors.length,
    ...r,
    errors: p.errors,
  };
});

check('the no-sync warning: only Continue goes on', async () => {
  const p = await open();
  const r = {};
  await goTo(p, '#browse');
  const o = async () => {
    await click(p, '#btn-new-bhajan');
    await wait(p, 250);
  };
  await o();
  r.a = await openModals(p);
  await click(p, '#mnopat-close');
  await wait(p, 250);
  r.x = await openModals(p);
  await o();
  await p.keyboard.press('Escape');
  await wait(p, 250);
  r.esc = await openModals(p);
  await o();
  await p.mouse.click(5, 5);
  await wait(p, 250);
  r.out = await openModals(p);
  await o();
  await click(p, '#btn-mnopat-ok');
  await wait(p, 250);
  r.ok2 = await openModals(p);
  return {
    ok: r.a === 'modal-no-pat-warn' && !r.x && !r.esc && !r.out && r.ok2 === 'modal-new-bhajan' && !p.errors.length,
    ...r,
    errors: p.errors,
  };
});

check('a dialog over a dialog', async () => {
  const p = await open();
  const r = {};
  const k = await hostWith(p);
  await click(p, '#btn-discard-session');
  await wait(p);
  r.a = await openModals(p);
  await p.keyboard.press('Escape');
  await wait(p);
  r.b = await openModals(p);
  r.still = await idsAt(p, k);
  await click(p, '#btn-add-bhajan-live');
  await wait(p);
  r.add = await focusOf(p);
  await p.evaluate(() => {
    const f = document.querySelector('#modal-add-bhajan .bhajan-item');
    f?.focus();
  });
  await p.keyboard.press('Enter');
  await wait(p);
  r.step2 = await p.isVisible('#btn-mab-add').catch(() => null);
  await p.evaluate(() => document.querySelector('#modal-confirm').classList.remove('hidden'));
  await wait(p, 200);
  r.lower = await p.$eval('#modal-add-bhajan', e => e.inert);
  await p.evaluate(() => document.querySelector('#modal-confirm').classList.add('hidden'));
  await wait(p, 200);
  r.lower2 = await p.$eval('#modal-add-bhajan', e => e.inert);
  r.foc = await focusOf(p);
  return {
    ok:
      r.a === 'modal-confirm' &&
      !r.b &&
      r.still === 'e0,e1,e2,e3' &&
      r.lower &&
      !r.lower2 &&
      /modal-add-bhajan$/.test(r.foc) &&
      !p.errors.length,
    ...r,
    errors: p.errors,
  };
});

check('the welcome shows once, after signing in', async () => {
  const p = await open();
  const r = {};
  r.load = await toast(p);
  await p.reload();
  await wait(p, 1500);
  r.reload = await toast(p);
  await p.evaluate(() => sessionStorage.setItem('mm-signed-in', '1'));
  await p.reload();
  await p.waitForFunction(() => /Welcome/.test(document.querySelector('#toast').textContent));
  r.after = await toast(p);
  await p.reload();
  await wait(p, 1500);
  r.again = await toast(p);
  const g = await open({ guest: true });
  r.src = await g.evaluate(() => !!document.querySelector('#btn-sign-in'));
  await click(g, '#btn-sign-in');
  await wait(g, 2500);
  r.g = await toast(g);
  r.flag = await g.evaluate(() => sessionStorage.getItem('mm-signed-in'));
  return {
    ok: !r.load && !r.reload && /Welcome/.test(r.after) && !r.again && !p.errors.length,
    ...r,
    errors: p.errors,
  };
});

check('the deities follow the chosen period', async () => {
  const p = await open();
  const g = () => p.innerText('#dash-deities');
  const a = await g();
  await click(p, '.period-tab[data-period="3m"]');
  await wait(p, 200);
  const b = await g();
  const o = await p.evaluate(async SERIES_ID => {
    const S = await window.__import('store.js'),
      G = await window.__import('github-store.js');
    const d = JSON.parse(localStorage['bm-sessions-v2:' + SERIES_ID]);
    return [S.SessionStore, G.GitHubStore].map(C =>
      JSON.stringify([null, '2026-09-29'].map(f => C.prototype.deityDistribution.call({ _sessions: d }, f))),
    );
  }, SERIES_ID);
  return { ok: a !== b && o[0] === o[1] && !p.errors.length, b: b.slice(0, 60), same: o[0] === o[1] };
});

check('Escape closes the account menu', async () => {
  const p = await open();
  await p.click('#btn-auth');
  await wait(p, 200);
  const a = await p.isVisible('#auth-dropdown');
  await p.keyboard.press('Escape');
  await wait(p, 200);
  return { ok: a && !(await p.isVisible('#auth-dropdown')) };
});

check('Subrahmanya has its own colour', async () => {
  const p = await open();
  await goTo(p, '#browse');
  await p.fill('#browse-search', 'subrahmanya');
  await wait(p, 700);
  const c = await p.$$eval('#browse-list .deity-pill', e => [
    ...new Set(e.filter(x => /^Subrahmanya/.test(x.textContent.trim())).map(x => x.className)),
  ]);
  return { ok: c.length > 0 && c.every(x => /murugan/.test(x)), c };
});

check('a mistyped link opens the dashboard, and never breaks', async () => {
  const p = await open();
  await goTo(p, '#nowhere');
  const at = [await hashOf(p), await p.$$eval('.view.active', all => all.map(v => v.id).join())];
  await goTo(p, '#singer/%E0%A4%A');
  await goTo(p, '#bhajan/%E0%A4%A');
  return { ok: at.join() === '#dashboard,view-dashboard' && !p.errors.length, at, errors: p.errors };
});

check('a new version waits until nothing is being filled in', async () => {
  const p = await open();
  await goTo(p, '#browse');
  await click(p, '#btn-clear-filters');
  await p.evaluate(() => {
    window.__old = true;
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'SW_UPDATED' } }));
  });
  await wait(p, 1500);
  const waits = await p.evaluate(() => window.__old === true);
  await click(p, '#mfilter-close');
  await p.waitForFunction(() => !window.__old, null, { timeout: 5000 });
  return { ok: waits };
});

check('dashboard: a most sung bhajan opens', async () => {
  const p = await open();
  await goTo(p, '#dashboard');
  const bars = () => p.$$eval('#dash-activity-bars .activity-bar', all => all.length);
  const top = '#dash-top-bhajans a.rank-name';
  const name = await p.innerText(top);
  await click(p, top);
  await wait(p, 400);
  const opened = [await openModals(p), await hashOf(p)];
  return { ok: opened[0] === 'modal-bhajan' && opened[1].startsWith('#bhajan/') && await bars() >= 12, name, opened };
});

check('the header stays at the top, and the playing bhajan is scrolled to just below it', async () => {
  const p = await open();
  await hostWith(p, 20);
  await click(p, '#btn-start-playing');
  await wait(p, 600);
  for (let i = 0; i < 8; i++) { await click(p, '#btn-float-next'); await wait(p, 200); }
  await wait(p, 1200);
  const at = selector => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top, r.bottom]; }, selector);
  const [scrolled, header, current] = [await p.evaluate(() => window.scrollY), await at('#app-header'), await at('.session-entry-current')];
  await goTo(p, '#browse');
  await p.evaluate(() => window.scrollTo(0, 400));
  const ribbon = await at('.global-live-ribbon');
  return {
    ok: scrolled > 100 && header[0] === 0 && current[0] >= header[1] && current[0] < header[1] + 60 && ribbon[0] === header[1] && !p.errors.length,
    scrolled, header, current, ribbon, errors: p.errors,
  };
});

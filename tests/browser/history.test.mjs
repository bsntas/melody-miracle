// The session history: ids, dates, deleting, and syncing it to GitHub
import { acceptNoSync, check, click, dbGet, dbSet, focusOf, goTo, history, host, hostWith, open, openModals, ROOM, ROOMS, SAVED, SERIES_ID, SESSIONS, toast, useBrowser, wait } from './app.mjs';

useBrowser();

const base64 = value => Buffer.from(JSON.stringify(value)).toString('base64');

// A GitHub that holds the history; returns what is uploaded to it
async function sync(page) {
  const puts = [];
  await page.context().route('https://api.github.com/**', async route => {
    const request = route.request();
    if (!request.url().includes('/contents/data/series/')) return route.fulfill({ status: 404, body: '{}' });
    if (request.method() !== 'PUT') return route.fulfill({ json: { sha: 's1', content: base64(SESSIONS) } });
    puts.push(JSON.parse(Buffer.from(JSON.parse(request.postData()).content, 'base64').toString()));
    return route.fulfill({ json: { content: { sha: 's2' } } });
  });
  await dbSet(page, `melody-miracle/series_pat/${SERIES_ID}`, 'fake-token');
  await dbSet(page, `melody-miracle/series/${SERIES_ID}/sync`, true);
  await wait(page, 1500);
  return puts;
}

check("a singer's latest pitch for a bhajan is the one suggested", async () => {
  const p = await open();
  return p.evaluate(async SERIES_ID => {
    const r = {};
    const S = await window.__import('store.js'),
      G = await window.__import('github-store.js');
    for (const s of [
      new S.SessionStore({ id: SERIES_ID, name: 'x' }),
      new G.GitHubStore('t', { id: SERIES_ID, name: 'x' }),
    ]) {
      const by = {};
      for (const x of [...s.all()].reverse())
        for (const e of x.bhajans || [])
          for (const n of e.singers || []) if (e.pitch) (by[n + '|' + e.bhajan_id] ||= []).push(e.pitch);
      let bad = 0,
        tot = 0;
      for (const k in by) {
        if (by[k].length < 2) continue;
        tot++;
        if (s.singerBhajanPitch(...k.split('|')) !== by[k].at(-1)) bad++;
      }
      r[s.constructor.name] = { tot, bad };
    }
    r.ok = Object.values(r).every(x => x.bad === 0 && x.tot);
    return r;
  }, SERIES_ID);
});

check('one session per date, whatever its id looks like', async () => {
  const p = await open();
  const o = (await history(p)).find(x => x.id.startsWith('weekendbhaja-'));
  await goTo(p, '#history');
  await click(p, '#btn-add-backdated');
  await wait(p);
  await click(p, '#btn-mnopat-ok');
  await wait(p);
  await p.fill('#sf-date', o.date);
  await click(p, '#btn-mform-submit');
  await wait(p);
  const c = (await history(p)).filter(x => x.date === o.date).length,
    h = await p.evaluate(() => location.hash),
    m = await toast(p);
  // a free date still works
  await goTo(p, '#history');
  await click(p, '#btn-add-backdated');
  await wait(p);
  await click(p, '#btn-mnopat-ok');
  await wait(p);
  await p.fill('#sf-date', '2025-12-31');
  await click(p, '#btn-mform-submit');
  await wait(p);
  const free = (await history(p)).filter(x => x.date === '2025-12-31').length;
  return { ok: c === 1 && h.endsWith(o.id) && free === 1, m, h, errors: p.errors };
});

check('a session saved without an id opens', async () => {
  const p = await open();
  const s = (await history(p)).filter(x => x.date === '2026-05-23');
  await goTo(p, '#session-detail/' + s[0].id);
  return {
    ok: s.length === 1 && /bhajans/.test(await p.innerText('#session-detail-content')),
    id: s[0].id,
    errors: p.errors,
  };
});

check("a shared session can't be deleted without sync; a local one can", async () => {
  const p = await open();
  const s = (await history(p))[3];
  await goTo(p, '#session-detail/' + s.id);
  await click(p, '#btn-detail-delete');
  await wait(p);
  const m = await toast(p),
    still = (await history(p)).some(x => x.id === s.id),
    dlg = await p.isVisible('#modal-confirm');
  // a local-only one can be deleted for good
  await p.evaluate(
    ([k]) => {
      const a = JSON.parse(localStorage[k]);
      a.push({ id: 'loc-2025-12-30', date: '2025-12-30', label: 'L', series: 'x', status: 'completed', bhajans: [] });
      localStorage[k] = JSON.stringify(a);
    },
    [SAVED],
  );
  await p.reload();
  await wait(p, 2500);
  await goTo(p, '#session-detail/loc-2025-12-30');
  await click(p, '#btn-detail-delete');
  await wait(p);
  await click(p, '#btn-mconfirm-ok');
  await wait(p);
  await p.reload();
  await wait(p, 2500);
  const loc = (await history(p)).some(x => x.id === 'loc-2025-12-30');
  return { ok: still && !dlg && !loc, m };
});

check('ended elsewhere: a device with sync saves it, and deletions are uploaded', async () => {
  const p = await open();
  const puts = await sync(p);
  await host(p);
  const c = await p.evaluate(r => Object.keys(window.__fb.get(r))[0], ROOMS);
  await p.evaluate(
    a => {
      const s = window.__fb.get(a + '/state');
      window.__fb.set(a + '/state', {
        ...s,
        phase: 'ended',
        bhajans: [{ id: 'q', bhajan_id: 'aao-aao-nandalala', bhajan_title: 'A', singers: ['Isha'] }],
      });
    },
    ROOMS + '/' + c,
  );
  await wait(p);
  const s = (await history(p)).filter(x => x.id === c);
  await goTo(p, '#session-detail/' + (await history(p)).find(x => x.date === '2026-05-23').id);
  const v = (await history(p))[5];
  await goTo(p, '#session-detail/' + v.id);
  await click(p, '#btn-detail-delete');
  await wait(p);
  await click(p, '#btn-mconfirm-ok');
  await wait(p, 1200);
  const last = puts.at(-1) || [];
  return {
    ok:
      s.length === 1 &&
      s[0].bhajans.length === 1 &&
      last.length === SESSIONS.length &&
      last.every(x => x.id) &&
      !last.some(x => x.id === v.id),
    n: last.length,
    puts: puts.length,
    m: await toast(p),
    errors: p.errors,
  };
});

check('Refresh says when it only has the saved copy', async () => {
  const p = await open();
  await click(p, '#btn-refresh');
  await wait(p, 700);
  const a = await toast(p);
  await p.context().route('**/data/series/**', r => r.abort());
  await click(p, '#btn-refresh');
  await wait(p, 700);
  const b = await toast(p);
  await p.context().route('**/data/series/**', r => r.fulfill({ json: SESSIONS  , status: 500 }));
  await click(p, '#btn-refresh');
  await wait(p, 700);
  const c = await toast(p);
  return {
    ok: a === 'Data refreshed' && /Could not refresh/.test(b) && /Could not refresh/.test(c),
    a,
    b,
    c,
    errors: p.errors,
  };
});

check('a save that keeps conflicting stops trying and stays pending', async () => {
  const p = await open();
  let puts = 0,
    blobs = 0;
  const sh = JSON.stringify(SESSIONS);
  await p.context().route('https://api.github.com/**', r => {
    const q = r.request(),
      u = q.url();
    if (q.method() === 'PUT' && u.includes('/data/series/')) {
      puts++;
      return r.fulfill({ status: 409, json: { message: 'conflict' } });
    }
    if (u.includes('/git/blobs/')) {
      blobs++;
      return r.fulfill({ contentType: 'application/json', body: sh });
    }
    if (u.includes('/contents/data/series/'))
      return r.fulfill({ json: { sha: 's1', size: 2e6, encoding: 'none', content: '' } });
    return r.fulfill({ status: 404, json: {} });
  });
  const r = await p.evaluate(
    async ([SERIES_ID]) => {
      const G = await window.__import('github-store.js');
      const s = new G.GitHubStore('t', { id: SERIES_ID, name: 'Weekend Bhajans E-City HSR' });
      await s.load();
      const n = s.all().length,
        f = s.loadFailed;
      s.save({ ...s.all()[0], label: 'Edited' }, { local: true });
      s.commitNow('x');
      for (let i = 0; i < 120 && s._busy; i++) await new Promise(r => setTimeout(r, 100));
      return {
        n,
        f,
        busy: s._busy,
        st: s.syncStatus,
        pend: Object.keys(localStorage).some(k => k.startsWith('bm-pending-sessions')),
      };
    },
    [SERIES_ID],
  );
  return {
    ok: r.n === SESSIONS.length && !r.f && puts === 5 && blobs >= 1 && !r.busy && r.st === 'error' && r.pend,
    puts,
    blobs,
    r,
    errors: p.errors,
  };
});

check('a bhajan removed from a saved session can be put back', async () => {
  const p = await open();
  const r = {};
  const s = await p.evaluate(SAVED => {
    const s = JSON.parse(localStorage[SAVED])[2];
    return { id: s.id, b: s.bhajans.map(x => x.id) };
  }, SAVED);
  await goTo(p, '#session-detail/' + s.id);
  await click(p, '#btn-detail-edit-toggle');
  await wait(p, 300);
  if (await p.isVisible('#btn-mnopat-ok')) await click(p, '#btn-mnopat-ok');
  await wait(p, 300);
  const cur = () =>
    p.evaluate(
      ([SAVED, i]) =>
        JSON.parse(localStorage[SAVED])
          .find(x => x.id === i)
          .bhajans.map(x => x.id)
          .join(),
      [SAVED, s.id],
    );
  await p.click(`#session-detail-content .entry-action-btn >> nth=1`);
  await wait(p, 300);
  r.rm = (await cur()) === s.b.filter((_, i) => i !== 1).join();
  await p.click('.toast-action');
  await wait(p, 300);
  r.un = (await cur()) === s.b.join();
  await p.focus('#session-detail-content .notes-editable');
  await p.keyboard.press('Enter');
  await wait(p, 200);
  r.ed = await focusOf(p);
  await p.keyboard.type('hi there');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  r.note = await p.evaluate(([SAVED, i]) => JSON.parse(localStorage[SAVED]).find(x => x.id === i).bhajans[0].notes, [SAVED, s.id]);
  return {
    ok: r.rm && r.un && /notes-inline/.test(r.ed) && /hi there/.test(r.note) && !p.errors.length,
    ...r,
    errors: p.errors,
  };
});

check('adding a bhajan to a saved session leaves the live one alone', async () => {
  const p = await open();
  await hostWith(p);
  const room = `${ROOMS}/${ROOM}/state`;
  const live = JSON.stringify(await dbGet(p, room));
  const saved = (await history(p)).find(s => s.bhajans.length);
  const read = async () => (await history(p)).find(s => s.id === saved.id);
  await goTo(p, `#session-detail/${saved.id}`);
  const add = async (search, singer) => {
    await click(p, '#btn-detail-add-bhajan');
    await wait(p);
    await acceptNoSync(p);
    await p.fill('#mab-search', search);
    await wait(p, 600);
    await click(p, '#modal-add-bhajan .bhajan-item');
    await wait(p, 300);
    if (singer) await p.fill('#mab-singer', singer);
  };
  await add('Aao Aao Nandalala', 'New Singer');
  // Meanwhile the live session goes on
  await dbSet(p, `${room}/label`, 'Changed elsewhere');
  await wait(p, 300);
  const open1 = await openModals(p);
  await click(p, '#btn-mab-add');
  await wait(p);
  const one = await read();
  // No singer is fine here
  await add('Aa Gyen Baba Ji');
  await click(p, '#btn-mab-add');
  await wait(p);
  const two = await read();
  const now = await dbGet(p, room);
  const added = one.bhajans.find(e => e.bhajan_id === 'aao-aao-nandalala' && e.singers?.includes('New Singer'));
  return {
    ok: open1 === 'modal-add-bhajan' && added && one.bhajans.length === saved.bhajans.length + 1 && one.singers.includes('New Singer')
      && two.bhajans.length === one.bhajans.length + 1 && !(await openModals(p))
      && now.label === 'Changed elsewhere' && JSON.stringify({ ...now, label: JSON.parse(live).label }) === live && !p.errors.length,
    open1, one: one.bhajans.length, two: two.bhajans.length, now, live, errors: p.errors,
  };
});

check('a saved session is reordered with the arrow keys, and Cancel puts it back', async () => {
  const p = await open();
  const { id, before } = (h => { const s = h.find(x => (x.bhajans || []).filter(b => !/ganesh/i.test(b.bhajan_deity)).length > 3); return { id: s.id, before: s.bhajans.map(b => b.id) }; })(await history(p));
  const order = async () => (await history(p)).find(s => s.id === id).bhajans.map(b => b.id);
  await goTo(p, `#session-detail/${id}`);
  await click(p, '#btn-detail-edit-toggle');
  await wait(p);
  await acceptNoSync(p);
  await wait(p);
  await p.focus(`.session-bhajan-entry[data-entry-id="${before[1]}"] .drag-handle`);
  await p.keyboard.press('ArrowDown');
  await wait(p, 200);
  const one = await order();
  await p.keyboard.press('ArrowDown');
  await wait(p, 200);
  const two = await order();
  await click(p, '#btn-detail-cancel');
  await wait(p, 200);
  const back = await order();
  return { ok: one[2] === before[1] && two[3] === before[1] && one.length === before.length && back.join() === before.join(), before, one, two, back, errors: p.errors };
});

check("a saved session's singers follow its bhajans", async () => {
  const p = await open();
  const s = (await history(p))[0];
  const at = async () => (await history(p)).find(x => x.id === s.id);
  await goTo(p, `#session-detail/${s.id}`);
  await click(p, '#btn-detail-edit-toggle');
  await wait(p, 300);
  await acceptNoSync(p);
  const [a, b] = s.bhajans, name = e => e.singers?.[0] || e.singer;
  await click(p, `#session-detail-content [data-action="remove"][data-entry-id="${a.id}"]`);
  await wait(p, 300);
  const removed = (await at()).singers;
  await click(p, '.toast-action');
  await wait(p, 300);
  const back = (await at()).singers;
  await click(p, `#session-detail-content .singer-editable[data-entry-id="${b.id}"]`);
  await p.fill('.notes-inline-input', 'Zoya');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  const edited = (await at()).singers;
  return {
    ok: !removed.includes(name(a)) && back.includes(name(a)) && edited.includes('Zoya') && !edited.includes(name(b)) && edited.length === s.singers.length,
    a: name(a), b: name(b), removed, back, edited,
  };
});

check("without sync, a series with history on GitHub can't be deleted", async () => {
  const p = await open();
  await goTo(p, '#series');
  await click(p, '#btn-series-delete');
  await wait(p);
  const refused = await toast(p), asked = await openModals(p);
  await p.context().route('https://raw.githubusercontent.com/**', r => r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } }));
  await click(p, '#btn-series-delete');
  await wait(p);
  const asks = await openModals(p);
  return { ok: /history is on GitHub/.test(refused) && !asked && asks === 'modal-confirm', refused, asked, asks };
});

check("a bhajan's pitch, notes and singers are edited in place, live and saved", async () => {
  const p = await open();
  // Edits the entry `id` inside `box`, and presses Escape once: that changes nothing
  const edit = async (box, id) => {
    const at = kind => `${box} .${kind}-editable[data-entry-id="${id}"]`;
    await click(p, at('notes'));
    await p.fill('.notes-inline-input', 'never mind');
    await p.keyboard.press('Escape');
    await click(p, at('notes'));
    await p.fill('.notes-inline-input', ' twice ');
    await p.keyboard.press('Enter');
    await wait(p, 300);
    await click(p, at('singer'));
    await p.fill('.notes-inline-input', 'Zoya, Ravi');
    await p.keyboard.press('Enter');
    await wait(p, 300);
    await click(p, at('pitch'));
    await p.locator('.pitch-inline-select').first().selectOption('2 Pancham');
    await wait(p, 300);
  };
  const good = e => e.notes === 'twice' && e.singers.join() === 'Zoya,Ravi' && e.pitch_indian === '2 Pancham' && e.pitch_western === 'D' && e.pitch === '2 Pancham / D';
  const key = await hostWith(p, 2);
  await click(p, '#btn-live-edit-toggle');
  await edit('#live-bhajans-list', 'e1');
  const live = Object.values(await dbGet(p, key));
  const s = (await history(p))[0], id = s.bhajans[1].id;
  await goTo(p, `#session-detail/${s.id}`);
  await click(p, '#btn-detail-edit-toggle');
  await wait(p, 300);
  await acceptNoSync(p);
  await edit('#session-detail-content', id);
  const saved = (await history(p)).find(x => x.id === s.id);
  return {
    ok: good(live[1]) && live[0].notes !== 'twice' && good(saved.bhajans[1]) && saved.singers.includes('Zoya')
      && JSON.stringify(saved.bhajans[0]) === JSON.stringify(s.bhajans[0]) && !p.errors.length,
    live, saved: saved.bhajans[1], singers: saved.singers, errors: p.errors,
  };
});

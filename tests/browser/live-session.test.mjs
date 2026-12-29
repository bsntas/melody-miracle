// Hosting and joining a live session, and what others do to it meanwhile
import { check, click, day, dbGet, dbSet, dialog, entry, goTo, host, hostWith, idsAt, open, ROOM as code, ROOMS, SERIES_ID, sessionText, stored, toast, TODAY, useBrowser, wait } from './app.mjs';

useBrowser();

const draft = page => stored(page, `bm-draft-session:${SERIES_ID}`);
const bg = async page => (await stored(page, `mm-bg-sessions:${SERIES_ID}`)) || [];

check("someone else's change waits while a note is being typed", async () => {
  const p = await open();
  await host(p);
  await dbSet(p, ROOMS + '/' + code + '/state/bhajans', [entry('1'), entry('2')]);
  await wait(p);
  await click(p, '#btn-live-edit-toggle');
  await wait(p);
  const cls = '.notes-editable';
  await p.evaluate(c => document.querySelector('#live-bhajans-list ' + c).click(), cls);
  await wait(p, 200);
  await p.keyboard.type('half typed');
  await dbSet(p, ROOMS + '/' + code + '/state/bhajans', [entry('1'), entry('2'), entry('3')]);
  await wait(p, 300);
  const still = await p.evaluate(() => document.activeElement.value),
    n1 = await p.$$eval('#live-bhajans-list .session-bhajan-entry[data-entry-id]', e => e.length);
  await p.keyboard.press('Enter');
  await wait(p);
  const n2 = await p.$$eval('#live-bhajans-list .session-bhajan-entry[data-entry-id]', e => e.length),
    s = await dbGet(p, ROOMS + '/' + code + '/state/bhajans');
  // Escape also catches up
  await p.evaluate(c => document.querySelector('#live-bhajans-list ' + c).click(), cls);
  await wait(p, 200);
  await dbSet(p, ROOMS + '/' + code + '/state/bhajans', [entry('1'), entry('2'), entry('3'), entry('4')]);
  await wait(p, 200);
  await p.keyboard.press('Escape');
  await wait(p, 300);
  const n3 = await p.$$eval('#live-bhajans-list .session-bhajan-entry[data-entry-id]', e => e.length);
  return {
    ok:
      still === 'half typed' &&
      n1 === 2 &&
      n2 === 3 &&
      s.length === 3 &&
      s.some(e => e.notes === 'half typed') &&
      n3 === 4,
    still,
    n1,
    n2,
    n3,
    errors: p.errors,
  };
});

check('another host takes over, and the session can be claimed back', async () => {
  const p = await open();
  await host(p);
  await dbSet(p, ROOMS + '/' + code + '/state/bhajans', [entry('1')]);
  await wait(p);
  const hostRec = await dbGet(p, ROOMS + '/' + code + '/host');
  await dbSet(p, ROOMS + '/' + code + '/host', { id: 'zz', uid: 'u2', name: 'Ravi' });
  await wait(p);
  const t = await toast(p),
    claim = await p.isVisible('#btn-claim-host'),
    start = await p.$('#btn-start-playing'),
    d = await draft(p),
    b = await bg(p);
  await click(p, '#btn-claim-host');
  await wait(p);
  const q = await dialog(p);
  await click(p, '#btn-mconfirm-ok');
  await wait(p);
  const back = !!(await p.$('#btn-start-playing')),
    h = await dbGet(p, ROOMS + '/' + code + '/host'),
    d2 = await draft(p);
  // cancel path + discard by the new host keeps a copy
  await dbSet(p, ROOMS + '/' + code + '/host', { id: 'zz', uid: 'u2', name: 'Ravi' });
  await wait(p);
  await dbSet(p, ROOMS + '/' + code, null);
  await wait(p);
  const d3 = await draft(p),
    t3 = await toast(p);
  return {
    ok:
      hostRec.uid === 'u1' &&
      /Ravi is now hosting/.test(t) &&
      claim &&
      !start &&
      !d &&
      b[0]?.isHost === false &&
      /Ravi/.test(q) &&
      back &&
      h.uid === 'u1' &&
      !!d2 &&
      (await bg(p)).length === 0 &&
      d3?.bhajans?.length === 1 &&
      /Your copy/.test(t3),
    t,
    q,
    t3,
    b,
    errors: p.errors,
  };
});

check('discarding a backgrounded session someone else now hosts only leaves it', async () => {
  const p = await open();
  await host(p);
  await dbSet(p, ROOMS + '/' + code + '/state/bhajans', [entry('1')]);
  await wait(p);
  await click(p, '#btn-live-back');
  await wait(p);
  await dbSet(p, ROOMS + '/' + code + '/host', { id: 'zz', uid: 'u2', name: 'Ravi' });
  await goTo(p, '#session');
  await click(p, '[data-own-discard]');
  await wait(p);
  await click(p, '#btn-mconfirm-ok');
  await wait(p);
  return {
    ok: !!(await dbGet(p, ROOMS + '/' + code)) && /Ravi is hosting/.test(await toast(p)) && !(await bg(p)).length,
    t: await toast(p),
    errors: p.errors,
  };
});

check("a session whose room is gone isn't opened again without asking", async () => {
  const p = await open();
  await host(p);
  await dbSet(p, ROOMS + '/' + code + '/state/bhajans', [entry('1')]);
  await wait(p);
  await click(p, '#btn-live-back');
  await wait(p);
  await dbSet(p, ROOMS + '/' + code, null);
  await goTo(p, '#session');
  await click(p, '[data-own-resume]');
  await wait(p);
  const q = await dialog(p);
  await click(p, '#btn-mconfirm-cancel');
  await wait(p);
  const none = await dbGet(p, ROOMS + '/' + code),
    kept = (await bg(p)).length;
  await click(p, '[data-own-resume]');
  await wait(p);
  await click(p, '#btn-mconfirm-ok');
  await wait(p, 600);
  const made = await dbGet(p, ROOMS + '/' + code);
  // ended elsewhere and in the history
  await click(p, '#btn-live-back');
  await wait(p);
  await dbSet(p, ROOMS + '/' + code, null);
  await p.evaluate(
    ([k, s]) => {
      const a = JSON.parse(localStorage[k]);
      a.push(s);
      localStorage[k] = JSON.stringify(a);
    },
    [
      'bm-sessions-v2:' + SERIES_ID,
      { id: code, date: TODAY, label: 'Done', series: 'x', status: 'completed', bhajans: [entry('1')] },
    ],
  );
  await p.reload();
  await wait(p, 1500);
  await dbSet(p, ROOMS + '/' + code, null);
  await goTo(p, '#session');
  await click(p, '[data-own-resume]');
  await wait(p);
  const h = await p.evaluate(() => location.hash);
  return {
    ok:
      /is closed/.test(q) &&
      none === null &&
      kept === 1 &&
      made?.state?.bhajans?.length === 1 &&
      h === '#session-detail/' + code &&
      !(await bg(p)).length &&
      !(await dbGet(p, ROOMS + '/' + code)),
    q,
    h,
    errors: p.errors,
  };
});

check("resuming works when the room can't be checked", async () => {
  const p = await open();
  await host(p);
  await click(p, '#btn-live-back');
  await wait(p);
  await p.evaluate(() => (window.__getFail = '/rooms/'));
  await goTo(p, '#session');
  await click(p, '[data-own-resume]');
  await wait(p);
  return {
    ok: /setup|Add/i.test(await sessionText(p)) && !(await dialog(p)),
    t: await sessionText(p),
    errors: p.errors,
  };
});

check('Start keeps the date if today already has a session in the history', async () => {
  const p = await open();
  const f = day(3),
    fc = SERIES_ID + '-' + f;
  await p.evaluate(
    ([k, s]) => {
      const a = JSON.parse(localStorage[k]);
      a.push(s);
      localStorage[k] = JSON.stringify(a);
    },
    [
      'bm-sessions-v2:' + SERIES_ID,
      { id: 's_old', date: TODAY, label: 'Morning', series: 'x', status: 'completed', bhajans: [] },
    ],
  );
  await p.reload();
  await wait(p, 1500);
  await host(p, f);
  await dbSet(p, ROOMS + '/' + fc + '/state/bhajans', [entry('1')]);
  await wait(p);
  await click(p, '#btn-start-playing');
  await wait(p);
  const q = await dialog(p);
  await click(p, '#btn-mconfirm-cancel');
  await wait(p);
  const ph = (await dbGet(p, ROOMS + '/' + fc + '/state')).phase;
  await click(p, '#btn-start-playing');
  await wait(p);
  await click(p, '#btn-mconfirm-ok');
  await wait(p);
  const s = await dbGet(p, ROOMS + '/' + fc + '/state');
  return { ok: /Morning/.test(q) && ph === 'setup' && s.phase === 'playing' && s.date === f, q, errors: p.errors };
});

check('Start moves the date to today, unless a session is open for today', async () => {
  const p = await open();
  const f = day(3),
    fc = SERIES_ID + '-' + f;
  await host(p, f);
  await dbSet(p, ROOMS + '/' + fc + '/state/bhajans', [entry('1')]);
  await wait(p);
  await click(p, '#btn-start-playing');
  await wait(p);
  const a = await dbGet(p, ROOMS + '/' + fc + '/state');
  const q = await open();
  await host(q, f);
  await dbSet(q, ROOMS + '/' + fc + '/state/bhajans', [entry('1')]);
  await dbSet(q, ROOMS + '/' + code + '/state', { phase: 'setup', label: 'Evening' });
  await wait(q);
  await click(q, '#btn-start-playing');
  await wait(q);
  return {
    ok: a.phase === 'playing' && a.date === TODAY && /Evening/.test(await dialog(q)),
    q: await dialog(q),
    errors: [...p.errors, ...q.errors],
  };
});

check('ended by another host: the screen closes and nothing is left behind', async () => {
  const p = await open();
  await host(p);
  const c = await p.evaluate(r => Object.keys(window.__fb.get(r))[0], ROOMS);
  await p.evaluate(a => window.__fb.set(a + '/state/phase', 'ended'), ROOMS + '/' + c);
  await wait(p);
  const t = await sessionText(p),
    d = await p.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('bm-draft')));
  return { ok: /Start a session/.test(t) && !d, m: await toast(p), errors: p.errors };
});

check('discarded by another host: this device keeps a draft', async () => {
  const p = await open();
  await host(p);
  await p.evaluate(a => window.__fb.set(a, null), ROOMS);
  await wait(p);
  const t = await sessionText(p);
  return { ok: /Draft/i.test(t), t, m: await toast(p), errors: p.errors };
});

check('ending a session saves it and removes its room', async () => {
  const p = await open();
  await host(p);
  await click(p, '#btn-end-session');
  await wait(p);
  await click(p, '#btn-mnopat-ok');
  await wait(p);
  await click(p, '#btn-mconfirm-ok');
  await wait(p);
  const t = await sessionText(p);
  await click(p, '#btn-end-view');
  await wait(p);
  const h = await p.evaluate(() => location.hash);
  await wait(p, 3000);
  return {
    t,
    ok:
      /Completed/.test(t) &&
      h.includes(SERIES_ID) &&
      !Object.keys(await p.evaluate(r => window.__fb.get(r) || {}, ROOMS)).length,
    h,
    m: await toast(p),
    errors: p.errors,
  };
});

check('discarding a session leaves nothing', async () => {
  const p = await open();
  await host(p);
  await click(p, '#btn-discard-session');
  await wait(p);
  await click(p, '#btn-mconfirm-ok');
  await wait(p);
  const m = await toast(p);
  await goTo(p, '#session');
  return { ok: m === 'Session discarded' && !/Draft/i.test(await sessionText(p)), m, errors: p.errors };
});

check('a removed bhajan can be put back, by tap, keyboard and swipe', async () => {
  const p = await open();
  const r = {};
  const k = await hostWith(p);
  await click(p, '#btn-live-edit-toggle');
  await wait(p, 300);
  await p.click('.session-bhajan-entry[data-entry-id="e2"] .entry-action-btn');
  await wait(p, 300);
  r.rm = await idsAt(p, k);
  r.t = await toast(p);
  // someone else adds and reorders meanwhile
  await p.evaluate(k => {
    const a = Object.values(window.__fb.get(k)),
      x = a.find(b => b.id === 'e1'),
      rest = a.filter(b => b !== x);
    window.__fb.set(k, [...rest, x, { id: 'new', bhajan_id: 'n', bhajan_title: 'New' }]);
  }, k);
  await wait(p, 300);
  r.mid = await idsAt(p, k);
  await p.click('.toast-action');
  await wait(p, 400);
  r.undone = await idsAt(p, k);
  r.shown = await p.$$eval('#live-bhajans-list [data-entry-id].session-bhajan-entry', e =>
    e.map(x => x.dataset.entryId).join(),
  );
  // first entry, by keyboard
  await p.focus('.session-bhajan-entry[data-entry-id="e0"] .entry-action-btn');
  await p.keyboard.press('Enter');
  await wait(p, 300);
  r.rm0 = await idsAt(p, k);
  await click(p, '.toast-action');
  await wait(p, 300);
  r.un0 = await idsAt(p, k);
  // swipe
  const b = await (await p.$('.session-bhajan-entry[data-entry-id="e3"] .entry-num')).boundingBox();
  await p.mouse.move(b.x + 200, b.y + 5);
  await p.mouse.down();
  await p.mouse.move(b.x + 100, b.y + 6, { steps: 4 });
  await p.mouse.move(b.x + 40, b.y + 6, { steps: 4 });
  await p.mouse.up();
  await wait(p, 900);
  r.sw = await idsAt(p, k);
  r.swT = await toast(p);
  await click(p, '#btn-live-edit-toggle');
  await click(p, '#btn-start-playing');
  await wait(p);
  await click(p, '.toast-action').catch(() => {});
  await wait(p, 300);
  r.late = await toast(p);
  return {
    ok:
      r.rm === 'e0,e1,e3' &&
      /Removed "Song 2"/.test(r.t) &&
      r.mid === 'e0,e3,e1,new' &&
      r.undone === 'e0,e3,e1,e2,new' &&
      r.shown === r.undone &&
      r.rm0 === 'e3,e1,e2,new' &&
      r.un0 === 'e0,e3,e1,e2,new' &&
      r.sw === 'e0,e1,e2,new' &&
      /Undo/.test(r.swT) &&
      /moved on/.test(r.late) &&
      !p.errors.length,
    ...r,
    errors: p.errors,
  };
});

check('joining: a missing session is said soon, a late one still opens', async () => {
  const p = await open();
  const r = {};
  await goTo(p, '#session');
  await click(p, '#btn-session-join');
  await wait(p);
  await p.fill('#mjoin-date', '2027-01-20');
  const t0 = Date.now();
  await click(p, '#btn-mjoin-join');
  await p.waitForFunction(() => /No session is open/.test(document.querySelector('#toast').textContent), null, {
    timeout: 9000,
  });
  r.ms = Date.now() - t0;
  r.t = await toast(p);
  r.home = await p.isVisible('#btn-session-start');
  // opened by the host within the grace period
  const c = SERIES_ID + '-2027-01-21';
  await click(p, '#btn-session-join');
  await wait(p, 300);
  await p.fill('#mjoin-date', '2027-01-21');
  await click(p, '#btn-mjoin-join');
  await wait(p, 700);
  await p.evaluate(
    ([a, c]) =>
      window.__fb.set(a, { id: c, roomCode: c, label: 'Late', date: c.slice(-10), phase: 'setup', bhajans: [] }),
    [ROOMS + '/' + c + '/state', c],
  );
  await wait(p, 2500);
  r.late = /Late/.test(await p.innerText('#session-content'));
  return { ok: r.ms < 4000 && r.home && r.late && !p.errors.length, ...r, errors: p.errors };
});

check('nothing from Firebase is ever run as HTML', async () => {
  const p = await open();
  const c = SERIES_ID + '-' + (TODAY);
  const x = '"><img src=x onerror="window.__pwn=1">';
  await p.evaluate(
    ([a, c, x]) =>
      window.__fb.set(a, {
        phase: 'playing',
        label: x,
        date: c.slice(-10),
        id: c + x,
        roomCode: c,
        currentBhajan: 'cur',
        bhajans: [
          { id: 'cur', bhajan_id: x, bhajan_title: x, bhajan_deity: x, singers: [x], notes: x, pitch: x },
          { id: x, bhajan_id: x, bhajan_title: x, singers: [x], notes: x, pitch: x + ' / ' + x },
        ],
      }),
    [ROOMS + '/' + c + '/state', c, x],
  );
  await goTo(p, '#session');
  await wait(p);
  await click(p, '.open-session-card');
  await wait(p);
  const n = await p.$$eval('#live-bhajans-list .session-bhajan-entry', e => e.length);
  await p.evaluate(a => window.__fb.set(a + '/phase', 'setup'), ROOMS + '/' + c + '/state');
  await wait(p, 300);
  await click(p, '#btn-live-edit-toggle');
  await wait(p);
  await click(p, '#btn-claim-host');
  await wait(p, 300);
  await click(p, '#btn-mconfirm-ok');
  await wait(p, 300);
  await click(p, '#btn-end-session');
  await wait(p);
  if (await p.isVisible('#btn-mnopat-ok')) await click(p, '#btn-mnopat-ok');
  await wait(p, 300);
  await click(p, '#btn-mconfirm-ok');
  await wait(p);
  const ended = await sessionText(p);
  await goTo(p, '#history');
  await goTo(p, '#dashboard');
  await goTo(p, '#singers');
  return {
    ok: n === 2 && !(await p.evaluate(() => window.__pwn)) && !(await p.$('img[src="x"]')) && /Completed/.test(ended),
    n,
    ended: ended.slice(0, 60),
    errors: p.errors,
  };
});

check('bhajans are reordered with the arrow keys, and by dragging', async () => {
  const p = await open();
  const r = {};
  const k = await hostWith(p);
  await click(p, '#btn-live-edit-toggle');
  await wait(p, 300);
  const handle = id => `.session-bhajan-entry[data-entry-id="${id}"] .drag-handle`;
  const focused = () => p.evaluate(() => document.activeElement.closest('.session-bhajan-entry')?.dataset.entryId);
  const press = async key => { await p.keyboard.press(key); await wait(p, 300); return idsAt(p, k); };
  await p.focus(handle('e1'));
  r.down = await press('ArrowDown');
  r.focus = await focused();
  r.said = await p.textContent('#sr-status');
  r.last = await press('ArrowDown');
  r.end = await press('ArrowDown');
  await press('ArrowUp');
  await press('ArrowUp');
  r.first = await press('ArrowUp');
  r.focus2 = await focused();
  // a Ganesha bhajan stays first
  await p.evaluate(k => window.__fb.set(k, Object.values(window.__fb.get(k)).map((b, i) => i ? b : { ...b, bhajan_deity: 'Ganesha' })), k);
  await wait(p, 300);
  r.kept = await focused(); // someone else's change redraws the list
  await p.focus(handle('e0'));
  r.blocked = await press('ArrowUp');
  r.why = await toast(p);
  // dragging: e0 below the last one
  const from = await (await p.$(handle('e0'))).boundingBox();
  const to = await (await p.$('.session-bhajan-entry[data-entry-id="e3"]')).boundingBox();
  await p.mouse.move(from.x + 5, from.y + 5);
  await p.mouse.down();
  await p.mouse.move(from.x + 5, to.y + to.height - 2, { steps: 6 });
  await p.mouse.up();
  await wait(p, 300);
  r.dragged = await idsAt(p, k);
  return {
    ok: r.down === 'e0,e2,e1,e3' && r.focus === 'e1' && /position 4/.test(r.said) && r.last === 'e0,e2,e3,e1' && r.end === r.last
      && r.first === 'e1,e0,e2,e3' && r.focus2 === 'e1' && r.kept === 'e1' && r.blocked === r.first && /Ganesh/.test(r.why)
      && r.dragged === 'e1,e2,e3,e0',
    ...r, errors: p.errors,
  };
});

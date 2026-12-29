// js/live.js against a real database: several people in one session, at the same time
import { get, goOffline, goOnline, ref, set } from 'firebase/database';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { CACHE, ROOT, startDatabase, wait } from './database.mjs';

// live.js as it is, but with the SDK from npm, and with the database of the person
// named in its address (?c=)
const DIR = path.join(CACHE, 'live');
mkdirSync(DIR, { recursive: true });
copyFileSync(path.join(ROOT, 'js/session-sync.js'), path.join(DIR, 'session-sync.mjs'));
writeFileSync(
  path.join(DIR, 'live.mjs'),
  readFileSync(path.join(ROOT, 'js/live.js'), 'utf8')
    .replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-database\.js/, 'firebase/database')
    .replace(/import \{ getDb \}.*\n/, "const getDb = () => globalThis.__db[new URL(import.meta.url).searchParams.get('c')];\n")
    .replace(/session-sync\.js\?v=[\w.]+/, 'session-sync.mjs'),
);
const live = query => import(`${pathToFileURL(path.join(DIR, 'live.mjs'))}?${query}`);

test('a live session with several people', async t => {
  const { env, stop } = await startDatabase();
  t.after(stop);
  const ok = (name, good, seen) => t.test(name, () => assert.ok(good, JSON.stringify(seen)));
  globalThis.__db = {};
  const M = {};
  for (const u of ['a', 'b', 'c']) {
    globalThis.__db[u] = env.authenticatedContext(u, { email: u + '@x.com' }).database();
    globalThis.__db[u] = globalThis.__db[u]._delegate || globalThis.__db[u];
    M[u] = await live(`c=${u}`);
  }
  await env.withSecurityRulesDisabled(c =>
    set(ref(c.database(), 'melody-miracle/series/abc'), {
      meta: { name: 'ABC', createdBy: 'a' },
      members: { a: { name: 'a' }, b: { name: 'b' }, c: { name: 'c' } },
      admins: { a: true },
    }),
  );
  const mk = u => {
    const d = { ev: [], lost: null, ended: undefined, err: [] };
    d.l = new M[u].LiveSession({
      me: { uid: u, email: u + '@x.com', name: u.toUpperCase() },
      onStateChange: s => {
        d.s = s;
        d.ev.push(s);
      },
      onEnded: (s, h) => (d.ended = [s, h]),
      onHostLost: h => (d.lost = h),
      onPeerChange: n => (d.n = n),
      onError: e => d.err.push(e),
    });
    return d;
  };
  const E = (id, x = {}) => ({ id, bhajan_id: 'b' + id, bhajan_title: 'T' + id, singers: ['S'], pitch: null, notes: null, ...x });
  const ids = d => (d.s?.bhajans || []).map(e => e.id).join();
  const add = (d, e) => d.l.updateState({ ...d.s, bhajans: [...(d.s.bhajans || []), e] });
  const upd = (d, id, x) => d.l.updateState({ ...d.s, bhajans: d.s.bhajans.map(e => (e.id === id ? { ...e, ...x } : e)) });
  const code = 'abc-2026-12-30',
    room = 'melody-miracle/series/abc/rooms/' + code;
  const st = async () => (await get(ref(globalThis.__db.a, room))).val();
  const a = mk('a'),
    b = mk('b');
  a.l.host({ id: code, roomCode: code, label: 'L', date: '2026-12-30', bhajans: [] }, code);
  await wait(400);
  await b.l.join(code);
  await wait(200);
  await ok('joined, host sees one observer', a.n === 1 && b.l.hostInfo?.uid === 'a', { n: a.n, h: b.l.hostInfo });
  // simultaneous adds
  add(a, E('1'));
  add(b, E('2'));
  await wait(500);
  await ok('two adds at once are both kept', ids(a).split(',').sort().join() === '1,2' && ids(a) === ids(b), [ids(a), ids(b)]);
  upd(a, '1', { pitch: 'P' });
  upd(b, '1', { notes: 'N' });
  add(a, E('3'));
  add(b, E('4'));
  await wait(600);
  let r = (await st()).state;
  const e1 = r.bhajans.find(e => e.id === '1');
  await ok('fields of one entry merged, plus adds', e1.pitch === 'P' && e1.notes === 'N' && r.bhajans.length === 4, r.bhajans);
  // remove vs add
  a.l.updateState({ ...a.s, bhajans: a.s.bhajans.filter(e => e.id !== '3') });
  add(b, E('5'));
  await wait(500);
  await ok('remove and add at once', !ids(b).includes('3') && ids(b).includes('5') && ids(a) === ids(b), [ids(a), ids(b)]);
  // undo: remove and put back before the first write is confirmed
  {
    const e4 = a.s.bhajans.find(e => e.id === '4'),
      was = ids(a);
    a.l.updateState({ ...a.s, bhajans: a.s.bhajans.filter(e => e.id !== '4') });
    const i = was.split(',').indexOf('4');
    const l = a.l._localState.bhajans.slice();
    l.splice(i, 0, e4);
    a.l.updateState({ ...a.l._localState, bhajans: l });
    await wait(500);
    await ok('quick undo of a removal', ids(a) === was && ids(b) === was, [was, ids(a), ids(b)]);
  }
  // join none
  {
    const z = mk('c');
    const t0 = Date.now();
    let m = '';
    try {
      await z.l.join('abc-2027-01-09');
    } catch (e) {
      m = e.message;
    }
    await ok('join: no session is said within 4 s', /No session is open/.test(m) && Date.now() - t0 < 4000, [m, Date.now() - t0]);
  }
  // burst
  for (let i = 0; i < 8; i++) {
    add(a, E('a' + i));
    add(b, E('b' + i));
  }
  await wait(1200);
  await ok('burst of 16 all kept', a.s.bhajans.length === 20 && ids(a) === ids(b), [
    a.s.bhajans.length,
    b.s.bhajans.length,
    a.err,
    b.err,
  ]);
  // offline edit
  goOffline(globalThis.__db.b);
  await wait(200);
  add(b, E('off'));
  add(a, E('on'));
  upd(a, '1', { pitch: 'Q' });
  await wait(300);
  goOnline(globalThis.__db.b);
  await wait(1800);
  await ok(
    'offline edit merged on reconnect',
    ids(a).includes('off') && ids(b).includes('on') && b.s.bhajans.find(e => e.id === '1').pitch === 'Q',
    [ids(a), ids(b), b.err],
  );
  // start with aarti vs add
  a.l.updateState({ ...a.s, phase: 'playing', currentBhajan: '1', bhajans: [...a.s.bhajans, E('aar', { autoAarti: true })] });
  add(b, E('late'));
  await wait(500);
  await ok('aarati stays last', a.s.phase === 'playing' && a.s.bhajans.at(-1).id === 'aar' && ids(a).includes('late'), ids(a));
  // handover
  b.l.claimHost();
  await wait(400);
  await ok('claim: old host steps down', !a.l.isHost && a.lost?.uid === 'b' && b.l.isHost && b.n === 1 && a.l.hosted, {
    a: a.l.isHost,
    l: a.lost,
    n: b.n,
  });
  a.l.detach();
  await wait(200);
  const a2 = mk('a');
  a2.l.host({ id: code, roomCode: code, bhajans: [] }, code);
  a2.l.updateState({ id: code, roomCode: code, phase: 'setup', bhajans: [E('early')] });
  await wait(500);
  await ok(
    'old host resuming becomes participant; early edit merged',
    !a2.l.isHost && a2.lost?.uid === 'b' && ids(b).includes('early') && ids(b).includes('late'),
    [a2.l.isHost, ids(b)],
  );
  await ok('discard by old host leaves room', (await M.a.LiveSession.cleanupOrphan(code, 'a'))?.uid === 'b' && !!(await st()));
  b.l.end();
  await wait(500);
  await ok('end reaches the other, marked hosted', a2.ended?.[0]?.phase === 'ended' && a2.ended[1] === true, a2.ended);
  await ok('nothing about the host in the state', !('host' in (a2.ended?.[0] || {})));
  await wait(3100);
  await ok('room removed', (await st()) === null);
  // discard + late write must not recreate
  const h = mk('a'),
    p = mk('b');
  h.l.host({ id: code, roomCode: code, bhajans: [] }, code);
  await wait(300);
  await p.l.join(code);
  await wait(200);
  goOffline(globalThis.__db.b);
  add(p, E('ghost'));
  h.l.leave();
  await wait(300);
  goOnline(globalThis.__db.b);
  await wait(1500);
  await ok('late edit does not revive a discarded room', (await st()) === null && p.ended?.[0] === null && p.ended[1] === false, [
    await st(),
    p.ended,
  ]);
  // same person, second device
  const d1 = mk('a');
  d1.l.host({ id: code, roomCode: code, bhajans: [E('1')] }, code);
  await wait(300);
  const M2 = await live('c=a&z=2');
  const d2 = {};
  const l2 = new M2.LiveSession({
    me: { uid: 'a', name: 'A' },
    onStateChange: s => (d2.s = s),
    onEnded() {},
    onPeerChange() {},
    onError: e => (d2.e = e),
  });
  l2.host({ id: code, roomCode: code, bhajans: [] }, code);
  await wait(400);
  await ok('same person on a second device takes over', l2.isHost && !d1.l.isHost && d2.s.bhajans.length === 1);
  // edit then end at once
  l2.updateState({ ...d2.s, bhajans: [...d2.s.bhajans, E('z')] });
  l2.end();
  await wait(400);
  await ok('edit right before End is in the ended state', d1.ended?.[0]?.bhajans?.length === 2 && !d2.e, [d1.ended, d2.e]);
  await ok(
    'no error messages',
    ![a, b, a2, h, p, d1].some(x => x.err.length),
    [a, b, a2, h, p, d1].map(x => x.err),
  );
});

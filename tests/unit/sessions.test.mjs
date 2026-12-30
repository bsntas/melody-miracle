import './browser-globals.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { GitHubStore } from '../../js/github-store.js';
import { SessionBase, localDate } from '../../js/session-base.js';
import { SessionStore } from '../../js/store.js';

// The copy of session-sync.js that the stores use: a second one has no scope set
const V = /\?v=[\w.]+/.exec(readFileSync(new URL('../../js/store.js', import.meta.url), 'utf8'))[0];
const { hasPending, mergeSession, mergeWithRemote, setSeriesScope, withIds } = await import(`../../js/session-sync.js${V}`);

const SESSIONS = JSON.parse(readFileSync(new URL('../fixtures/sessions.json', import.meta.url), 'utf8'));
const entry = (id, more = {}) => ({ id, bhajan_id: `b${id}`, bhajan_title: `T${id}`, singers: ['Isha'], ...more });
const session = (date, bhajans = [], more = {}) =>
  ({ id: `x-${date}`, date, status: 'completed', bhajans, singers: [...new Set(bhajans.flatMap(e => e.singers))], ...more });

function base(sessions) {
  const store = new SessionBase();
  store._sessions = sessions;
  return store;
}

beforeEach(() => {
  localStorage.clear();
  setSeriesScope('x');
});

test('merging a session: fields, entries added on each side, and a removal', () => {
  const was = session('2026-01-03', [entry('1'), entry('2')], { label: 'L' });
  const remote = { ...was, label: 'Renamed', bhajans: [entry('1', { pitch: 'C' }), entry('2'), entry('3')] };
  const local = { ...was, bhajans: [entry('1', { notes: 'N' }), entry('4')] };
  const merged = mergeSession(was, remote, local);
  assert.equal(merged.label, 'Renamed');
  assert.deepEqual(merged.bhajans.map(e => e.id).sort(), ['1', '3', '4']);
  const one = merged.bhajans.find(e => e.id === '1');
  assert.deepEqual([one.pitch, one.notes], ['C', 'N']);
});

test('a store keeps unsent edits when the history from GitHub is newer', () => {
  const store = new SessionStore({ id: 'x', name: 'X' });
  store.save(session('2026-01-03', [entry('1')]), { migration: true });
  assert.equal(hasPending(), false, 'a migration is not an edit');
  store.save({ ...store.get('x-2026-01-03'), label: 'Mine' });
  assert.equal(hasPending(), true);
  const merged = mergeWithRemote([session('2026-01-03', [entry('1'), entry('2')]), session('2026-01-10')], store.all());
  assert.equal(merged.length, 2);
  const s = merged.find(x => x.date === '2026-01-03');
  assert.deepEqual([s.label, s.bhajans.length], ['Mine', 2]);
});

test('each series has its own sessions and draft on the device', () => {
  const x = new SessionStore({ id: 'x', name: 'X' });
  x.save(session('2026-01-03'));
  x.saveDraft({ id: 'draft' });
  setSeriesScope('y');
  const y = new SessionStore({ id: 'y', name: 'Y' });
  assert.deepEqual([y.all().length, y.getDraft()], [0, null]);
  assert.equal(new SessionStore(null).all().length, 0);
});

test('a session saved without an id gets one', () => {
  const [s] = withIds([{ date: '2026-05-23', bhajans: [] }], 'x');
  assert.equal(s.id, 'x-2026-05-23');
});

test('both stores share the statistics, and change none of them', () => {
  const shared = Object.getPrototypeOf(SessionStore.prototype);
  assert.equal(Object.getPrototypeOf(GitHubStore.prototype), shared);
  for (const name of Object.getOwnPropertyNames(shared)) {
    if (name === 'constructor') continue;
    for (const Store of [SessionStore, GitHubStore]) assert.ok(!Object.hasOwn(Store.prototype, name), name);
  }
});

test('statistics', () => {
  const today = localDate(new Date());
  const store = base([
    session('2020-01-04', [entry('1', { bhajan_deity: 'Sai, Rama', pitch: '1 Pancham / C' })]),
    session('2020-02-01', [entry('1', { bhajan_deity: 'Rama', pitch: '2 Pancham / D' }), entry('2', { singers: ['Ravi'] })]),
    session(today, []),
  ]);
  assert.deepEqual(store.stats(), { total: 3, totalBhajans: 3, singers: 2, thisMonth: 1 });
  assert.deepEqual(store.deityDistribution(), [{ name: 'Rama', count: 2 }, { name: 'Sai', count: 1 }]);
  assert.deepEqual(store.deityDistribution('2020-01-10'), [{ name: 'Rama', count: 1 }]);
  assert.equal(store.singerBhajanPitch('Isha', 'b1'), '2 Pancham / D', 'the latest');
  assert.equal(store.singerBhajanPitch('Ravi', 'b1'), null);
  assert.equal(store.all()[0].date, today, 'newest first');
});

test('statistics read every shape of session in the history', () => {
  const store = base(SESSIONS);
  assert.equal(store.stats().total, SESSIONS.length);
  for (const name of store.allSingerNames()) assert.ok(store.singerHistory(name), name);
  assert.ok(store.allSingersWithStats().length && store.topBhajansFrom().length && store.topSingersFrom().length);
});

test('activity since the first session: 12 months at least, then months, then years', () => {
  const store = new SessionBase();
  const now = new Date();
  const ago = months => localDate(new Date(now.getFullYear(), now.getMonth() - months, 5));
  const of = (...dates) => {
    store._sessions = dates.map((date, i) => ({ id: `s${i}`, date, bhajans: [{}, {}] }));
    return store.activityAll();
  };
  const total = list => list.reduce((n, x) => n + x.count, 0);
  assert.equal(of().length, 12);
  assert.equal(of(ago(3)).length, 12);
  const months = of(ago(17), ago(0));
  assert.equal(months.length, 18);
  assert.equal(total(months), 4);
  assert.ok(months.some(m => m.mark === `${now.getFullYear()}`));
  const years = of(ago(60), ago(1), ago(0));
  assert.equal(years.length, 6);
  assert.equal(total(years), 6);
  assert.equal(years.at(-1).label, `${now.getFullYear()}`);
});

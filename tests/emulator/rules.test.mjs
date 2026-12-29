// Who may read and write what: firebase-access-rules.json
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { get, ref, remove, set, update } from 'firebase/database';
import { test } from 'node:test';
import { startDatabase } from './database.mjs';

test('live rooms and series', async t => {
  const { env, stop } = await startDatabase();
  t.after(stop);
  await env.withSecurityRulesDisabled(c =>
    set(ref(c.database(), 'melody-miracle'), {
      series: {
        abc: { meta: { name: 'ABC', createdBy: 'm' }, members: { m: { name: 'M' }, m2: { name: '2' } }, admins: { m: true } },
        abcd: { meta: { name: 'D', createdBy: 'z' }, members: { z: { name: 'z' } }, admins: { z: true } },
      },
      sessions: { 'abc-2026-12-29': { state: { phase: 'setup' } } },
    }),
  );
  const db = u => env.authenticatedContext(u, { email: u + '@x.com' }).database();
  const m = db('m'),
    m2 = db('m2'),
    o = db('z'),
    g = env.unauthenticatedContext().database();
  const R = 'melody-miracle/series/abc/rooms/abc-2026-12-30',
    S = { phase: 'setup', bhajans: [] };
  await t.test('member reads a room that does not exist', () => assertSucceeds(get(ref(m, R + '/state'))));
  await t.test('member hosts', () => assertSucceeds(set(ref(m, R), { state: S })));
  await t.test('other member joins', () => assertSucceeds(set(ref(m2, R + '/observers/m2'), { joined: 1 })));
  await t.test('other member edits', () => assertSucceeds(set(ref(m2, R + '/state'), S)));
  await t.test('outsider cannot read', () => assertFails(get(ref(o, R + '/state'))));
  await t.test('outsider cannot write', () => assertFails(set(ref(o, R + '/state'), S)));
  await t.test('outsider cannot delete', () => assertFails(remove(ref(o, R))));
  await t.test('guest cannot read', () => assertFails(get(ref(g, R + '/state'))));
  await t.test('room code must match series', () =>
    assertFails(set(ref(m, 'melody-miracle/series/abc/rooms/abcd-2026-12-30/state'), S)),
  );
  await t.test('state needs a phase', () => assertFails(set(ref(m, R + '/state'), { x: 1 })));
  await t.test('the path rooms had before memberships is closed', () =>
    assertFails(get(ref(m, 'melody-miracle/sessions/abc-2026-12-29/state'))),
  );
  await t.test('member removes room', () => assertSucceeds(remove(ref(m2, R))));
  await t.test('create series still works', () =>
    assertSucceeds(
      update(ref(o, 'melody-miracle'), {
        'series/new': { meta: { name: 'New', createdBy: 'z' }, members: { z: { name: 'z' } }, admins: { z: true } },
        'memberships/z/new': true,
      }),
    ),
  );
  await set(ref(m, R), { state: S });
  await t.test('admin deletes series, rooms go too', () =>
    assertSucceeds(update(ref(m, 'melody-miracle/series'), { abc: null })),
  );
  await t.test('no writing to a deleted series room', () => assertFails(set(ref(m, R + '/state'), S)));
});

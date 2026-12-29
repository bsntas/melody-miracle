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

test('receipts waiting for the cashier', async t => {
  const { env, stop } = await startDatabase();
  t.after(stop);
  const FUNDS = 'melody-miracle/series/abc/funds';
  await env.withSecurityRulesDisabled(c =>
    set(ref(c.database(), 'melody-miracle/series/abc'), {
      meta: { name: 'ABC', createdBy: 'm' },
      members: { m: { name: 'M' }, m2: { name: '2' } },
      admins: { m: true },
      funds: { settings: { cashier: 'm@x.com', rate: 100 }, households: { h1: { name: 'H1', since: '2026-01-03' } } },
    }),
  );
  const db = u => env.authenticatedContext(u, { email: `${u}@x.com` }).database();
  const cashier = db('m'), member = db('m2');
  // What FundsLive.submitPayment() sends
  const receipt = {
    id: 'p1', household: 'h1', member: 'Two', memberEmail: 'm2@x.com', amount: 200, date: '2026-12-26', transactionId: 'UTR 1',
    note: null, weeks: ['2026-12-19', '2026-12-26'], submittedAt: new Date().toISOString(), submittedBy: 'm2@x.com',
  };
  const send = (more, who = member, id = 'p1') => set(ref(who, `${FUNDS}/pending/${id}`), { ...receipt, id, ...more });

  const refused = {
    'in the name of someone else': { submittedBy: 'm@x.com' },
    "with someone else's email": { memberEmail: 'm@x.com' },
    "with another receipt's id": { id: 'p2' },
    'for a house that is not there': { household: 'h9' },
    'without an amount': { amount: null },
    'with a negative amount': { amount: -5 },
    'with text as the amount': { amount: '100' },
    'with an enormous amount': { amount: 1e9 },
    'without a transaction id': { transactionId: '' },
    'with a very long note': { note: 'x'.repeat(501) },
    'with a date that is no date': { date: 'soon' },
    'with weeks that are no weeks': { weeks: 'all' },
    'with a week that is no date': { weeks: ['x'] },
    'with a time that is no time': { submittedAt: 'now' },
    'with anything else in it': { approvedBy: 'm@x.com' },
  };
  for (const [name, more] of Object.entries(refused)) await t.test(`refused ${name}`, () => assertFails(send(more)));
  await t.test('refused from an outsider', () => assertFails(send({ memberEmail: 'z@x.com', submittedBy: 'z@x.com' }, db('z'))));
  await t.test('accepted as the app sends it', () => assertSucceeds(send({})));
  await t.test('accepted with a note and no weeks', () => assertSucceeds(send({ note: 'Thanks', weeks: [] }, member, 'p2')));
  await t.test('a sent receipt cannot be changed or taken back', async () => {
    await assertFails(send({ amount: 300 }));
    await assertFails(remove(ref(member, `${FUNDS}/pending/p1`)));
  });
  await t.test('the cashier approves one and rejects the other', async () => {
    await assertSucceeds(update(ref(cashier, FUNDS), { 'payments/r_p1': { household: 'h1', amount: 200 }, 'pending/p1': null }));
    await assertSucceeds(remove(ref(cashier, `${FUNDS}/pending/p2`)));
  });
});

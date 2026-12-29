// Funds: what is owed, paid and approved
import { check, click, dbGet, dbSet, goTo, open, seed, SERIES, SERIES_ID, toast, TODAY, useBrowser, wait } from './app.mjs';

useBrowser();

const F = `${SERIES}/funds/`;

// The key (Saturday) of the week n weeks from this one
const wk = n => {
  const d = new Date(`${TODAY}T00:00:00`);
  d.setDate(d.getDate() + (d.getDay() === 0 ? -1 : 6 - d.getDay()) + 7 * n);
  return d.toLocaleDateString('en-CA');
};

const funds = (payments, more = {}) => {
  const data = seed();
  data['melody-miracle'].series[SERIES_ID].funds = {
    settings: { cashier: 'tester@example.com', rate: 100, startWeek: wk(-5) },
    households: { h1: { name: 'H1', members: ['Isha'], emails: [], since: wk(-5) } },
    payments,
    ...more,
  };
  return data;
};

// The funds page, with sessions held in the given weeks
async function FP(data, weeks) {
  const page = await open({ data, viewport: { width: 1000, height: 900 } });
  const sessions = weeks.map(n => ({
    id: `w${n}`,
    date: wk(n),
    label: 'W',
    series: 'x',
    status: 'completed',
    bhajans: [],
  }));
  await page.context().route('**/data/series/**', route => route.fulfill({ json: sessions }));
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (/bm-sessions-v2|bm-synced/.test(k)) delete localStorage[k];
  });
  await page.reload();
  await wait(page, 1200);
  await goTo(page, '#funds');
  await wait(page);
  return page;
}

check('a new amount counts from its week on', async () => {
  const p = await FP(
    funds({
      p1: {
        household: 'h1',
        member: 'Isha',
        amount: 200,
        date: wk(-5),
        transactionId: 't',
        weeks: [wk(-5), wk(-4)].join(','),
        recordedAt: '1',
      },
    }),
    [-5, -4, -3, -2, -1],
  );
  const owes = () => p.innerText('.fg-status');
  const a = await owes();
  await click(p, '#btn-funds-settings');
  await wait(p);
  const hid = await p.isVisible('#mfsettings-rate-from-row');
  await p.fill('#mfsettings-rate', '150');
  const vis = await p.isVisible('#mfsettings-rate-from-row');
  await p.fill('#mfsettings-rate-from', wk(-2));
  await click(p, '#btn-mfsettings-save');
  await wait(p);
  const b = await owes(),
    s = await dbGet(p, F + 'settings');
  // payment of 400 covers w-3 (100), w-2, w-1 (150 each)
  await click(p, '.fg-cell[data-week="' + wk(-3) + '"]');
  await wait(p);
  await p.fill('#mfpay-amount', '400');
  const hint = await p.innerText('#mfpay-weeks-hint');
  await p.fill('#mfpay-member', 'Isha');
  await p.fill('#mfpay-txn', 'T2');
  await click(p, '#btn-mfpay-submit');
  await wait(p);
  const c = await owes();
  const pays = Object.values(await dbGet(p, F + 'payments'));
  return {
    ok:
      /300/.test(a) &&
      !hid &&
      vis &&
      /400/.test(b) &&
      JSON.stringify(s.rates) === JSON.stringify({ [wk(-5)]: 100, [wk(-2)]: 150 }) &&
      /Paid up/.test(c) &&
      !/unassigned/.test(c) &&
      pays.length === 2 &&
      /3 weeks = ₹400/.test(hint),
    a,
    b,
    c,
    hint,
    s,
    errors: p.errors,
  };
});

check("weeks moved for display aren't stored", async () => {
  const st = wk(-4);
  const p = await FP(
    funds({
      p1: {
        household: 'h1',
        member: 'Isha',
        amount: 100,
        date: wk(-5),
        transactionId: 't',
        weeks: st,
        recordedAt: '1',
      },
    }),
    [-5, -3],
  );
  const owes = await p.innerText('.fg-status');
  await click(p, '.fg-cell[data-week="' + wk(-3) + '"]');
  await wait(p);
  const amt = await p.inputValue('#mfpay-amount');
  await p.fill('#mfpay-member', 'Isha');
  await p.fill('#mfpay-txn', 'T2');
  await click(p, '#btn-mfpay-submit');
  await wait(p);
  const pays = await dbGet(p, F + 'payments');
  return {
    after: await p.innerText('.fg-status'),
    cells: await p.$$eval('.fg-cell[data-week]', e => e.map(x => x.getAttribute('aria-label'))),
    ok:
      /100/.test(owes) &&
      pays.p1.weeks === st &&
      Object.values(pays).some(x => x.weeks === wk(-3)) &&
      /Paid up/.test(await p.innerText('.fg-status')),
    owes,
    amt,
    pays,
    errors: p.errors,
  };
});

check('approving a receipt twice records one payment', async () => {
  const p = await FP(
    funds(null, {
      pending: {
        '-N1': {
          id: '-N1',
          household: 'h1',
          member: 'Isha',
          amount: 100,
          date: wk(-1),
          transactionId: 'R',
          weeks: [wk(-1)],
          submittedAt: '2',
          submittedBy: 'r@example.com',
        },
      },
    }),
    [-2, -1],
  );
  const n = await p.isVisible('.btn-funds-approve');
  await p.evaluate(() => {
    const b = document.querySelector('.btn-funds-approve');
    b.click();
    b.click();
  });
  await wait(p);
  let f = await dbGet(p, F);
  const first = [Object.keys(f.payments || {}), f.pending || null];
  await dbSet(p, F + 'pending', {
    '-N1': { id: '-N1', household: 'h1', member: 'Isha', amount: 100, weeks: [wk(-1)] },
  });
  await wait(p);
  await click(p, '.btn-funds-approve');
  await wait(p);
  f = await dbGet(p, F);
  return {
    ok:
      n &&
      first[0].join() === 'r_-N1' &&
      !Object.keys(first[1] || {}).length &&
      Object.keys(f.payments).length === 1 &&
      !Object.keys(f.pending || {}).length &&
      /already approved/.test(await toast(p)),
    first,
    t: await toast(p),
    errors: p.errors,
  };
});

check('a receipt that pays for fewer weeks than it lists', async () => {
  const p = await FP(funds(null, { pending: { '-N1': {
    id: '-N1', household: 'h1', member: 'Isha', amount: 100, date: wk(-1), transactionId: 'R',
    weeks: [wk(-2), wk(-1)], submittedAt: '2', submittedBy: 'r@example.com',
  } } }), [-2, -1]);
  const card = await p.innerText('.funds-pending-card');
  await click(p, '.btn-funds-approve');
  await wait(p);
  const payment = (await dbGet(p, `${F}payments`))['r_-N1'];
  return { ok: /doesn't cover these weeks/.test(card) && payment.weeks === wk(-2) && !p.errors.length, card, payment, errors: p.errors };
});

check('submitting a receipt', async () => {
  const p = await FP(funds(null), [-2, -1]);
  await p.evaluate(() => window._app._openFundsSubmitModal());
  await wait(p);
  await p.fill('#mfsub-amount', '100');
  await p.fill('#mfsub-txn', 'UTR 1');
  await click(p, '#btn-mfsub-submit');
  await wait(p);
  const [receipt] = Object.values((await dbGet(p, `${F}pending`)) || {});
  // The rules refuse any other field
  const known = ['id', 'household', 'member', 'memberEmail', 'amount', 'date', 'transactionId', 'note', 'weeks', 'submittedAt', 'submittedBy'];
  return { ok: receipt?.amount === 100 && Object.keys(receipt).every(k => known.includes(k)) && !p.errors.length, receipt, errors: p.errors };
});

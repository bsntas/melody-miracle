// Funds: what each house owes, payments, receipts and settings.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { genId, todayISO, escHtml } from '../store.js?v=20261229.13';
import { FundsLive } from '../funds-live.js?v=20261229.13';
import { ICONS } from './shared.js?v=20261229.13';

export class FundsPart {
  // ─── Funds ────────────────────────────────────────────────────────────────
  //
  // Data model (Firebase, series/<id>/funds — see funds-live.js):
  //   cashier     email of the cashier
  //   rate        ₹ per house per week (default 100), as last set
  //   rates       { weekKey: ₹ } the amount from that week on, once it has been changed
  //   startWeek   first week dues are collected (week key, see _fundsWeekKey)
  //   households  [{ id, name, members[], emails[], since, until }]  — cashier-managed roster;
  //               members[] are the payer names that belong to the house
  //   payments    [{ id, household, member, memberEmail, amount, date, transactionId,
  //                  note, weeks[], recordedAt, recordedBy, approvedAt, approvedBy }]
  //
  // A week (Mon–Sun, keyed by its Saturday — the usual session day) is due for
  // every active house only if a session was held that week. The current week
  // becomes due once its session is completed; future weeks can be paid ahead. A payment covers the weeks listed in
  // `weeks[]`; any amount beyond what those weeks cost is shown as unallocated credit.

  _isFundsCashier() {
    const email = this.auth?.currentUser?.email;
    return !!(email && email.toLowerCase() === this._fundsData?.cashier?.toLowerCase());
  }

  _fundsCurrentMonth() {
    if (this._fundsMonth) return this._fundsMonth;
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  _fundsMonthLabel(ym) {
    const [y, m] = ym.split('-');
    return new Date(+y, +m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }

  _fundsFormatAmount(n) {
    return '₹' + Number(n).toLocaleString('en-IN');
  }

  // ₹ per house for a week. Changing the amount leaves earlier weeks at theirs
  _fundsRateFor(week) {
    const rates = this._fundsData?.rates;
    const from  = Object.keys(rates || {}).sort();
    if (!from.length) return Number(this._fundsData?.rate) || 100;
    return Number(rates[from.filter(w => w <= week).pop() || from[0]]) || 100;
  }

  // This week's
  _fundsRate() {
    return this._fundsRateFor(this._fundsThisWeek());
  }

  _fundsCost(weeks) {
    return [...(weeks || [])].reduce((sum, w) => sum + this._fundsRateFor(w), 0);
  }

  // Oldest unpaid weeks an amount pays for
  _fundsWeeksFor(hhId, amount, excludePaymentId = null) {
    const out = [];
    let left = Number(amount) || 0;
    const most = Math.min(520, Math.ceil(left)); // ₹1 a week at least
    for (const w of this._fundsSuggestWeeks(hhId, most, excludePaymentId)) {
      if ((left -= this._fundsRateFor(w)) < 0) break;
      out.push(w);
    }
    return out;
  }

  // Saturday of the Mon–Sun week containing dateStr (YYYY-MM-DD).
  _fundsWeekKey(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    const dow = d.getDay();
    d.setDate(d.getDate() + (dow === 0 ? -1 : 6 - dow));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  _fundsAddWeeks(weekKey, n) {
    const d = new Date(weekKey + 'T00:00:00');
    d.setDate(d.getDate() + 7 * n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  _fundsWeekLabel(weekKey, withYear = false) {
    return new Date(weekKey + 'T00:00:00').toLocaleDateString('en-IN',
      withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
  }

  // "Mon 17 – Sun 23 Aug 2026" for a week key
  _fundsWeekRangeLabel(weekKey) {
    const mon = new Date(weekKey + 'T00:00:00'); mon.setDate(mon.getDate() - 5);
    const sun = new Date(weekKey + 'T00:00:00'); sun.setDate(sun.getDate() + 1);
    return `Mon ${mon.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – Sun ${sun.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }

  _fundsThisWeek() {
    return this._fundsWeekKey(todayISO());
  }

  // Week keys from `from` to `to` inclusive.
  _fundsWeekRange(from, to) {
    const out = [];
    for (let w = from; w <= to; w = this._fundsAddWeeks(w, 1)) out.push(w);
    return out;
  }

  _fundsHouseholds() {
    return [...(this._fundsData?.households || [])]
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }

  _fundsHousehold(id) {
    return (this._fundsData?.households || []).find(h => h.id === id) || null;
  }

  // Weeks a house owes for, up to and including the current week.
  // Week keys in which a completed session was held.
  _fundsSessionWeeks() {
    return new Set((this.sessions?.all?.() || [])
      .filter(s => s.date && s.status === 'completed')
      .map(s => this._fundsWeekKey(s.date)));
  }

  // Can a payment be assigned to this week? Past weeks only if a session was held;
  // the current and future weeks always (the session may still happen).
  _fundsIsPayableWeek(w, sessionWeeks, thisWeek = this._fundsThisWeek()) {
    return w >= thisWeek || sessionWeeks.has(w);
  }

  // Weeks a house owes for: session weeks from its start, up to and including the current week.
  _fundsDueWeeks(hh, sessionWeeks = this._fundsSessionWeeks()) {
    const start = this._fundsWeekKey(hh.since || this._fundsData.startWeek || todayISO());
    let end = this._fundsThisWeek();
    if (hh.until) { const u = this._fundsWeekKey(hh.until); if (u < end) end = u; }
    return start <= end ? this._fundsWeekRange(start, end).filter(w => sessionWeeks.has(w)) : [];
  }

  // Map<weekKey, payment> of weeks covered for a house, optionally ignoring one payment.
  _fundsCoverage(hhId, excludePaymentId = null) {
    const map = new Map();
    for (const p of this._fundsData?.payments || []) {
      if (p.household !== hhId || p.id === excludePaymentId) continue;
      for (const w of p.weeks || []) if (!map.has(w)) map.set(w, p);
    }
    return map;
  }

  // Oldest-first unpaid weeks for a house (past dues, then future weeks in advance).
  _fundsSuggestWeeks(hhId, n, excludePaymentId = null) {
    const hh = this._fundsHousehold(hhId);
    if (!hh || n <= 0) return [];
    const covered = this._fundsCoverage(hhId, excludePaymentId);
    const start = this._fundsWeekKey(hh.since || this._fundsData.startWeek || todayISO());
    const sessionWeeks = this._fundsSessionWeeks();
    const thisWeek = this._fundsThisWeek();
    const out = [];
    for (let w = start, i = 0; out.length < n && i < 520; w = this._fundsAddWeeks(w, 1), i++) {
      if (hh.until && w > this._fundsWeekKey(hh.until)) break;
      if (!covered.has(w) && this._fundsIsPayableWeek(w, sessionWeeks, thisWeek)) out.push(w);
    }
    return out;
  }

  _fundsFindHousehold(name, email) {
    const hhs = this._fundsData?.households || [];
    const e = (email || '').toLowerCase();
    if (e) {
      const byEmail = hhs.find(h => (h.emails || []).some(x => x.toLowerCase() === e));
      if (byEmail) return byEmail;
    }
    const n = (name || '').trim().toLowerCase();
    if (!n) return null;
    return hhs.find(h => h.name.toLowerCase() === n)
        || hhs.find(h => (h.members || []).some(m => m.toLowerCase() === n)) || null;
  }

  // Fix a house's week assignments: a week covered twice (e.g. after a merge) stays
  // with the earliest payment, and past weeks with no session are released. The
  // freed weeks move to the house's next unpaid session weeks.
  _fundsResolveOverlaps(hhId, sessionWeeks = this._fundsSessionWeeks()) {
    const thisWeek = this._fundsThisWeek();
    const payable  = w => !sessionWeeks.size || this._fundsIsPayableWeek(w, sessionWeeks, thisWeek);
    const payments = (this._fundsData.payments || [])
      .filter(p => p.household === hhId)
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.recordedAt || '').localeCompare(b.recordedAt || ''));
    const claimed = new Set();
    const short = [];
    for (const p of payments) {
      const keep = (p.weeks || []).filter(w => !claimed.has(w) && payable(w));
      keep.forEach(w => claimed.add(w));
      if (keep.length < (p.weeks || []).length) short.push([p, (p.weeks || []).length - keep.length]);
      p.weeks = keep;
    }
    const hh = this._fundsHousehold(hhId);
    let w = this._fundsWeekKey(hh?.since || this._fundsData.startWeek || todayISO());
    for (const [p, n] of short) {
      for (let added = 0; added < n; w = this._fundsAddWeeks(w, 1)) {
        if (!claimed.has(w) && payable(w)) { p.weeks.push(w); claimed.add(w); added++; }
      }
      p.weeks.sort();
    }
  }

  // Bring older funds.json shapes up to date: defaults, roster, and week allocations.
  _fundsNormalize(data) {
    data.rate      = Number(data.rate) || 100;
    data.startWeek = data.startWeek || this._fundsWeekKey(
      (data.payments || []).map(p => p.date).filter(Boolean).sort()[0] || todayISO());
    data.households = data.households || [];
    data.payments   = data.payments || [];
    if (data === this._fundsData) { // again, on a redraw: start over from the stored weeks
      for (const p of data.payments) {
        const m = this._fundsMoved?.get(p.id);
        if (m && String(p.weeks) === m.shown) p.weeks = m.was && [...m.was];
      }
    }
    this._fundsData = data;
    const stored = new Map(data.payments.map(p => [p.id, p.weeks && [...p.weeks]]));
    for (const h of data.households) h.members = h.members || [h.name];
    for (const p of data.payments) {
      if (!p.household || !this._fundsHousehold(p.household)) {
        let hh = this._fundsFindHousehold(p.member, p.memberEmail);
        if (!hh) {
          hh = { id: genId('hh'), name: p.member || p.memberEmail || 'Unknown', members: p.member ? [p.member] : [],
                 emails: p.memberEmail ? [p.memberEmail] : [], since: data.startWeek, until: null };
          data.households.push(hh);
        }
        p.household = hh.id;
      }
    }
    for (const p of data.payments) {
      if (!Array.isArray(p.weeks)) {
        p.weeks = [];
        p.weeks = this._fundsWeeksFor(p.household, p.amount, p.id);
      }
    }
    // Shift weeks covered twice in a house, or past weeks with no session. Skipped
    // only while session history is unavailable, so nothing moves on bad data.
    const sessionWeeks = this._fundsSessionWeeks();
    const thisWeek = this._fundsThisWeek();
    for (const h of data.households) {
      const weeks = data.payments.filter(p => p.household === h.id).flatMap(p => p.weeks);
      const skipped = sessionWeeks.size && weeks.some(w => !this._fundsIsPayableWeek(w, sessionWeeks, thisWeek));
      if (skipped || new Set(weeks).size !== weeks.length) this._fundsResolveOverlaps(h.id, sessionWeeks);
    }
    // Weeks moved just now are for display: this device's history may be behind, so
    // _fundsSave() stores them as they were
    this._fundsMoved = new Map();
    for (const p of data.payments) {
      const was = stored.get(p.id);
      if (String(was) !== String(p.weeks)) this._fundsMoved.set(p.id, { was, shown: String(p.weeks) });
    }
    return data;
  }

  // Per-house ledger used by the weekly grid.
  _fundsLedger() {
    const sessionWeeks = this._fundsSessionWeeks();
    return this._fundsHouseholds().map(hh => {
      const due      = this._fundsDueWeeks(hh, sessionWeeks);
      const coverage = this._fundsCoverage(hh.id);
      const unpaid   = due.filter(w => !coverage.has(w));
      const payments = (this._fundsData.payments || []).filter(p => p.household === hh.id);
      const paidAmt  = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
      const allocAmt = payments.reduce((s, p) => s + this._fundsCost(p.weeks), 0);
      const thisWeek = this._fundsThisWeek();
      const advance  = [...coverage.keys()].filter(w => w > thisWeek).length;
      return { hh, due, coverage, unpaid, owes: this._fundsCost(unpaid), credit: Math.max(0, paidAmt - allocAmt), advance };
    });
  }

  // Starts listening: every change, from any device, lands here
  async _loadFunds() {
    const container = document.getElementById('funds-content');
    if (!container || this._fundsLive) return;
    container.innerHTML = '<div class="funds-loading">Loading…</div>';
    const live = this._fundsLive = new FundsLive(this.series.id);
    try {
      await live.listen((data, pending) => {
        this._fundsNormalize(data);
        this._fundsPending = pending;
        this._fundsLoaded  = true;
        if (location.hash === '#funds') this._renderFunds();
      });
    } catch (e) {
      console.warn('[Funds] Load failed:', e.message);
      live.destroy();
      this._fundsLive = null;
      this._fundsLoaded = false;
      container.innerHTML = '<div class="funds-loading">Could not load funds. Please try again later.</div>';
    }
  }

  // Saves this._fundsData; if that fails, puts back what's in the database.
  // receipt: id of the member's receipt this settles, removed in the same write
  async _fundsSave({ receipt = null } = {}) {
    try {
      const payments = (this._fundsData.payments || []).map(p => {
        const m = this._fundsMoved?.get(p.id);
        return m && String(p.weeks) === m.shown ? { ...p, weeks: m.was } : p;
      });
      await this._fundsLive.save({ ...this._fundsData, payments }, { receipt });
    } catch (e) {
      this._fundsNormalize(this._fundsLive.current());
      this._renderFunds();
      throw e;
    }
  }

  _renderFunds() {
    const container = document.getElementById('funds-content');
    if (!container) return;

    if (!this._fundsLoaded || !this._fundsData) {
      container.innerHTML = '<div class="funds-loading">Loading funds data…</div>';
      return;
    }
    // Without a cashier nobody can record payments; what's there stays visible
    const { cashier, households, payments } = this._fundsData;
    const noCashier = cashier ? '' : this._amAdmin()
      ? 'Choose a cashier on the <a href="#series">series page</a>: tap Manage next to their name.'
      : 'An admin of this series can choose a cashier.';
    if (!cashier && !households?.length && !payments?.length) {
      container.innerHTML = `<div class="empty-state"><p>This series doesn't collect funds yet. ${noCashier}</p></div>`;
      return;
    }
    // Session history may have loaded since
    this._fundsNormalize(this._fundsData);

    const tab         = this._fundsTab || 'weekly';
    const isCashier   = this._isFundsCashier();
    const allPayments = this._fundsData.payments || [];
    const cumAmt      = allPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const ledger      = this._fundsLedger();
    const outstanding = ledger.reduce((s, l) => s + l.owes, 0);
    const pending     = this._fundsPending;

    const cashierSection = isCashier && pending.length ? `
      <div class="section-header">
        <h3 class="section-title">Pending Approval <span class="funds-pending-badge">${pending.length}</span></h3>
      </div>
      <div class="funds-pending-list" id="funds-pending-list">
        ${pending.map(p => this._fundsPendingCardHTML(p)).join('')}
      </div>` : '';

    container.innerHTML = `
      <div class="funds-cumulative">
        <div class="funds-cum-item">
          <div class="funds-cum-num">${this._fundsFormatAmount(cumAmt)}</div>
          <div class="funds-cum-label">Collected</div>
        </div>
        <div class="funds-cum-divider"></div>
        <div class="funds-cum-item">
          <div class="funds-cum-num">${this._fundsFormatAmount(outstanding)}</div>
          <div class="funds-cum-label">Outstanding</div>
        </div>
        <div class="funds-cum-divider"></div>
        <div class="funds-cum-item">
          <div class="funds-cum-num">${ledger.length}</div>
          <div class="funds-cum-label">Houses</div>
        </div>
      </div>

      <div class="funds-header-row">
        <div class="period-tabs funds-tabs">
          <button class="period-tab ${tab === 'weekly' ? 'active' : ''}" data-funds-tab="weekly">Weekly</button>
          <button class="period-tab ${tab === 'transactions' ? 'active' : ''}" data-funds-tab="transactions">Transactions</button>
        </div>
        <div class="funds-header-actions">
          ${isCashier ? `<button class="btn btn-primary btn-sm" id="btn-funds-add">+ Record Payment</button>` : ''}
          ${!isCashier && cashier ? `<button class="btn btn-outline btn-sm" id="btn-funds-submit">Submit Receipt</button>` : ''}
          ${isCashier ? `<button class="btn btn-ghost btn-icon" id="btn-funds-settings" title="Funds settings" aria-label="Funds settings">${ICONS.pencil}</button>` : ''}
        </div>
      </div>

      ${noCashier ? `<div class="info-banner funds-no-cashier">There's no cashier right now. ${noCashier}</div>` : ''}
      ${cashierSection}

      ${tab === 'weekly' ? this._fundsWeeklyHTML(ledger) : this._fundsTransactionsHTML()}

      ${isCashier ? `<div class="funds-cashier-info">Cashier: ${escHtml(this._fundsData.cashier)} · ${this._fundsFormatAmount(this._fundsRate())} per house per week</div>` : ''}
    `;

    // Keep the most recent weeks in view
    const wrap = container.querySelector('.funds-grid-wrap');
    if (wrap) requestAnimationFrame(() => { wrap.scrollLeft = wrap.scrollWidth; });

    container.querySelectorAll('[data-funds-tab]').forEach(btn => {
      btn.addEventListener('click', () => { this._fundsTab = btn.dataset.fundsTab; this._renderFunds(); });
    });

    // Bind month nav (transactions tab)
    document.getElementById('btn-funds-prev')?.addEventListener('click', () => {
      const [y, m] = this._fundsCurrentMonth().split('-').map(Number);
      this._fundsMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
      this._renderFunds();
    });
    document.getElementById('btn-funds-next')?.addEventListener('click', () => {
      const [y, m] = this._fundsCurrentMonth().split('-').map(Number);
      this._fundsMonth = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
      this._renderFunds();
    });

    // Cashier: record payment directly
    document.getElementById('btn-funds-add')?.addEventListener('click', () => {
      this._openFundsPayModal();
    });

    // Member: submit receipt
    document.getElementById('btn-funds-submit')?.addEventListener('click', () => {
        this._openFundsSubmitModal();
    });

    // Cashier settings
    document.getElementById('btn-funds-settings')?.addEventListener('click', () => {
      this._openFundsSettingsModal();
    });
  }

  // House × week grid. Columns run from startWeek to the current week, plus any
  // future weeks already paid in advance.
  _fundsWeeklyHTML(ledger) {
    if (!ledger.length) {
      return `<div class="empty-state"><p>No houses yet.${this._isFundsCashier() ? ' Add houses in Funds settings (✎).' : ''}</p></div>`;
    }
    const rate     = this._fundsRate();
    const thisWeek = this._fundsThisWeek();
    const start    = ledger.reduce((min, l) => (l.due[0] && l.due[0] < min ? l.due[0] : min),
                                   this._fundsWeekKey(this._fundsData.startWeek || todayISO()));
    let end = thisWeek;
    for (const l of ledger) for (const w of l.coverage.keys()) if (w > end) end = w;
    // Weeks without a session aren't charged, so they get no column
    const sessionWeeks = this._fundsSessionWeeks();
    const weeks = this._fundsWeekRange(start, end).filter(w => w >= thisWeek || sessionWeeks.has(w));
    const curHeld = sessionWeeks.has(thisWeek);
    const isActive = (hh, w) => w >= this._fundsWeekKey(hh.since || this._fundsData.startWeek || todayISO())
                             && (!hh.until || w <= this._fundsWeekKey(hh.until));

    const curPaid   = ledger.filter(l => l.coverage.has(thisWeek)).length;
    const curActive = ledger.filter(l => isActive(l.hh, thisWeek)).length;
    const clear     = ledger.filter(l => !l.unpaid.length).length;

    const head = weeks.map(w => {
      const d = new Date(w + 'T00:00:00');
      const pending = w === thisWeek && !curHeld;
      return `<th class="fg-week ${w === thisWeek ? 'fg-cur' : ''} ${w > thisWeek || pending ? 'fg-future' : ''}" title="${this._fundsWeekRangeLabel(w)}${pending ? ' · session not held yet' : ''}">
        <span class="fg-day">${d.getDate()}</span><span class="fg-mon">${d.toLocaleDateString('en-IN', { month: 'short' })}</span>
      </th>`;
    }).join('');

    const rows = ledger.map(l => {
      const status = l.owes
        ? `<span class="fg-owes">Owes ${this._fundsFormatAmount(l.owes)}</span>`
        : `<span class="fg-clear">Paid up${l.advance ? ` · +${l.advance} wk` : ''}</span>`;
      const credit = l.credit ? `<span class="fg-credit" title="Paid but not assigned to a week">${this._fundsFormatAmount(l.credit)} unassigned</span>` : '';
      const cells = weeks.map(w => {
        const p = l.coverage.get(w);
        let cls, mark, label;
        if (p)                     { cls = w > thisWeek ? 'fg-adv' : 'fg-paid'; mark = '✓'; label = 'Paid'; }
        else if (l.due.includes(w)) { cls = w === thisWeek ? 'fg-due-cur' : 'fg-due'; mark = ''; label = 'Unpaid'; }
        else if (w === thisWeek && isActive(l.hh, w)) { cls = 'fg-pending'; mark = ''; label = 'Session not held yet'; }
        else                       { cls = 'fg-na'; mark = ''; label = 'Not due'; }
        return `<td class="${w === thisWeek ? 'fg-cur' : ''}"><button class="fg-cell ${cls}" data-hh="${escHtml(l.hh.id)}" data-week="${w}" ${p ? `data-pay="${escHtml(p.id)}"` : ''} aria-label="${escHtml(l.hh.name)}, week of ${this._fundsWeekLabel(w)}: ${label}">${mark}</button></td>`;
      }).join('');
      return `<tr><th class="fg-name" scope="row"><div class="fg-hh">${escHtml(l.hh.name)}</div><div class="fg-status">${status}${credit}</div></th>${cells}</tr>`;
    }).join('');

    const foot = weeks.map(w => {
      const active = ledger.filter(l => l.due.includes(w) || (w === thisWeek && isActive(l.hh, w))).length;
      const paid   = ledger.filter(l => l.coverage.has(w)).length;
      return `<td class="${w === thisWeek ? 'fg-cur' : ''}">${w > thisWeek ? (paid || '') : `${paid}/${active}`}</td>`;
    }).join('');

    return `
      <div class="funds-month-stats">
        <div class="funds-month-stat">
          <div class="funds-ms-num">${curPaid}/${curActive}</div>
          <div class="funds-ms-label">Paid this week</div>
        </div>
        <div class="funds-ms-divider"></div>
        <div class="funds-month-stat">
          <div class="funds-ms-num">${clear}/${ledger.length}</div>
          <div class="funds-ms-label">Houses paid up</div>
        </div>
        <div class="funds-ms-divider"></div>
        <div class="funds-month-stat">
          <div class="funds-ms-num">${this._fundsFormatAmount(rate)}</div>
          <div class="funds-ms-label">Per week</div>
        </div>
      </div>
      <div class="funds-grid-wrap">
        <table class="funds-grid">
          <thead><tr><th class="fg-name fg-corner">House</th>${head}</tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><th class="fg-name">Paid</th>${foot}</tr></tfoot>
        </table>
      </div>
      <div class="fg-legend">
        <span><i class="fg-cell fg-paid">✓</i> Paid</span>
        <span><i class="fg-cell fg-due"></i> Unpaid</span>
        <span><i class="fg-cell fg-adv">✓</i> Paid in advance</span>
        <span><i class="fg-cell fg-pending"></i> Session not held yet</span>
      </div>
      <p class="fg-hint">Only weeks with a session are charged. Weeks run Mon–Sun and are labelled by their Saturday. Tap a cell for details${this._isFundsCashier() ? ' or to record a payment' : ''}.</p>`;
  }

  _fundsTransactionsHTML() {
    const month     = this._fundsCurrentMonth();
    const payments  = (this._fundsData.payments || []).filter(p => (p.date?.slice(0, 7) || p.month) === month);
    const totalAmt  = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const now       = new Date();
    const isCurrentMonth = month === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const historyHTML = payments.length
      ? payments.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.approvedAt || '').localeCompare(a.approvedAt || ''))
          .map(p => this._fundsPaymentRowHTML(p)).join('')
      : `<div class="empty-state">
          <p>No payments recorded for ${this._fundsMonthLabel(month)}</p>
        </div>`;
    return `
      <div class="funds-month-nav funds-month-nav-row">
        <button class="btn btn-ghost btn-icon" id="btn-funds-prev" aria-label="Previous month">${ICONS.chevronLeft}</button>
        <span class="funds-month-label">${this._fundsMonthLabel(month)}</span>
        <button class="btn btn-ghost btn-icon" id="btn-funds-next" aria-label="Next month" ${isCurrentMonth ? 'disabled' : ''}>${ICONS.chevronRight}</button>
      </div>
      <div class="funds-month-stats">
        <div class="funds-month-stat">
          <div class="funds-ms-num funds-stat-amount">${this._fundsFormatAmount(totalAmt)}</div>
          <div class="funds-ms-label">Received this month</div>
        </div>
        <div class="funds-ms-divider"></div>
        <div class="funds-month-stat">
          <div class="funds-ms-num">${payments.length}</div>
          <div class="funds-ms-label">Payments</div>
        </div>
      </div>
      <div class="funds-history-list">${historyHTML}</div>`;
  }

  _fundsWeeksSummary(weeks) {
    if (!weeks?.length) return 'no weeks assigned';
    const sorted = [...weeks].sort();
    return sorted.map(w => this._fundsWeekLabel(w)).join(', ');
  }

  _fundsPendingCardHTML(p) {
    const canAct = this._isFundsCashier();
    const hh     = this._fundsHousehold(p.household) || this._fundsFindHousehold(p.member, p.memberEmail);
    const dateLabel = p.date
      ? new Date(p.date + 'T00:00:00').toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' })
      : (p.month ? this._fundsMonthLabel(p.month) : '');
    return `
      <div class="funds-pending-card">
        <div class="funds-pc-row">
          <span class="funds-pc-member">${escHtml(hh?.name || p.member || p.memberEmail || 'Unknown')}</span>
          <span class="funds-pc-amount">${this._fundsFormatAmount(p.amount)}</span>
        </div>
        <div class="funds-pc-meta">
          ${hh && p.member && p.member !== hh.name ? `Paid by ${escHtml(p.member)} · ` : ''}
          ${dateLabel ? escHtml(dateLabel) : ''}
          ${p.transactionId ? ` · Ref: ${escHtml(p.transactionId)}` : ''}
          ${p.note ? ` · "${escHtml(p.note)}"` : ''}
          · submitted ${p.submittedAt ? new Date(p.submittedAt).toLocaleDateString('en-IN', { day:'numeric', month:'short' }) : ''}
          ${p.memberEmail ? `<span class="funds-pc-email">${escHtml(p.memberEmail)}</span>` : ''}
        </div>
        <div class="funds-weeks-line">For weeks: ${escHtml(Array.isArray(p.weeks) ? this._fundsWeeksSummary(p.weeks) : 'oldest unpaid (auto)')}</div>
        ${this._fundsCost(p.weeks || []) > Number(p.amount || 0) ? `<div class="funds-weeks-line funds-warn-text">The amount doesn't cover these weeks. Approving records only the ones it pays for.</div>` : ''}
        ${!hh ? `<div class="funds-weeks-line funds-warn-text">No matching house — one will be created on approval.</div>` : ''}
        ${canAct ? `
          <div class="funds-pc-actions">
            <button class="btn btn-ghost btn-sm btn-funds-reject" data-id="${escHtml(p.id)}">Reject</button>
            <button class="btn btn-primary btn-sm btn-funds-approve" data-id="${escHtml(p.id)}">Approve ✓</button>
          </div>` : ''}
      </div>`;
  }

  _fundsPaymentRowHTML(p) {
    const isCashier = this._isFundsCashier();
    // How the payment came in: entered by the cashier, or a member's receipt the cashier approved
    const byCashier = !p.recordedBy || p.recordedBy === 'cashier' || p.recordedBy === p.approvedBy;
    const byLabel   = byCashier ? 'cashier' : 'member';
    const byTitle   = byCashier ? `Recorded by the cashier` : `Submitted by ${p.recordedBy} and approved by the cashier`;
    const hh        = this._fundsHousehold(p.household);
    const dateLabel = p.date
      ? new Date(p.date + 'T00:00:00').toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' })
      : (p.approvedAt ? new Date(p.approvedAt).toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' }) : '');
    const unassigned = Number(p.amount || 0) - this._fundsCost(p.weeks);
    return `
      <div class="funds-history-item">
        <div class="funds-hi-body">
          <div class="funds-hi-member">${escHtml(hh?.name || p.member || p.memberEmail || '—')}</div>
          <div class="funds-hi-meta">
            ${hh && p.member && p.member !== hh.name ? `by ${escHtml(p.member)} · ` : ''}${dateLabel}
            ${p.transactionId ? ` · Ref: ${escHtml(p.transactionId)}` : ''}
            ${p.note ? ` · ${escHtml(p.note)}` : ''}
            <span class="funds-by-badge" title="${escHtml(byTitle)}">${byLabel}</span>
          </div>
          <div class="funds-weeks-line">Weeks: ${escHtml(this._fundsWeeksSummary(p.weeks))}${unassigned > 0 ? ` · <span class="funds-warn-text">${this._fundsFormatAmount(unassigned)} unassigned</span>` : ''}</div>
        </div>
        <div class="funds-hi-right">
          <div class="funds-hi-amount">${this._fundsFormatAmount(p.amount)}</div>
          ${isCashier ? `
          <div class="funds-hi-actions">
            <button class="btn btn-ghost btn-icon btn-sm btn-funds-edit" data-id="${escHtml(p.id)}" title="Edit payment" aria-label="Edit payment">${ICONS.editSm}</button>
            <button class="btn btn-ghost btn-icon btn-sm btn-funds-delete" data-id="${escHtml(p.id)}" title="Delete payment" aria-label="Delete payment" style="color:var(--red-text)">${ICONS.trash}</button>
          </div>` : ''}
        </div>
      </div>`;
  }

  // Grid cell tap: paid → payment details (cashier: edit); unpaid → record/submit for that week.
  _fundsCellClick(btn) {
    const hhId = btn.dataset.hh, week = btn.dataset.week, payId = btn.dataset.pay;
    const isCashier = this._isFundsCashier();
    if (payId) {
      const p = (this._fundsData.payments || []).find(x => x.id === payId);
      if (!p) return;
      if (isCashier) { this._openFundsPayModal({ payment: p }); return; }
      const when = p.date ? this._fundsWeekLabel(p.date, true) : '';
      this._toast(`Paid ${this._fundsFormatAmount(p.amount)}${when ? ' on ' + when : ''} — covers ${this._fundsWeeksSummary(p.weeks)}`, '');
      return;
    }
    if (btn.classList.contains('fg-na')) return;
    if (isCashier) { this._openFundsPayModal({ household: hhId, weeks: [week] }); return; }
    const user = this.auth?.currentUser;
    if (!user) { this._toast(`Week of ${this._fundsWeekLabel(week)} is unpaid`, ''); return; }
    this._openFundsSubmitModal({ household: hhId, weeks: [week] });
  }

  // ── Week picker (shared by the cashier "Record Payment" and member "Submit Receipt" modals)

  _fundsPickerInit(prefix, { household = '', weeks = null, amount = null, editId = null } = {}) {
    const sel = document.getElementById(`${prefix}-household`);
    sel.innerHTML = `<option value="">Select house…</option>` +
      this._fundsHouseholds().map(h => `<option value="${escHtml(h.id)}">${escHtml(h.name)}</option>`).join('');
    sel.value = household || '';
    this._fundsPicker = { prefix, editId, selected: new Set(weeks || []) };
    if (!weeks && household && amount) {
      this._fundsPicker.selected = new Set(this._fundsWeeksFor(household, amount, editId));
    }
    document.getElementById(`${prefix}-amount`).value =
      amount != null ? amount : (weeks?.length ? this._fundsCost(weeks) : '');
    this._fundsPickerRender();
  }

  _fundsPickerRender() {
    const pk = this._fundsPicker;
    if (!pk) return;
    const box  = document.getElementById(`${pk.prefix}-weeks`);
    const hint = document.getElementById(`${pk.prefix}-weeks-hint`);
    const hhId = document.getElementById(`${pk.prefix}-household`).value;
    const hh   = this._fundsHousehold(hhId);
    if (!hh) {
      box.innerHTML = '<div class="form-hint">Select a house to choose weeks.</div>';
      hint.textContent = '';
      return;
    }
    const covered  = this._fundsCoverage(hhId, pk.editId);
    const thisWeek = this._fundsThisWeek();
    const start    = this._fundsWeekKey(hh.since || this._fundsData.startWeek || todayISO());
    let end = this._fundsAddWeeks(thisWeek, 8);
    for (const w of pk.selected) if (w > end) end = w;
    const sessionWeeks = this._fundsSessionWeeks();
    const weeks = this._fundsWeekRange(start, end)
      .filter(w => this._fundsIsPayableWeek(w, sessionWeeks, thisWeek) || pk.selected.has(w))
      .filter(w => !covered.has(w) || pk.selected.has(w))
      .filter(w => !hh.until || w <= this._fundsWeekKey(hh.until) || pk.selected.has(w));
    // Selected weeks outside the house's range (e.g. before `since`) still need to show
    for (const w of pk.selected) if (!weeks.includes(w)) weeks.push(w);
    weeks.sort();

    box.innerHTML = weeks.length ? weeks.map(w => `
      <button type="button" class="funds-week-chip ${pk.selected.has(w) ? 'active' : ''} ${w > thisWeek ? 'future' : ''} ${w === thisWeek ? 'current' : ''}" data-week="${escHtml(w)}">
        ${this._fundsWeekLabel(w)}${w.slice(0, 4) !== thisWeek.slice(0, 4) ? ` <small>${w.slice(0, 4)}</small>` : ''}
      </button>`).join('')
      : '<div class="form-hint">No weeks available.</div>';

    const amount = parseFloat(document.getElementById(`${pk.prefix}-amount`).value) || 0;
    const n      = pk.selected.size;
    const cost   = this._fundsCost(pk.selected);
    const rates  = new Set([...pk.selected].map(w => this._fundsRateFor(w)));
    if (!rates.size) rates.add(this._fundsRate());
    const diff   = amount - cost;
    const unpaidPast = this._fundsDueWeeks(hh).filter(w => !covered.has(w) && !pk.selected.has(w)).length;
    hint.innerHTML = `${n} week${n === 1 ? '' : 's'}${rates.size === 1 ? ` × ${this._fundsFormatAmount([...rates][0])}` : ''} = ${this._fundsFormatAmount(cost)}`
      + (diff > 0 ? ` · <span class="funds-warn-text">${this._fundsFormatAmount(diff)} left unassigned</span>` : '')
      + (diff < 0 ? ` · <span class="funds-warn-text">amount is ${this._fundsFormatAmount(-diff)} short</span>` : '')
      + (unpaidPast ? ` · ${unpaidPast} other unpaid week${unpaidPast === 1 ? '' : 's'}` : '');
  }

  _bindFundsPicker(prefix) {
    document.getElementById(`${prefix}-household`)?.addEventListener('change', () => {
      const pk = this._fundsPicker;
      if (!pk || pk.prefix !== prefix) return;
      const hhId   = document.getElementById(`${prefix}-household`).value;
      const amtEl  = document.getElementById(`${prefix}-amount`);
      const weeks  = hhId ? this._fundsWeeksFor(hhId, amtEl.value, pk.editId) : [];
      pk.selected  = new Set(weeks.length || !hhId ? weeks : this._fundsSuggestWeeks(hhId, 1, pk.editId));
      if (!amtEl.value && pk.selected.size) amtEl.value = this._fundsCost(pk.selected);
      if (prefix === 'mfpay') {
        const memberEl = document.getElementById('mfpay-member');
        const hh = this._fundsHousehold(hhId);
        if (!memberEl.value.trim() && (hh?.members || []).length <= 1) memberEl.value = hh?.members?.[0] || hh?.name || '';
        this._fundsPayerSuggestions(hhId);
      }
      this._fundsPickerRender();
    });
    document.getElementById(`${prefix}-amount`)?.addEventListener('input', () => {
      const pk = this._fundsPicker;
      if (!pk || pk.prefix !== prefix) return;
      const hhId = document.getElementById(`${prefix}-household`).value;
      const amt  = parseFloat(document.getElementById(`${prefix}-amount`).value) || 0;
      const spare = amt - this._fundsCost(pk.selected);
      // Keep a hand-picked selection if it still matches the amount
      if (hhId && (spare < 0 || spare >= this._fundsRate())) pk.selected = new Set(this._fundsWeeksFor(hhId, amt, pk.editId));
      this._fundsPickerRender();
    });
    document.getElementById(`${prefix}-weeks`)?.addEventListener('click', e => {
      const chip = e.target.closest('.funds-week-chip');
      const pk = this._fundsPicker;
      if (!chip || !pk || pk.prefix !== prefix) return;
      const w = chip.dataset.week;
      if (pk.selected.has(w)) pk.selected.delete(w); else pk.selected.add(w);
      document.getElementById(`${prefix}-amount`).value = this._fundsCost(pk.selected) || '';
      this._fundsPickerRender();
    });
  }

  _openFundsPayModal({ payment = null, household = '', weeks = null } = {}) {
    const today = todayISO();
    const isEdit = !!payment;
    document.getElementById('mfpay-edit-id').value = payment?.id || '';
    document.getElementById('mfpay-date').value   = payment?.date || today;
    const preHh = this._fundsHousehold(household);
    document.getElementById('mfpay-member').value = payment?.member
      || ((preHh?.members || []).length === 1 ? preHh.members[0] : '');
    document.getElementById('mfpay-txn').value    = payment?.transactionId || '';
    document.getElementById('mfpay-note').value   = payment?.note || '';
    const titleEl = document.getElementById('mfpay-title');
    if (titleEl) titleEl.textContent = isEdit ? 'Edit Payment' : 'Record Payment';
    const submitBtn = document.getElementById('btn-mfpay-submit');
    if (submitBtn) { submitBtn.textContent = isEdit ? 'Save Changes' : 'Record Payment'; submitBtn.disabled = false; }
    this._fundsPayerSuggestions(isEdit ? payment.household : household);
    this._fundsPickerInit('mfpay', isEdit
      ? { household: payment.household, weeks: payment.weeks || [], amount: payment.amount, editId: payment.id }
      : { household, weeks });
    this._openModal('modal-funds-pay');
    setTimeout(() => document.getElementById(isEdit || household ? 'mfpay-amount' : 'mfpay-household')?.focus(), 60);
  }

  // "Paid by" suggestions: the house's payers first, then every known singer.
  _fundsPayerSuggestions(hhId) {
    const list = document.getElementById('mfpay-member-list');
    if (!list) return;
    const members = this._fundsHousehold(hhId)?.members || [];
    const names = [...new Set([...members, ...(this.sessions?.allSingerNames?.() || [])])];
    list.innerHTML = names.map(n => `<option value="${escHtml(n)}">`).join('');
    const input = document.getElementById('mfpay-member');
    if (input) input.placeholder = members.length ? members.join(' / ') : 'Defaults to the house name';
  }

  _openFundsSubmitModal({ household = '', weeks = null } = {}) {
    const user = this.auth?.currentUser;
    const name = this._userProfile?.singerName || user?.displayName || '';
    document.getElementById('mfsub-date').value = todayISO();
    document.getElementById('mfsub-member').value = name;
    document.getElementById('mfsub-email').value = user?.email || '';
    document.getElementById('mfsub-txn').value = '';
    document.getElementById('mfsub-note').value = '';
    const hhId = household || this._fundsFindHousehold(name, user?.email)?.id || '';
    this._fundsPickerInit('mfsub', {
      household: hhId,
      weeks: weeks || (hhId ? this._fundsSuggestWeeks(hhId, 1) : null),
    });
    this._openModal('modal-funds-submit');
    setTimeout(() => document.getElementById('mfsub-amount')?.focus(), 60);
  }

  _openFundsSettingsModal() {
    document.getElementById('mfsettings-rate').value    = this._fundsRate();
    document.getElementById('mfsettings-start').value   = this._fundsData?.startWeek || '';
    document.getElementById('mfsettings-rate-from').value = todayISO();
    document.getElementById('mfsettings-rate-from-row').classList.add('hidden');
    const box = document.getElementById('mfsettings-houses');
    box.innerHTML = this._fundsHouseholds().map(h => this._fundsHouseRowHTML(h)).join('');
    this._openModal('modal-funds-settings');
  }

  _fundsHouseRowHTML(h = {}) {
    return `
      <div class="funds-house-row" data-id="${escHtml(h.id || '')}">
        <div class="funds-house-top">
          <input type="text" class="form-input fh-name" placeholder="House name" value="${escHtml(h.name || '')}" autocomplete="off">
          <button type="button" class="btn btn-ghost btn-icon btn-sm fh-remove" title="Remove house" aria-label="Remove house" style="color:var(--red-text)">${ICONS.trash}</button>
        </div>
        <div class="funds-house-dates">
          <label>From <input type="date" class="form-input fh-since" value="${escHtml(h.since || this._fundsData?.startWeek || '')}"></label>
          <label>Until <input type="date" class="form-input fh-until" value="${escHtml(h.until || '')}"></label>
        </div>
        <label class="funds-house-field">Payers
          <input type="text" class="form-input fh-members" placeholder="Names, comma-separated" value="${escHtml((h.members || []).join(', '))}" autocomplete="off">
        </label>
        <label class="funds-house-field">Emails
          <input type="text" class="form-input fh-emails" placeholder="Comma-separated, optional" value="${escHtml((h.emails || []).join(', '))}" autocomplete="off">
        </label>
        ${h.id ? `
        <label class="funds-house-field">Merge into
          <select class="form-input fh-merge">
            <option value="">— keep separate —</option>
            ${this._fundsHouseholds().filter(o => o.id !== h.id).map(o => `<option value="${escHtml(o.id)}">${escHtml(o.name)}</option>`).join('')}
          </select>
        </label>` : ''}
      </div>`;
  }

  async _fundsCashierRecord() {
    const member  = document.getElementById('mfpay-member').value.trim();
    const hhId    = document.getElementById('mfpay-household').value;
    const amount  = parseFloat(document.getElementById('mfpay-amount').value);
    const date    = document.getElementById('mfpay-date').value;
    const txn     = document.getElementById('mfpay-txn').value.trim();
    const note    = document.getElementById('mfpay-note').value.trim();
    const editId  = document.getElementById('mfpay-edit-id')?.value || '';
    const weeks   = [...(this._fundsPicker?.selected || [])].sort();

    if (!hhId) { this._toast('Select a house', 'error'); return; }
    if (!amount || amount <= 0) { this._toast('Enter a valid amount', 'error'); return; }
    if (!date) { this._toast('Receipt date is required', 'error'); return; }
    if (!txn) { this._toast('UTR / Transaction ID is required', 'error'); return; }
    // A payment made at an older amount keeps its weeks when something else is corrected
    const was = editId && this._fundsData.payments.find(p => p.id === editId);
    const same = was && String(was.weeks) === String(weeks) && Number(was.amount) === amount;
    if (!same && this._fundsCost(weeks) > amount) { this._toast('Amount does not cover the selected weeks', 'error'); return; }
    const payer = member || this._fundsHousehold(hhId)?.name || '';

    const btn = document.getElementById('btn-mfpay-submit');
    if (btn) { btn.disabled = true; btn.textContent = editId ? 'Saving…' : 'Recording…'; }

    try {
      const user = this.auth?.currentUser;
      if (editId) {
        // Edit existing payment in place
        const payments = this._fundsData.payments || [];
        const idx = payments.findIndex(p => p.id === editId);
        if (idx === -1) throw new Error('Payment not found');
        payments[idx] = {
          ...payments[idx],
          household: hhId,
          member: payer,
          amount,
          date,
          transactionId: txn,
          note: note || null,
          weeks,
        };
        this._fundsData.payments = payments;
        await this._fundsSave();
        this._toast('Payment updated', 'success');
        this._renderFunds();
      } else {
        const payment = {
          id:            genId(),
          household:     hhId,
          member:        payer,
          memberEmail:   null,
          amount,
          date,
          transactionId: txn,
          note:          note || null,
          weeks,
          recordedAt:    new Date().toISOString(),
          recordedBy:    user?.email || 'cashier',
          approvedAt:    new Date().toISOString(),
          approvedBy:    user?.email || 'cashier',
        };
        await this._fundsAddPayment(payment);
      }
      this._closeModal('modal-funds-pay');
    } catch (e) {
      this._toast('Error: ' + (e.message || 'could not save'), 'error');
      if (btn) { btn.disabled = false; btn.textContent = editId ? 'Save Changes' : 'Record Payment'; }
    }
  }

  async _fundsDeletePayment(paymentId) {
    const payment = (this._fundsData?.payments || []).find(p => p.id === paymentId);
    if (!payment) return;
    const ok = await this._confirm(
      'Delete payment',
      `Delete the ₹${payment.amount} payment from ${payment.member || '—'}? This cannot be undone.`,
      'Delete',
      { danger: true }
    );
    if (!ok) return;
    this._fundsData.payments = this._fundsData.payments.filter(p => p.id !== paymentId);
    try {
      await this._fundsSave();
      this._toast('Payment deleted', 'success');
    } catch (e) {
      this._toast('Error deleting: ' + (e.message || ''), 'error');
      return;
    }
    this._renderFunds();
  }

  async _fundsSubmitReceipt() {
    const user   = this.auth?.currentUser;
    const member = document.getElementById('mfsub-member').value.trim();
    const email  = document.getElementById('mfsub-email').value.trim() || user?.email || null;
    const hhId   = document.getElementById('mfsub-household').value;
    const amount = parseFloat(document.getElementById('mfsub-amount').value);
    const date   = document.getElementById('mfsub-date').value;
    const txn    = document.getElementById('mfsub-txn').value.trim();
    const note   = document.getElementById('mfsub-note').value.trim();
    const weeks  = [...(this._fundsPicker?.selected || [])].sort();

    if (!member) { this._toast('Your name is required — please sign in', 'error'); return; }
    if (!hhId) { this._toast('Select the house you are paying for', 'error'); return; }
    if (!amount || amount <= 0) { this._toast('Enter a valid amount', 'error'); return; }
    if (amount > 1000000) { this._toast('The amount is too large', 'error'); return; }
    if (!date) { this._toast('Receipt date is required', 'error'); return; }
    if (!txn) { this._toast('UTR / Transaction ID is required', 'error'); return; }
    if (this._fundsCost(weeks) > amount) { this._toast('Amount does not cover the selected weeks', 'error'); return; }

    const btn = document.getElementById('btn-mfsub-submit');
    if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; }

    try {
      if (!this._fundsLive) throw new Error('Firebase not available');
      await this._fundsLive.submitPayment({
        household:     hhId,
        member,
        memberEmail:   email,
        amount,
        date,
        transactionId: txn,
        note:          note || null,
        weeks,
        submittedAt:   new Date().toISOString(),
        submittedBy:   user?.email || 'unknown',
      });
      this._closeModal('modal-funds-submit');
      this._toast('Receipt submitted — awaiting cashier approval', 'success');
    } catch (e) {
      this._toast('Could not submit receipt: ' + (e.message || 'error'), 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Submit for Approval'; }
    }
  }

  async _fundsApprove(pendingId) {
    const item = this._fundsPending.find(p => p.id === pendingId);
    if (!item) return;

    const btn = document.querySelector(`.btn-funds-approve[data-id="${pendingId}"]`);
    if (btn) { btn.disabled = true; btn.textContent = 'Approving…'; }

    // The payment's id comes from the receipt, so approving it twice can't record it twice
    const paymentId = `r_${pendingId}`;
    if (this._fundsData.payments.some(p => p.id === paymentId)) {
      await this._fundsLive.removePending(pendingId).catch(() => {});
      this._toast('This receipt was already approved');
      return;
    }

    // Resolve the house (older submissions only carry a name/email)
    let hh = this._fundsHousehold(item.household) || this._fundsFindHousehold(item.member, item.memberEmail);
    if (!hh) {
      hh = { id: genId('hh'), name: item.member || item.memberEmail || 'Unknown', members: item.member ? [item.member] : [],
             emails: item.memberEmail ? [item.memberEmail] : [], since: this._fundsData.startWeek, until: null };
      this._fundsData.households.push(hh);
    }
    // Keep the member's chosen weeks that no other payment covers already and that the
    // amount pays for (a receipt can be sent without the form, which checks that),
    // then top up oldest-first to what the amount pays for.
    const covered = this._fundsCoverage(hh.id);
    let paid = Number(item.amount || 0);
    const weeks = [...(item.weeks || [])].sort()
      .filter(w => !covered.has(w) && (paid -= this._fundsRateFor(w)) >= 0);
    if (!Array.isArray(item.weeks) || weeks.length < (item.weeks || []).length) {
      let left = Number(item.amount || 0) - this._fundsCost(weeks);
      for (const w of this._fundsSuggestWeeks(hh.id, 520)) {
        if (weeks.includes(w)) continue;
        if ((left -= this._fundsRateFor(w)) < 0) break;
        weeks.push(w);
      }
    }

    const user = this.auth?.currentUser;
    const payment = {
      id:            paymentId,
      household:     hh.id,
      member:        item.member,
      memberEmail:   item.memberEmail || null,
      amount:        item.amount,
      date:          item.date || null,
      transactionId: item.transactionId || null,
      note:          item.note || null,
      weeks:         weeks.sort(),
      recordedAt:    item.submittedAt || new Date().toISOString(),
      recordedBy:    item.submittedBy || 'member',
      approvedAt:    new Date().toISOString(),
      approvedBy:    user?.email || 'cashier',
    };

    try {
      await this._fundsAddPayment(payment, { receipt: pendingId });
      this._toast('Payment approved and recorded', 'success');
    } catch (e) {
      this._toast('Error approving payment: ' + (e.message || ''), 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Approve ✓'; }
    }
  }

  async _fundsReject(pendingId) {
    const item = this._fundsPending.find(p => p.id === pendingId);
    if (!item) return;
    const ok = await this._confirm(
      'Reject submission',
      `Reject the ₹${item.amount} submission from ${item.member || item.memberEmail}?`,
      'Reject',
      { danger: true }
    );
    if (!ok) return;
    try {
      await this._fundsLive?.removePending(pendingId);
      this._toast('Submission rejected', '');
    } catch (e) {
      this._toast('Error: ' + (e.message || ''), 'error');
    }
  }

  async _fundsAddPayment(payment, { receipt = null } = {}) {
    this._fundsData.payments = [...(this._fundsData.payments || []), payment];
    await this._fundsSave({ receipt });
    this._toast('Payment recorded', 'success');
    this._renderFunds();
  }

  async _fundsSaveSettings() {
    const rate  = parseInt(document.getElementById('mfsettings-rate').value, 10);
    const start = document.getElementById('mfsettings-start').value;
    const newRate  = rate !== this._fundsRate();
    const rateFrom = document.getElementById('mfsettings-rate-from').value;
    if (!rate || rate <= 0) { this._toast('Enter a valid weekly amount', 'error'); return; }
    if (newRate && !rateFrom) { this._toast('Choose when the new weekly amount starts', 'error'); return; }
    if (!start) { this._toast('Collection start date is required', 'error'); return; }
    if (!this._fundsData) return;

    const households = [];
    const merges = new Map();   // merged-away house id → target id
    const names = new Set();
    const splitList = v => v.split(',').map(x => x.trim()).filter(Boolean);
    for (const row of document.querySelectorAll('#mfsettings-houses .funds-house-row')) {
      const name = row.querySelector('.fh-name').value.trim();
      if (!name) continue;
      const mergeInto = row.querySelector('.fh-merge')?.value;
      if (mergeInto) merges.set(row.dataset.id, mergeInto);
      const key = name.toLowerCase();
      if (!mergeInto && names.has(key)) { this._toast(`Duplicate house name: ${name}`, 'error'); return; }
      if (!mergeInto) names.add(key);
      const until = row.querySelector('.fh-until').value || null;
      const since = row.querySelector('.fh-since').value || start;
      if (until && until < since) { this._toast(`${name}: "Until" is before "From"`, 'error'); return; }
      households.push({
        id:     row.dataset.id || genId('hh'),
        name,
        members: splitList(row.querySelector('.fh-members').value),
        emails:  splitList(row.querySelector('.fh-emails').value.toLowerCase()),
        since,
        until,
      });
    }

    // Merge houses: follow chains (A→B→C), refuse cycles, fold payers/emails/dates into the target
    const finalTarget = id => {
      const seen = new Set();
      while (merges.has(id)) { if (seen.has(id)) return null; seen.add(id); id = merges.get(id); }
      return id;
    };
    const byId = new Map(households.map(h => [h.id, h]));
    const reassign = new Map();
    for (const [from] of merges) {
      const to = finalTarget(from);
      if (!to || !byId.has(to)) { this._toast('Houses can\'t be merged into each other in a loop', 'error'); return; }
      const src = byId.get(from), dst = byId.get(to);
      dst.members = [...new Set([...dst.members, ...src.members])];
      dst.emails  = [...new Set([...dst.emails, ...src.emails])];
      if (src.since < dst.since) dst.since = src.since;
      reassign.set(from, to);
    }
    const mergedHouses = households.filter(h => !merges.has(h.id));
    const kept = new Set(mergedHouses.map(h => h.id));
    const orphaned = (this._fundsData.payments || []).filter(p => !kept.has(reassign.get(p.household) || p.household));
    if (orphaned.length) {
      const orphanNames = [...new Set(orphaned.map(p => this._fundsHousehold(p.household)?.name || p.member))].join(', ');
      this._toast(`Can't remove ${orphanNames} — they have payments. Set an "Until" date instead.`, 'error');
      return;
    }

    if (merges.size) {
      const list = [...merges.keys()].map(id => `${byId.get(id).name} → ${byId.get(finalTarget(id)).name}`).join(', ');
      const ok = await this._confirm('Merge houses',
        `Merge ${list}? Their payments move to the combined house; weeks paid twice are shifted to the next unpaid weeks.`, 'Merge');
      if (!ok) return;
    }

    if (newRate) {
      const from  = this._fundsWeekKey(rateFrom);
      const rates = { ...(this._fundsData.rates || { [this._fundsData.startWeek]: this._fundsRate() }) };
      for (const w of Object.keys(rates)) if (w >= from) delete rates[w];
      Object.assign(this._fundsData, { rate, rates: { ...rates, [from]: rate } });
    }
    Object.assign(this._fundsData, { startWeek: this._fundsWeekKey(start), households: mergedHouses });
    for (const p of this._fundsData.payments || []) if (reassign.has(p.household)) p.household = reassign.get(p.household);
    for (const id of new Set(reassign.values())) this._fundsResolveOverlaps(id);

    try {
      await this._fundsSave();
      this._toast('Funds settings saved', 'success');
    } catch (e) {
      this._toast('Error saving: ' + (e.message || ''), 'error');
      return;
    }
    this._closeModal('modal-funds-settings');
    this._renderFunds();
  }

  _bindFunds() {
    // Payment record modal (cashier)
    document.getElementById('mfpay-close')?.addEventListener('click', () => this._closeModal('modal-funds-pay'));
    document.getElementById('btn-mfpay-cancel')?.addEventListener('click', () => this._closeModal('modal-funds-pay'));
    document.getElementById('modal-funds-pay')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-funds-pay')) this._closeModal('modal-funds-pay');
    });
    document.getElementById('btn-mfpay-submit')?.addEventListener('click', () => this._fundsCashierRecord());

    // Submit receipt modal (member)
    document.getElementById('mfsub-close')?.addEventListener('click', () => this._closeModal('modal-funds-submit'));
    document.getElementById('btn-mfsub-cancel')?.addEventListener('click', () => this._closeModal('modal-funds-submit'));
    document.getElementById('modal-funds-submit')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-funds-submit')) this._closeModal('modal-funds-submit');
    });
    document.getElementById('btn-mfsub-submit')?.addEventListener('click', () => this._fundsSubmitReceipt());

    // Settings modal
    document.getElementById('mfsettings-close')?.addEventListener('click', () => this._closeModal('modal-funds-settings'));
    document.getElementById('btn-mfsettings-cancel')?.addEventListener('click', () => this._closeModal('modal-funds-settings'));
    document.getElementById('modal-funds-settings')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-funds-settings')) this._closeModal('modal-funds-settings');
    });
    document.getElementById('btn-mfsettings-save')?.addEventListener('click', () => this._fundsSaveSettings());
    // A new amount needs a starting week, so earlier weeks keep theirs
    document.getElementById('mfsettings-rate')?.addEventListener('input', e =>
      document.getElementById('mfsettings-rate-from-row').classList.toggle('hidden', Number(e.target.value) === this._fundsRate()));
    document.getElementById('btn-mfsettings-add-house')?.addEventListener('click', () => {
      const box = document.getElementById('mfsettings-houses');
      box.insertAdjacentHTML('beforeend', this._fundsHouseRowHTML());
      box.lastElementChild?.querySelector('.fh-name')?.focus();
    });
    document.getElementById('mfsettings-houses')?.addEventListener('click', e => {
      e.target.closest('.fh-remove')?.closest('.funds-house-row')?.remove();
    });

    // Week pickers in the record / submit modals
    this._bindFundsPicker('mfpay');
    this._bindFundsPicker('mfsub');

    // Delegated click handler for all dynamic funds buttons (survives _renderFunds re-renders)
    document.getElementById('funds-content')?.addEventListener('click', e => {
      const approveBtn = e.target.closest('.btn-funds-approve');
      const rejectBtn  = e.target.closest('.btn-funds-reject');
      const editBtn    = e.target.closest('.btn-funds-edit');
      const deleteBtn  = e.target.closest('.btn-funds-delete');
      const cellBtn    = e.target.closest('.fg-cell[data-week]');
      if (cellBtn) this._fundsCellClick(cellBtn);
      if (approveBtn) this._fundsApprove(approveBtn.dataset.id);
      if (rejectBtn)  this._fundsReject(rejectBtn.dataset.id);
      if (editBtn) {
        const payment = (this._fundsData?.payments || []).find(p => p.id === editBtn.dataset.id);
        if (payment) this._openFundsPayModal({ payment });
      }
      if (deleteBtn) this._fundsDeletePayment(deleteBtn.dataset.id);
    });
  }
}

// Funds: what each house owes, payments, receipts and settings.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { todayISO, escHtml } from '../store.js?v=20261230.4';
import { FundsLive } from '../funds-live.js?v=20261230.4';
import { ICONS } from './shared.js?v=20261230.4';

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

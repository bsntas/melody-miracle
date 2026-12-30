// Funds: recording payments, submitting and approving receipts, and the settings.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { genId, todayISO, escHtml } from '../store.js?v=20261230.4';
import { ICONS } from './shared.js?v=20261230.4';

export class FundsFormsPart {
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
}

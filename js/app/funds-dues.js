// Funds: weeks, houses, and what each house owes and has paid.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { genId, todayISO } from '../store.js?v=20261230.4';

export class FundsDuesPart {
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
}

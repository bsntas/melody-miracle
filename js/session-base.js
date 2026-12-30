// ─── SessionBase ─────────────────────────────────────────────────────────────
// What SessionStore (this device) and GitHubStore (synced) share: finding a session,
// the draft, and the statistics. Each fills `_sessions` its own way.

import { entrySingers, scoped, splitDeities } from './session-sync.js?v=20261230.2';

const DRAFT_KEY = 'bm-draft-session';

// Local YYYY-MM-DD — avoids UTC-offset shifting dates in toISOString() for
// users in UTC+ timezones (e.g. IST) where local midnight is the previous UTC day.
export function localDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export class SessionBase {
  _sessions = [];

  // The app points this at the catalog (titleOf = id → current title), so
  // stats show a retitled bhajan's new title rather than the one saved with the entry
  _title(e) {
    return this.titleOf?.(e.bhajan_id) || e.bhajan_title;
  }

  all() { return [...this._sessions].sort((a, b) => b.date.localeCompare(a.date)); }

  get(id) { return this._sessions.find(s => s.id === id) || null; }

  onDate(date) { return this._sessions.find(s => s.date === date) || null; }

  // Draft: in-progress session so host can recover on refresh
  saveDraft(session) {
    try { localStorage.setItem(scoped(DRAFT_KEY), JSON.stringify(session)); } catch {}
  }

  getDraft() {
    try {
      const raw = localStorage.getItem(scoped(DRAFT_KEY));
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  clearDraft() {
    try { localStorage.removeItem(scoped(DRAFT_KEY)); } catch {}
  }

  // ── Statistics ─────────────────────────────────────────────────────────────

  stats() {
    const sessions = this._sessions;
    const total = sessions.length;

    const allBhajans = sessions.flatMap(s => s.bhajans || []);
    const totalBhajans = allBhajans.length;

    const singers = new Set(sessions.flatMap(s => s.singers || []));

    const now = new Date();
    const monthStart = localDate(new Date(now.getFullYear(), now.getMonth(), 1));
    const thisMonth = sessions.filter(s => s.date >= monthStart).length;

    return { total, totalBhajans, singers: singers.size, thisMonth };
  }

  bhajanSungCounts() {
    const counts = {};
    for (const s of this._sessions)
      for (const e of (s.bhajans || []))
        if (e.bhajan_id) counts[e.bhajan_id] = (counts[e.bhajan_id] || 0) + 1;
    return counts;
  }

  bhajanHistory(bhajanId) {
    const rows = [];
    for (const s of [...this._sessions].sort((a, b) => b.date.localeCompare(a.date))) {
      for (const e of (s.bhajans || [])) {
        if (e.bhajan_id === bhajanId) {
          rows.push({
            date: s.date,
            sessionLabel: s.label || '',
            singer: e.singers?.join(' · ') || e.singer || '',
            pitch_indian: e.pitch_indian || '',
            pitch_western: e.pitch_western || '',
          });
        }
      }
    }
    return rows;
  }

  deityDistribution(fromDate = null) {
    const counts = {};
    for (const s of this._sessions) {
      if (fromDate && s.date < fromDate) continue;
      for (const e of (s.bhajans || [])) {
        for (const d of splitDeities(e.bhajan_deity)) counts[d] = (counts[d] || 0) + 1;
      }
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }));
  }

  activityByWeek(n = 16) {
    // Use ISO weeks (Mon–Sun) so Saturday and Sunday of the same weekend
    // always fall in the same bar.
    // Use local date components (not toISOString) to avoid UTC offset shifting
    // week boundaries by one day for users in IST and other UTC+ timezones.
    const now = new Date();
    const dow = now.getDay(); // 0=Sun … 6=Sat
    const thisMonday = new Date(now);
    thisMonday.setDate(now.getDate() + (dow === 0 ? -6 : 1 - dow));
    thisMonday.setHours(0, 0, 0, 0);

    const fmt = d => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    const weeks = [];
    for (let i = n - 1; i >= 0; i--) {
      const monday = new Date(thisMonday);
      monday.setDate(thisMonday.getDate() - i * 7);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      const startKey = localDate(monday);
      const endKey   = localDate(sunday);
      const month    = monday.toLocaleDateString('en-IN', { month: 'short' });
      weeks.push({ startKey, endKey, label: fmt(monday), month, count: 0 });
    }
    for (const s of this._sessions) {
      const w = weeks.find(w => s.date >= w.startKey && s.date <= w.endKey);
      if (w) w.count += (s.bhajans || []).length;
    }
    return weeks;
  }

  activityByMonth(n = 12) {
    const now = new Date();
    const months = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const y = d.getFullYear(), mo = d.getMonth();
      const startKey = `${y}-${String(mo + 1).padStart(2, '0')}-01`;
      const endKey = localDate(new Date(y, mo + 1, 0));
      const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
      const month = d.toLocaleDateString('en-IN', { month: 'short' });
      months.push({ startKey, endKey, label, month, count: 0 });
    }
    for (const s of this._sessions) {
      const m = months.find(m => s.date >= m.startKey && s.date <= m.endKey);
      if (m) m.count += (s.bhajans || []).length;
    }
    return months;
  }

  // Everything: the last 12 months, or back to the first session. By year once that is
  // over two years. `mark` is the label under a bar where there is no room for each.
  activityAll() {
    const first = this._sessions.map(s => s.date).filter(d => /^\d{4}-\d\d/.test(d)).sort()[0];
    const now = new Date();
    const from = first ? Number(first.slice(0, 4)) : now.getFullYear();
    const n = first ? (now.getFullYear() - from) * 12 + now.getMonth() + 2 - Number(first.slice(5, 7)) : 0;
    if (n <= 12) return this.activityByMonth(12);
    if (n <= 24) {
      return this.activityByMonth(n).map((m, i, all) => {
        const january = x => x?.startKey.slice(5, 7) === '01';
        const show = january(m) || (i === 0 && !january(all[1]) && !january(all[2]));
        return { ...m, mark: show ? m.startKey.slice(0, 4) : '' };
      });
    }
    const years = [];
    for (let y = from; y <= now.getFullYear(); y++) years.push({ label: `${y}`, mark: `${y}`, count: 0 });
    for (const s of this._sessions) {
      const y = years[Number(s.date?.slice(0, 4)) - from];
      if (y) y.count += (s.bhajans || []).length;
    }
    return years;
  }

  singerHistory(name) {
    const hasSinger = e => entrySingers(e).includes(name);
    const sessions = this._sessions
      .filter(s => (s.bhajans || []).some(hasSinger))
      .sort((a, b) => b.date.localeCompare(a.date));

    const bhajans = sessions.flatMap(s =>
      (s.bhajans || [])
        .filter(hasSinger)
        .map(e => ({ ...e, sessionDate: s.date, sessionLabel: s.label }))
    );

    const pitchCounts = {};
    for (const e of bhajans) {
      if (e.pitch) pitchCounts[e.pitch] = (pitchCounts[e.pitch] || 0) + 1;
    }
    const usualPitch = Object.entries(pitchCounts).sort((a, b) => b[1] - a[1])[0]?.[0];

    const bhajansById = {};
    for (const e of bhajans) {
      if (!bhajansById[e.bhajan_id]) {
        bhajansById[e.bhajan_id] = { id: e.bhajan_id, title: this._title(e), count: 0, lastPitch: e.pitch };
      }
      bhajansById[e.bhajan_id].count++;
    }
    const uniqueBhajans = Object.values(bhajansById).sort((a, b) => b.count - a.count);

    return { sessions, bhajans, usualPitch, uniqueBhajans };
  }

  // Return the pitch a given singer most commonly uses (from all history)
  singerUsualPitch(singerName) {
    const counts = {};
    for (const s of this._sessions)
      for (const e of (s.bhajans || []))
        if (entrySingers(e).includes(singerName) && e.pitch)
          counts[e.pitch] = (counts[e.pitch] || 0) + 1;
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }

  // Return pitch a singer used for a specific bhajan
  singerBhajanPitch(singerName, bhajanId) {
    for (const s of this.all()) { // newest first: the pitch they last used
      const e = (s.bhajans || []).find(e =>
        entrySingers(e).includes(singerName) && e.bhajan_id === bhajanId);
      if (e?.pitch) return e.pitch;
    }
    return null;
  }

  allSingerNames() {
    const names = new Set();
    for (const s of this._sessions)
      (s.bhajans || []).forEach(e =>
        entrySingers(e).forEach(n => names.add(n)));
    return [...names].sort();
  }

  allSingersWithStats(fromDate = null) {
    const singers = {};
    for (const s of this._sessions) {
      if (fromDate && s.date < fromDate) continue;
      for (const e of (s.bhajans || []))
        for (const name of entrySingers(e)) {
          if (!singers[name]) singers[name] = { name, _sess: new Set(), bhajans: 0, deities: {}, pitches: {} };
          singers[name]._sess.add(s.id);
          singers[name].bhajans++;
          if (e.bhajan_deity)
            splitDeities(e.bhajan_deity)
              .forEach(d => { singers[name].deities[d] = (singers[name].deities[d] || 0) + 1; });
          if (e.pitch) singers[name].pitches[e.pitch] = (singers[name].pitches[e.pitch] || 0) + 1;
        }
    }
    return Object.values(singers).map(s => ({
      name: s.name, sessionCount: s._sess.size, bhajanCount: s.bhajans,
      topDeity: Object.entries(s.deities).sort((a,b) => b[1]-a[1])[0]?.[0] || null,
      deities: s.deities,
      pitches: s.pitches,
      usualPitch: Object.entries(s.pitches).sort((a,b) => b[1]-a[1])[0]?.[0] || null,
    })).sort((a, b) => b.bhajanCount - a.bhajanCount);
  }

  singerDeityStats(name) {
    const counts = {};
    for (const s of this._sessions)
      for (const e of (s.bhajans || []))
        if (entrySingers(e).includes(name) && e.bhajan_deity)
          splitDeities(e.bhajan_deity)
            .forEach(d => { counts[d] = (counts[d] || 0) + 1; });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return Object.entries(counts).sort((a, b) => b[1] - a[1])
      .map(([deity, count]) => ({ deity, count, pct: total ? Math.round(count / total * 100) : 0 }));
  }

  coSingers(name) {
    const counts = {};
    for (const s of this._sessions)
      for (const e of (s.bhajans || [])) {
        const names = entrySingers(e);
        if (names.includes(name)) names.forEach(n => { if (n !== name) counts[n] = (counts[n] || 0) + 1; });
      }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([name, count]) => ({ name, count }));
  }

  topBhajansFrom(n = 5, fromDate = null) {
    const counts = {};
    for (const s of this._sessions) {
      if (fromDate && s.date < fromDate) continue;
      for (const e of (s.bhajans || [])) {
        if (!e.bhajan_id) continue;
        if (!counts[e.bhajan_id]) counts[e.bhajan_id] = { id: e.bhajan_id, title: this._title(e), count: 0 };
        counts[e.bhajan_id].count++;
      }
    }
    return Object.values(counts).sort((a, b) => b.count - a.count).slice(0, n);
  }

  topSingersFrom(n = 5, fromDate = null) {
    const counts = {};
    for (const s of this._sessions) {
      if (fromDate && s.date < fromDate) continue;
      for (const e of (s.bhajans || []))
        entrySingers(e).forEach(name => { counts[name] = (counts[name] || 0) + 1; });
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n)
      .map(([name, count]) => ({ name, count }));
  }
}

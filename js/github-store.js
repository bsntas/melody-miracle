// ─── GitHubStore ─────────────────────────────────────────────────────────────
// Stores bhajan sessions as data/sessions.json committed directly to the
// melody-miracle repo on the main branch via the GitHub Contents API.
//
// Design:
//   - localStorage is the immediate write-through cache (fast, offline)
//   - GitHub is the authoritative cross-device store
//   - Commits are debounced + serialised to avoid SHA conflicts
//   - On conflict: fetch latest → merge by session ID, keeping unsent edits
//     (session-sync.js) → retry

import { trackEdit, trackDeletes, markCommitted, mergeWithRemote, hasPending, isPending } from './session-sync.js?v=20261222.4';

function _localDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const OWNER         = 'bsntas';
const REPO          = 'melody-miracle';
const BRANCH        = 'main';
const SESSIONS_PATH = 'data/sessions.json';
const BHAJANS_PATH  = 'data/bhajans.json';
const FUNDS_PATH_GH = 'data/funds.json';
const SERIES_DIR    = 'data/series';
const API_BASE      = 'https://api.github.com';
const CACHE_KEY     = 'bm-sessions-v2';          // same key as SessionStore
const PAT_KEY       = 'bm-github-pat';
const SYNC_META_KEY = 'bm-sync-meta';

export class GitHubStore {
  // The app points this at the catalog (titleOf = id → current title), so
  // stats show a retitled bhajan's new title rather than the one saved with the entry
  _title(e) {
    return this.titleOf?.(e.bhajan_id) || e.bhajan_title;
  }

  constructor(pat) {
    this._pat          = pat;
    this._sessions     = this._loadCache();
    this._seriesFilter = null;
    this._sha           = null;   // SHA of data/sessions.json
    this._bhajansSha    = null;   // SHA of data/bhajans.json
    this._fundsSha      = null;   // SHA of data/funds.json
    this._seriesShas    = {};     // { seriesPath: sha } for per-series files
    this._seriesIndexSha = null;  // SHA of data/series.json
    this._dirtySeries  = new Set(); // series whose files need updating after next commit
    this._busy         = false;  // commit in-flight?
    this._dirty        = false;  // changed while commit was in-flight?
    this._commitTimer  = null;   // debounce timer for auto-commit
    this._pendingMsg   = null;   // commit message accumulated during debounce
    this.syncStatus    = 'idle'; // 'idle' | 'syncing' | 'ok' | 'error' | 'pending'
    this.onSyncChange  = null;   // (status, message?) => void
  }

  // ── Load ────────────────────────────────────────────────────────────────────

  async load() {
    this._setSync('syncing');
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 12000);
    try {
      const { sessions, sha } = await this._fetchFromGitHub(abort.signal);
      clearTimeout(timer);
      this._sha = sha;

      // Merge GitHub sessions with any local-only sessions
      const merged = this._mergeSessions(sessions, this._sessions);
      this._sessions = merged;
      this._saveCache();

      this._setSync('ok', `Synced ${new Date().toLocaleTimeString()}`);

      // If this device has sessions or edits that GitHub doesn't, push them up
      const remoteIds = new Set(sessions.map(s => s.id));
      const mergedIds = new Set(merged.map(s => s.id));
      const unsent = merged.filter(s => !remoteIds.has(s.id) || isPending(s.id));
      if (unsent.length || hasPending()) {
        for (const s of [...unsent, ...sessions.filter(s => !mergedIds.has(s.id))])
          if (s.series) this._dirtySeries.add(s.series);
        this._scheduleCommit(0, 'Sync local sessions to GitHub');
      }

      return merged;
    } catch (err) {
      clearTimeout(timer);
      if (err.name === 'AbortError') {
        this._setSync('error', 'Sync timed out — using local data');
        return this._sessions;
      }
      if (err.status === 404) {
        // sessions.json doesn't exist yet — start empty (or use local cache)
        this._sha = null;
        this._setSync('ok', 'No remote sessions yet');
        return this._sessions;
      }
      this._setSync('error', err.message || 'Sync failed');
      // Fall back to local cache
      return this._sessions;
    }
  }

  // ── CRUD ─────────────────────────────────────────────────────────────────────

  all()  { return [...this._sessions].sort((a, b) => b.date.localeCompare(a.date)); }
  get(id) { return this._sessions.find(s => s.id === id) || null; }

  // local:true → write to localStorage only; caller must call commitNow() or
  // syncPending() when ready. migration:true → a data backfill, not a user's edit.
  save(session, { local = false, migration = false } = {}) {
    const idx = this._sessions.findIndex(s => s.id === session.id);
    if (!migration) trackEdit(this._sessions[idx], session);
    if (idx >= 0) this._sessions[idx] = { ...session };
    else          this._sessions.push({ ...session });
    this._saveCache();
    if (session.series) this._dirtySeries.add(session.series);
    if (local) { this._setSync('pending'); } else { this._scheduleCommit(30000); }
  }

  delete(id) {
    const session = this._sessions.find(s => s.id === id);
    this._sessions = this._sessions.filter(s => s.id !== id);
    if (session) trackDeletes([session]);
    this._saveCache();
    if (session?.series) this._dirtySeries.add(session.series);
    this._scheduleCommit(0);  // immediate — user explicitly confirmed
  }

  // Delete all sessions for a series and sync to GitHub.
  async deleteSeries(series) {
    clearTimeout(this._commitTimer);
    this._commitTimer = null;
    this._busy = false;

    const hadSessions = this._sessions.some(s => s.series === series);
    trackDeletes(this._sessions.filter(s => s.series === series));
    this._sessions = this._sessions.filter(s => s.series !== series);
    if (this._knownSeries) this._knownSeries.delete(series);
    this._saveCache();

    this._setSync('syncing');
    try {
      const ops = [this._deleteSeriesFile(series), this._commitSeriesIndex()];
      if (hadSessions) ops.unshift(this._commitToGitHub(`Delete series "${series}"`));
      await Promise.all(ops);
      this._setSync('ok', `Synced ${new Date().toLocaleTimeString()}`);
    } catch (e) {
      this._setSync('error', e.message || 'Sync failed');
      throw e;
    }
  }

  // Force an immediate GitHub commit (cancels any pending debounce timer).
  commitNow(msg) {
    clearTimeout(this._commitTimer);
    this._commitTimer = null;
    this._runCommit(msg);
  }

  // Upload edits and deletions GitHub doesn't have yet, if any. Returns whether there were some.
  syncPending(msg) {
    if (!hasPending()) {
      if (this.syncStatus === 'pending' && !this._commitTimer) this._setSync('ok');
      return false;
    }
    this.commitNow(msg);
    return true;
  }

  // Draft (session in progress) — local only, no commit needed
  saveDraft(s)  { try { localStorage.setItem('bm-draft-session', JSON.stringify(s)); } catch {} }
  getDraft()    { try { return JSON.parse(localStorage.getItem('bm-draft-session')); } catch { return null; } }
  clearDraft()  { try { localStorage.removeItem('bm-draft-session'); } catch {} }

  // ── Analytics (identical to SessionStore) ────────────────────────────────────

  stats() {
    const sessions      = this._activeSessions;
    const total         = sessions.length;
    const allBhajans    = sessions.flatMap(s => s.bhajans || []);
    const totalBhajans  = allBhajans.length;
    const singers       = new Set(sessions.flatMap(s => s.singers || []));
    const now           = new Date();
    const monthStart    = _localDate(new Date(now.getFullYear(), now.getMonth(), 1));
    const thisMonth     = sessions.filter(s => s.date >= monthStart).length;
    return { total, totalBhajans, singers: singers.size, thisMonth };
  }

  topBhajans(n = 10) {
    const counts = {}; const titles = {};
    for (const s of this._activeSessions)
      for (const e of (s.bhajans || [])) {
        counts[e.bhajan_id] = (counts[e.bhajan_id] || 0) + 1;
        titles[e.bhajan_id] = this._title(e);
      }
    return Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,n)
      .map(([id,count])=>({ id, title: titles[id], count }));
  }

  bhajanSungCounts() {
    const counts = {};
    for (const s of this._activeSessions)
      for (const e of (s.bhajans || []))
        if (e.bhajan_id) counts[e.bhajan_id] = (counts[e.bhajan_id] || 0) + 1;
    return counts;
  }

  bhajanHistory(bhajanId) {
    const rows = [];
    for (const s of [...this._activeSessions].sort((a,b) => b.date.localeCompare(a.date))) {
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

  topSingers(n = 10) {
    const counts = {};
    for (const s of this._activeSessions)
      for (const e of (s.bhajans || []))
        for (const name of (e.singers || (e.singer ? [e.singer] : [])))
          counts[name] = (counts[name] || 0) + 1;
    return Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,n)
      .map(([name,count])=>({ name, count }));
  }

  deityDistribution() {
    const counts = {};
    for (const s of this._activeSessions)
      for (const e of (s.bhajans || []))
        if (e.bhajan_deity)
          e.bhajan_deity.split(/[,/]/).map(d=>d.trim()).filter(Boolean)
            .forEach(d => { counts[d] = (counts[d]||0)+1; });
    return Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,8)
      .map(([name,count])=>({ name, count }));
  }

  activityLast30Days() {
    const days = {};
    const now = new Date();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now); d.setDate(d.getDate()-i);
      days[_localDate(d)] = 0;
    }
    for (const s of this._activeSessions)
      if (days[s.date] !== undefined) days[s.date]++;
    return Object.entries(days).map(([date,count])=>({ date, count }));
  }

  activityByWeek(n = 16) {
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
      const startKey = _localDate(monday);
      const endKey   = _localDate(sunday);
      const month    = monday.toLocaleDateString('en-IN', { month: 'short' });
      weeks.push({ startKey, endKey, label: fmt(monday), month, count: 0 });
    }
    for (const s of this._activeSessions) {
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
      const endKey = _localDate(new Date(y, mo + 1, 0));
      const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
      const month = d.toLocaleDateString('en-IN', { month: 'short' });
      months.push({ startKey, endKey, label, month, count: 0 });
    }
    for (const s of this._activeSessions) {
      const m = months.find(m => s.date >= m.startKey && s.date <= m.endKey);
      if (m) m.count += (s.bhajans || []).length;
    }
    return months;
  }

  singerHistory(name) {
    const hasSinger = e => (e.singers || (e.singer ? [e.singer] : [])).includes(name);
    const sessions = this._activeSessions
      .filter(s => (s.bhajans||[]).some(hasSinger))
      .sort((a,b)=>b.date.localeCompare(a.date));
    const bhajans = sessions.flatMap(s =>
      (s.bhajans||[]).filter(hasSinger)
        .map(e=>({ ...e, sessionDate: s.date, sessionLabel: s.label })));
    const pitchCounts = {};
    for (const e of bhajans) if (e.pitch) pitchCounts[e.pitch]=(pitchCounts[e.pitch]||0)+1;
    const usualPitch = Object.entries(pitchCounts).sort((a,b)=>b[1]-a[1])[0]?.[0];
    const bhajansById = {};
    for (const e of bhajans) {
      if (!bhajansById[e.bhajan_id])
        bhajansById[e.bhajan_id]={ id:e.bhajan_id, title: this._title(e), count:0, lastPitch:e.pitch };
      bhajansById[e.bhajan_id].count++;
    }
    return { sessions, bhajans, usualPitch, uniqueBhajans: Object.values(bhajansById).sort((a,b)=>b.count-a.count) };
  }

  singerUsualPitch(name) {
    const counts = {};
    for (const s of this._activeSessions)
      for (const e of (s.bhajans||[]))
        if ((e.singers || (e.singer ? [e.singer] : [])).includes(name) && e.pitch)
          counts[e.pitch]=(counts[e.pitch]||0)+1;
    return Object.entries(counts).sort((a,b)=>b[1]-a[1])[0]?.[0]||null;
  }

  singerBhajanPitch(name, bhajanId) {
    for (const s of [...this._activeSessions].reverse()) {
      const e = (s.bhajans||[]).find(e=>
        (e.singers || (e.singer ? [e.singer] : [])).includes(name) && e.bhajan_id===bhajanId);
      if (e?.pitch) return e.pitch;
    }
    return null;
  }

  allSingerNames() {
    const names = new Set();
    for (const s of this._activeSessions)
      (s.bhajans||[]).forEach(e =>
        (e.singers || (e.singer ? [e.singer] : [])).forEach(n => names.add(n)));
    return [...names].sort();
  }

  allSingersWithStats(fromDate = null) {
    const singers = {};
    for (const s of this._activeSessions) {
      if (fromDate && s.date < fromDate) continue;
      for (const e of (s.bhajans || []))
        for (const name of (e.singers || (e.singer ? [e.singer] : []))) {
          if (!singers[name]) singers[name] = { name, _sess: new Set(), bhajans: 0, deities: {}, pitches: {} };
          singers[name]._sess.add(s.id);
          singers[name].bhajans++;
          if (e.bhajan_deity)
            e.bhajan_deity.split(/[,/]/).map(d => d.trim()).filter(Boolean)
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
    for (const s of this._activeSessions)
      for (const e of (s.bhajans || []))
        if ((e.singers || (e.singer ? [e.singer] : [])).includes(name) && e.bhajan_deity)
          e.bhajan_deity.split(/[,/]/).map(d => d.trim()).filter(Boolean)
            .forEach(d => { counts[d] = (counts[d] || 0) + 1; });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return Object.entries(counts).sort((a, b) => b[1] - a[1])
      .map(([deity, count]) => ({ deity, count, pct: total ? Math.round(count / total * 100) : 0 }));
  }

  coSingers(name) {
    const counts = {};
    for (const s of this._activeSessions)
      for (const e of (s.bhajans || [])) {
        const names = e.singers || (e.singer ? [e.singer] : []);
        if (names.includes(name)) names.forEach(n => { if (n !== name) counts[n] = (counts[n] || 0) + 1; });
      }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([name, count]) => ({ name, count }));
  }

  topBhajansFrom(n = 5, fromDate = null) {
    const counts = {};
    for (const s of this._activeSessions) {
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
    for (const s of this._activeSessions) {
      if (fromDate && s.date < fromDate) continue;
      for (const e of (s.bhajans || []))
        (e.singers || (e.singer ? [e.singer] : [])).forEach(name => { counts[name] = (counts[name] || 0) + 1; });
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n)
      .map(([name, count]) => ({ name, count }));
  }

  knownSeries() {
    const s = new Set();
    for (const sess of this._sessions) if (sess.series) s.add(sess.series);
    return [...s].sort();
  }

  setSeriesFilter(series) { this._seriesFilter = series || null; }

  get _activeSessions() {
    if (!this._seriesFilter) return this._sessions;
    return this._sessions.filter(s => s.series === this._seriesFilter);
  }

  activeAll() {
    return [...this._activeSessions].sort((a, b) => b.date.localeCompare(a.date));
  }

  // ── GitHub API ────────────────────────────────────────────────────────────────

  async _fetchFromGitHub(signal) {
    const res = await this._api('GET', `/repos/${OWNER}/${REPO}/contents/${SESSIONS_PATH}?ref=${BRANCH}`, null, signal, 'no-store');
    if (res.status === 404) { const e = new Error('Not found'); e.status = 404; throw e; }
    if (!res.ok) throw new Error(`GitHub API error: ${res.status}`);
    const data = await res.json();
    const content = JSON.parse(decodeURIComponent(escape(atob(data.content.replace(/\n/g,'')))));
    return { sessions: content, sha: data.sha };
  }

  async _commitToGitHub(message = 'Update bhajan sessions') {
    const json = JSON.stringify(this._sessions, null, 2);
    const content = btoa(unescape(encodeURIComponent(json)));
    const body = { message: `${message} [${new Date().toISOString().slice(0,10)}]`, content, branch: BRANCH };
    if (this._sha) body.sha = this._sha;

    const res = await this._api('PUT', `/repos/${OWNER}/${REPO}/contents/${SESSIONS_PATH}`, body);

    // 422 without a SHA: the first load failed (e.g. offline), so we never got one
    if (res.status === 409 || (res.status === 422 && !this._sha)) {
      // Conflict: another device committed first. Fetch latest, merge, retry.
      const { sessions: remote, sha } = await this._fetchFromGitHub();
      this._sha = sha;
      this._sessions = this._mergeSessions(remote, this._sessions);
      this._saveCache();
      return this._commitToGitHub('Merge and update bhajan sessions');
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `GitHub write error: ${res.status}`);
    }

    const data = await res.json();
    this._sha = data.content?.sha;
    markCommitted(JSON.parse(json), this._sessions);
    // Record last sync time
    try { localStorage.setItem(SYNC_META_KEY, JSON.stringify({ ts: Date.now() })); } catch {}
  }

  // Debounced commit scheduler. delay=0 commits immediately.
  _scheduleCommit(delay, msg) {
    if (msg) this._pendingMsg = msg;
    clearTimeout(this._commitTimer);
    this._commitTimer = null;
    if (delay === 0) {
      this._runCommit();
    } else {
      this._commitTimer = setTimeout(() => { this._commitTimer = null; this._runCommit(); }, delay);
    }
  }

  _runCommit(msg) {
    const message = msg || this._pendingMsg || 'Update bhajan sessions';
    this._pendingMsg = null;
    if (this._busy) { this._dirty = true; return; }
    this._busy = true;
    this._dirty = false;
    const seriesSnapshot = new Set(this._dirtySeries);
    this._dirtySeries.clear();
    this._setSync('syncing');
    this._commitToGitHub(message)
      .then(() => {
        // Edits made while the commit was in flight are still to be uploaded
        if (hasPending()) this._setSync('pending');
        else this._setSync('ok', `Saved ${new Date().toLocaleTimeString()}`);
        this._busy = false;
        if (this._dirty) {
          this._dirty = false;
          this._scheduleCommit(30000);
        }
        // Write per-series files and update the series index (fire-and-forget)
        for (const series of seriesSnapshot) {
          this._commitSeriesFile(series).catch(() => {});
        }
        this._commitSeriesIndex().catch(() => {});
      })
      .catch(err => {
        this._busy = false;
        this._dirty = false;
        // Restore dirty series so they're retried on next commit
        for (const s of seriesSnapshot) this._dirtySeries.add(s);
        this._setSync('error', err.message || 'Sync failed');
      });
  }

  // ── Per-series files ──────────────────────────────────────────────────────────

  _slugify(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unnamed';
  }

  _seriesPath(series) {
    return `${SERIES_DIR}/${this._slugify(series)}.json`;
  }

  async _commitSeriesFile(series) {
    const sessions = this._sessions.filter(s => s.series === series);
    if (sessions.length === 0) {
      return this._deleteSeriesFile(series);
    }
    const path = this._seriesPath(series);
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(sessions, null, 2))));
    let sha = this._seriesShas[path] || null;

    // If we don't have the SHA, try to fetch it (file may already exist)
    if (!sha) {
      const r = await this._api('GET', `/repos/${OWNER}/${REPO}/contents/${path}?ref=${BRANCH}`);
      if (r.ok) { const d = await r.json(); sha = d.sha; this._seriesShas[path] = sha; }
    }

    const body = {
      message: `Update ${series} sessions [${new Date().toISOString().slice(0, 10)}]`,
      content,
      branch: BRANCH,
      ...(sha ? { sha } : {}),
    };
    const res = await this._api('PUT', `/repos/${OWNER}/${REPO}/contents/${path}`, body);
    if (res.status === 409) {
      // Conflict: re-fetch SHA and retry once
      const r = await this._api('GET', `/repos/${OWNER}/${REPO}/contents/${path}?ref=${BRANCH}`);
      if (r.ok) {
        const d = await r.json();
        this._seriesShas[path] = d.sha;
        return this._commitSeriesFile(series);
      }
    }
    if (res.ok) {
      const d = await res.json();
      this._seriesShas[path] = d.content?.sha;
    }
  }

  async _deleteSeriesFile(series) {
    const path = this._seriesPath(series);
    const sha = this._seriesShas[path] ||
      await this._api('GET', `/repos/${OWNER}/${REPO}/contents/${path}?ref=${BRANCH}`)
        .then(r => r.ok ? r.json().then(d => d.sha) : null).catch(() => null);
    if (!sha) return; // File doesn't exist
    await this._api('DELETE', `/repos/${OWNER}/${REPO}/contents/${path}`, {
      message: `Delete series "${series}" [${new Date().toISOString().slice(0, 10)}]`,
      sha,
      branch: BRANCH,
    });
    delete this._seriesShas[path];
  }

  // Add a series name immediately so observers can discover it within ~30 s via
  // the existing _loadOpenSessions() auto-refresh, even before any session is completed.
  addSeries(name) {
    if (!name) return;
    if (!this._knownSeries) this._knownSeries = new Set();
    this._knownSeries.add(name);
    this._commitSeriesIndex().catch(() => {});
  }

  // Keeps data/series.json in sync with all series present in this._sessions
  // plus any series added via addSeries() (newly created, not yet completed).
  async _commitSeriesIndex() {
    const allSeries = [...new Set([
      ...this._sessions.map(s => s.series).filter(Boolean),
      ...(this._knownSeries || []),
    ])].sort();
    const path = 'data/series.json';
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(allSeries, null, 2))));
    let sha = this._seriesIndexSha;

    if (!sha) {
      const r = await this._api('GET', `/repos/${OWNER}/${REPO}/contents/${path}?ref=${BRANCH}`);
      if (r.ok) { const d = await r.json(); sha = d.sha; this._seriesIndexSha = sha; }
    }

    const body = {
      message: `Update series index [${new Date().toISOString().slice(0, 10)}]`,
      content,
      branch: BRANCH,
      ...(sha ? { sha } : {}),
    };
    const res = await this._api('PUT', `/repos/${OWNER}/${REPO}/contents/${path}`, body);
    if (res.status === 409) {
      const r = await this._api('GET', `/repos/${OWNER}/${REPO}/contents/${path}?ref=${BRANCH}`);
      if (r.ok) {
        const d = await r.json();
        this._seriesIndexSha = d.sha;
        return this._commitSeriesIndex();
      }
    }
    if (res.ok) {
      const d = await res.json();
      this._seriesIndexSha = d.content?.sha;
    }
  }

  // Fetch the blob SHA for data/bhajans.json using the Git Trees API.
  // The Contents API GET fails for files >1 MB, so we walk the tree instead.
  async _fetchBhajansSha() {
    const refRes = await this._api('GET', `/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`);
    if (!refRes.ok) return null;
    const refData = await refRes.json();
    const commitSha = refData.object?.sha;
    if (!commitSha) return null;
    const treeRes = await this._api('GET', `/repos/${OWNER}/${REPO}/git/trees/${commitSha}?recursive=1`);
    if (!treeRes.ok) return null;
    const treeData = await treeRes.json();
    return (treeData.tree || []).find(e => e.path === BHAJANS_PATH)?.sha ?? null;
  }

  // Commit the full bhajan catalog to data/bhajans.json on the main branch.
  async commitBhajans(bhajans, message = 'Update bhajan catalog') {
    if (!this._bhajansSha) {
      this._bhajansSha = await this._fetchBhajansSha();
    }

    const content = btoa(unescape(encodeURIComponent(JSON.stringify(bhajans, null, 2))));
    const body = {
      message: `${message} [${new Date().toISOString().slice(0, 10)}]`,
      content,
      branch: BRANCH,
      ...(this._bhajansSha ? { sha: this._bhajansSha } : {}),
    };

    const res = await this._api('PUT', `/repos/${OWNER}/${REPO}/contents/${BHAJANS_PATH}`, body);

    if (res.status === 409 || res.status === 422) {
      // Conflict or SHA mismatch: re-fetch SHA and retry once
      this._bhajansSha = null;
      return this.commitBhajans(bhajans, message);
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `GitHub write error: ${res.status}`);
    }

    const data = await res.json();
    this._bhajansSha = data.content?.sha;
  }

  // ── Funds ─────────────────────────────────────────────────────────────────────

  async fetchFunds() {
    const res = await this._api('GET', `/repos/${OWNER}/${REPO}/contents/${FUNDS_PATH_GH}?ref=${BRANCH}`);
    if (res.status === 404) return { cashier: 'anishalingsey1994@gmail.com', payments: [] };
    if (!res.ok) throw new Error(`GitHub API error: ${res.status}`);
    const data = await res.json();
    this._fundsSha = data.sha;
    return JSON.parse(decodeURIComponent(escape(atob(data.content.replace(/\n/g, '')))));
  }

  async commitFunds(fundsData, message = 'Update funds', _retried = false) {
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(fundsData, null, 2))));
    const body = {
      message: `${message} [${new Date().toISOString().slice(0, 10)}]`,
      content,
      branch: BRANCH,
      ...(this._fundsSha ? { sha: this._fundsSha } : {}),
    };
    const res = await this._api('PUT', `/repos/${OWNER}/${REPO}/contents/${FUNDS_PATH_GH}`, body);
    if (res.status === 409 || res.status === 422) {
      if (_retried) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `GitHub conflict: ${res.status}`);
      }
      // Conflict: fetch the current remote state, merge our new payments on top, then retry once.
      // Without merging, a stale local fundsData would silently overwrite payments committed
      // from another device or tab since this session's last load.
      const r = await this._api('GET', `/repos/${OWNER}/${REPO}/contents/${FUNDS_PATH_GH}?ref=${BRANCH}`);
      if (r.ok) {
        const d = await r.json();
        this._fundsSha = d.sha;
        const remote = JSON.parse(decodeURIComponent(escape(atob(d.content.replace(/\n/g, '')))));
        const remoteIds = new Set((remote.payments || []).map(p => p.id));
        const newPayments = (fundsData.payments || []).filter(p => !remoteIds.has(p.id));
        fundsData.payments = [...(remote.payments || []), ...newPayments];
        fundsData.cashier  = remote.cashier;
      } else {
        this._fundsSha = null;
      }
      return this.commitFunds(fundsData, message, true);
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `GitHub write error: ${res.status}`);
    }
    const data = await res.json();
    this._fundsSha = data.content?.sha;
  }

  _api(method, path, body, signal, cache) {
    return fetch(`${API_BASE}${path}`, {
      method,
      signal,
      ...(cache ? { cache } : {}),
      headers: {
        'Authorization': `Bearer ${this._pat}`,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  // Merge two session arrays by ID — remote wins, with unsent local edits kept
  _mergeSessions(remote, local) { return mergeWithRemote(remote, local); }

  // ── Cache ─────────────────────────────────────────────────────────────────────

  _loadCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || []; } catch { return []; }
  }

  _saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(this._sessions)); } catch {}
  }

  _setSync(status, message) {
    this.syncStatus = status;
    this.onSyncChange?.(status, message);
  }

  // ── PAT helpers (static) ──────────────────────────────────────────────────────

  static getPat() {
    try { return localStorage.getItem(PAT_KEY) || ''; } catch { return ''; }
  }

  static setPat(pat) {
    try { localStorage.setItem(PAT_KEY, pat); } catch {}
  }

  static clearPat() {
    try { localStorage.removeItem(PAT_KEY); } catch {}
  }

  static lastSynced() {
    try {
      const m = JSON.parse(localStorage.getItem(SYNC_META_KEY));
      return m?.ts ? new Date(m.ts) : null;
    } catch { return null; }
  }

  // Test a PAT by fetching repo info
  static async testPat(pat) {
    const res = await fetch(`${API_BASE}/repos/${OWNER}/${REPO}`, {
      headers: {
        'Authorization': `Bearer ${pat}`,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      }
    });
    if (res.status === 401) throw new Error('Invalid token — check it and try again');
    if (res.status === 404) throw new Error('Repo not found or token lacks repo access');
    if (!res.ok) throw new Error(`GitHub error: ${res.status}`);
    const data = await res.json();
    if (!data.permissions?.push) throw new Error('Token needs write permission to this repo');
    return true;
  }
}

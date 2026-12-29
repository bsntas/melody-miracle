// ─── GitHubStore ─────────────────────────────────────────────────────────────
// Stores one series' sessions as data/series/<slug>.json, committed directly to
// the melody-miracle-data repo on the main branch via the GitHub Contents API. Each
// series has its own file, so groups never touch (or wait for) each other's.
// Also commits the bhajan catalog, which all series share.
//
// Design:
//   - localStorage is the immediate write-through cache (fast, offline)
//   - GitHub is the authoritative cross-device store
//   - Commits are debounced + serialised to avoid SHA conflicts
//   - On conflict: fetch latest → merge by session ID, keeping unsent edits
//     (session-sync.js) → retry

import { trackEdit, trackDeletes, markCommitted, mergeWithRemote, hasPending, isPending, withIds, scoped } from './session-sync.js?v=20261229.13';
import { SessionBase } from './session-base.js?v=20261229.13';
import { DATA_REPO, seriesPath, applyBhajanEdits, catalogText } from './store.js?v=20261229.13';

const APP_REPO      = 'bsntas/melody-miracle';   // the code: no token may reach it
const BRANCH        = 'main';
const BHAJANS_PATH  = 'data/bhajans.json';
const API_BASE      = 'https://api.github.com';
const CACHE_KEY     = 'bm-sessions-v2';          // same key as SessionStore
const PAT_KEY       = 'bm-github-pat';
const SYNC_META_KEY = 'bm-sync-meta';

export class GitHubStore extends SessionBase {
  constructor(pat, series) {
    super();
    this._pat          = pat;
    this.series        = series;                    // { id, name }
    this._path         = seriesPath(series);
    this._sessions     = this._loadCache();
    this._sha           = null;   // SHA of the series' file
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
    this.loadFailed = false; // this load didn't reach GitHub: what's here may be old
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
      const unsent = merged.filter(s => !remoteIds.has(s.id) || isPending(s.id));
      if (unsent.length || hasPending()) {
        this._scheduleCommit(0, 'Sync local sessions to GitHub');
      }

      return merged;
    } catch (err) {
      clearTimeout(timer);
      this.loadFailed = err.status !== 404;
      if (err.name === 'AbortError') {
        this._setSync('error', 'Sync timed out — using local data');
        return this._sessions;
      }
      if (err.status === 404) {
        // New series: the file is created by the first upload
        this._sha = null;
        this._setSync('ok', 'No remote sessions yet');
        if (hasPending()) this._scheduleCommit(0, 'Sync local sessions to GitHub');
        return this._sessions;
      }
      this._setSync('error', err.message || 'Sync failed');
      // Fall back to local cache
      return this._sessions;
    }
  }

  // ── CRUD ─────────────────────────────────────────────────────────────────────

  // local:true → write to localStorage only; caller must call commitNow() or
  // syncPending() when ready. migration:true → a data backfill, not a user's edit.
  save(session, { local = false, migration = false } = {}) {
    const idx = this._sessions.findIndex(s => s.id === session.id);
    if (!migration) trackEdit(this._sessions[idx], session);
    if (idx >= 0) this._sessions[idx] = { ...session };
    else          this._sessions.push({ ...session });
    this._saveCache();
    if (local) { this._setSync('pending'); } else { this._scheduleCommit(30000); }
  }

  delete(id) {
    const session = this._sessions.find(s => s.id === id);
    this._sessions = this._sessions.filter(s => s.id !== id);
    if (session) trackDeletes([session]);
    this._saveCache();
    this._scheduleCommit(0);  // immediate — user explicitly confirmed
  }

  // Delete the series' whole history file.
  async deleteAll() {
    clearTimeout(this._commitTimer);
    this._commitTimer = null;
    const res = await this._api('GET', `/repos/${DATA_REPO}/contents/${this._path}?ref=${BRANCH}`, null, undefined, 'no-store');
    if (res.status === 404) return; // never uploaded
    if (!res.ok) throw new Error(`GitHub API error: ${res.status}`);
    const { sha } = await res.json();
    const del = await this._api('DELETE', `/repos/${DATA_REPO}/contents/${this._path}`, {
      message: `Delete series "${this.series.name}" [${new Date().toISOString().slice(0, 10)}]`, sha, branch: BRANCH,
    });
    if (!del.ok) throw new Error(`GitHub write error: ${del.status}`);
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

  // Upload what's left and wait for it (within reason) before leaving the series
  async flush(ms = 8000) {
    this.syncPending();
    const until = Date.now() + ms;
    while (this._busy && Date.now() < until) await new Promise(r => setTimeout(r, 100));
  }

  // ── GitHub API ────────────────────────────────────────────────────────────────

  async _fetchFromGitHub(signal) {
    const res = await this._api('GET', `/repos/${DATA_REPO}/contents/${this._path}?ref=${BRANCH}`, null, signal, 'no-store');
    if (res.status === 404) { const e = new Error('Not found'); e.status = 404; throw e; }
    if (!res.ok) throw new Error(`GitHub API error: ${res.status}`);
    const data = await res.json();
    let content;
    if (data.content) content = JSON.parse(decodeURIComponent(escape(atob(data.content.replace(/\n/g,'')))));
    else { // over 1 MB: the Contents API leaves it out
      const blob = await this._api('GET', `/repos/${DATA_REPO}/git/blobs/${data.sha}`, null, signal, undefined, 'application/vnd.github.raw+json');
      if (!blob.ok) throw new Error(`GitHub API error: ${blob.status}`);
      content = await blob.json();
    }
    return { sessions: withIds(content, this.series.id), sha: data.sha };
  }

  async _commitToGitHub(message = 'Update bhajan sessions', attempt = 1) {
    // The series' name goes in the message, so the history shows whose change it was
    const json = JSON.stringify(this._sessions, null, 2);
    const content = btoa(unescape(encodeURIComponent(json)));
    const body = { message: `${message} (${this.series.name}) [${new Date().toISOString().slice(0,10)}]`, content, branch: BRANCH };
    if (this._sha) body.sha = this._sha;

    const res = await this._api('PUT', `/repos/${DATA_REPO}/contents/${this._path}`, body);

    // 422 without a SHA: the first load failed (e.g. offline), so we never got one
    // Given up after a few tries: the edits stay pending and go with the next upload
    if ((res.status === 409 || (res.status === 422 && !this._sha)) && attempt < 5) {
      if (attempt > 1) await new Promise(r => setTimeout(r, attempt * 500 * (0.5 + Math.random())));
      // Conflict: another device committed first. Fetch latest, merge, retry.
      const { sessions: remote, sha } = await this._fetchFromGitHub();
      this._sha = sha;
      this._sessions = this._mergeSessions(remote, this._sessions);
      this._saveCache();
      return this._commitToGitHub('Merge and update bhajan sessions', attempt + 1);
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
      })
      .catch(err => {
        this._busy = false;
        this._dirty = false;
        this._setSync('error', err.message || 'Sync failed');
      });
  }

  // ── Bhajan catalog (shared by all series) ───────────────────────────────────

  // Upload edits ({ id: { base, bhajan } }) to data/bhajans.json. They are merged into
  // the newest catalog on GitHub, never into this device's copy, which may be old. If
  // someone else commits in between, GitHub refuses the write and it starts over.
  // Resolves with what BhajanStore.markUploaded() needs, plus conflicts.
  async commitBhajans(edits, message = 'Update bhajan catalog') {
    for (let attempt = 1; ; attempt++) {
      const { list: latest, sha } = await this._fetchBhajans();
      const { list, changed, committed, conflicts } = applyBhajanEdits(latest, edits);
      if (!changed) return { list, committed, conflicts, sha: null, time: Date.now() };

      const res = await this._api('PUT', `/repos/${DATA_REPO}/contents/${BHAJANS_PATH}`, {
        message: `${message} [${new Date().toISOString().slice(0, 10)}]`,
        content: btoa(unescape(encodeURIComponent(catalogText(list)))),
        branch: BRANCH,
        sha,
      });
      if (res.ok) {
        const { commit } = await res.json();
        return { list, committed, conflicts, sha: commit?.sha, time: Date.parse(commit?.committer?.date) || Date.now() };
      }
      if ((res.status === 409 || res.status === 422) && attempt < 4) {
        await new Promise(r => setTimeout(r, attempt * 1000 * (0.5 + Math.random())));
        continue;
      }
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `GitHub write error: ${res.status}`);
    }
  }

  // The catalog as it is on GitHub now, with the SHA to write over. The Contents API
  // doesn't return files over 1 MB, so: the SHA from the folder, then that exact blob.
  async _fetchBhajans() {
    const dir = await this._api('GET', `/repos/${DATA_REPO}/contents/data?ref=${BRANCH}`, null, undefined, 'no-store');
    if (!dir.ok) throw new Error(`GitHub API error: ${dir.status}`);
    const sha = (await dir.json()).find(f => f.path === BHAJANS_PATH)?.sha;
    if (!sha) throw new Error('Bhajan catalog not found on GitHub');
    const blob = await this._api('GET', `/repos/${DATA_REPO}/git/blobs/${sha}`, null, undefined, undefined, 'application/vnd.github.raw+json');
    if (!blob.ok) throw new Error(`GitHub API error: ${blob.status}`);
    const list = await blob.json();
    if (!Array.isArray(list) || !list.length) throw new Error('Bhajan catalog on GitHub could not be read');
    return { list, sha };
  }

  _api(method, path, body, signal, cache, accept = 'application/vnd.github+json') {
    return fetch(`${API_BASE}${path}`, {
      method,
      signal,
      ...(cache ? { cache } : {}),
      headers: {
        'Authorization': `Bearer ${this._pat}`,
        'Accept': accept,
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
    try { return withIds(JSON.parse(localStorage.getItem(scoped(CACHE_KEY))) || [], this.series.id); } catch { return []; }
  }

  _saveCache() {
    try { localStorage.setItem(scoped(CACHE_KEY), JSON.stringify(this._sessions)); } catch {}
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

  // Can this token save the data, and nothing but the data? Tried by storing a
  // blob that no commit uses, so it appears nowhere: what the API says of permissions is the user's own.
  static async testPat(pat) {
    const canWrite = async repo => {
      const res = await fetch(`${API_BASE}/repos/${repo}/git/blobs`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${pat}`, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        body: JSON.stringify({ content: 'token check', encoding: 'utf-8' }),
      });
      if (res.status === 401) throw new Error('Invalid token — check it and try again');
      if (res.ok || res.status === 403 || res.status === 404) return res.ok;
      throw new Error(`GitHub error: ${res.status}`);
    };
    if (!(await canWrite(DATA_REPO))) throw new Error(`This token can't save. It needs Contents: Read and write on ${DATA_REPO}`);
    if (await canWrite(APP_REPO)) throw new Error(`This token can also change the app. Make one for ${DATA_REPO} only`);
    return true;
  }
}

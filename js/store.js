import { trackEdit, forgetEdits, isPending, applyDeletes, wasSeen, withIds, scoped } from './session-sync.js?v=20261229.10';
import { SessionBase, localDate } from './session-base.js?v=20261229.10';

// ─── BhajanStore ─────────────────────────────────────────────────────────────
// Loads and indexes the bhajans.json catalog; provides search + filter.

const REPO_SLUG     = 'bsntas/melody-miracle';
const OVERRIDES_KEY = 'mm-bhajan-overrides';
const OVERRIDE_TTL  = 3 * 24 * 60 * 60 * 1000;

let _unstored = null; // the edits, when this device's storage won't take them
function _readOverrides() {
  if (_unstored) return _unstored;
  try { return JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}') || {}; } catch { return {}; }
}
function _writeOverrides(o) {
  try {
    if (Object.keys(o).length) localStorage.setItem(OVERRIDES_KEY, JSON.stringify(o));
    else localStorage.removeItem(OVERRIDES_KEY);
    _unstored = null;
  } catch { _unstored = o; /* storage full / unavailable: keep them until the app closes */ }
}

// ── The catalog as text, and the copy of it kept on this device ──────────────
// One bhajan per line: smaller than indented, and an edit changes one line of the
// file. scripts/catalog.py writes the same.
export function catalogText(list) {
  return `[\n${list.map(b => JSON.stringify(b)).join(',\n')}\n]\n`;
}

// Kept in the service worker's data cache (sw.js, DATA_CACHE) under the file's own
// address, so it is also what the worker serves offline. A copy the worker put there
// itself has no commit on it and doesn't count.
const _savedUrl = () => new URL('data/bhajans.json', document.baseURI).href;

async function _readSaved() {
  try {
    const res = await (await caches.open('melody-miracle-data')).match(_savedUrl());
    const sha = res?.headers.get('x-mm-sha');
    if (!sha) return null;
    const list = await res.json();
    return Array.isArray(list) && list.length ? { list, sha, time: Number(res.headers.get('x-mm-time')) || null } : null;
  } catch { return null; }
}

async function _writeSaved(text, sha, time) {
  try {
    await (await caches.open('melody-miracle-data')).put(_savedUrl(), new Response(text, { headers: {
      'content-type': 'application/json', 'x-mm-sha': sha, 'x-mm-time': String(time || ''),
      ...(time ? { 'last-modified': new Date(time).toUTCString() } : {}),
    } }));
  } catch { /* no room, or no Cache API: downloaded again next time */ }
}

// ── Merging edits of one bhajan ──────────────────────────────────────────────
// null, '' and [] all mean "not filled in": the edit form writes '' where the
// catalog has null, and that isn't a change.
const _norm = v => (v == null || v === '' || (Array.isArray(v) && !v.length) ? null
  : typeof v !== 'object' ? v
  : Array.isArray(v) ? v.map(_norm)
  : Object.keys(v).sort().map(k => [k, _norm(v[k])]).filter(([, x]) => x !== null));
const _eq = (a, b) => JSON.stringify(_norm(a)) === JSON.stringify(_norm(b));

// Fields that only make sense together, so they are taken from one side as a whole
const _GROUPS = [
  ['gents_pitch', 'gents_pitch_indian', 'gents_pitch_western'],
  ['ladies_pitch', 'ladies_pitch_indian', 'ladies_pitch_western'],
  ['lyrics_native', 'lyrics_script'],
];
// Lists merged item by item: what tells one item from another
const _LISTS = {
  tags:         t => t,
  audio_tracks: t => t.url,
  videos:       v => `${v.id}@${v.start ?? ''}`,
};

// Our order, then what they added; an item either side removed stays removed
function _mergeList(base, theirs, ours, key) {
  const map = l => new Map((l || []).map(x => [key(x), x]));
  const b = map(base), t = map(theirs), o = map(ours);
  const out = [];
  for (const [k, mine] of o) {
    if (b.has(k) && !t.has(k)) continue;
    out.push(t.has(k) && _eq(mine, b.get(k)) ? t.get(k) : mine);
  }
  for (const [k, x] of t) if (!o.has(k) && !b.has(k)) out.push(x);
  return out;
}

// Three-way merge: each side's changes since `base` are kept. Where both changed
// the same field ours wins, and `conflicts` (if given) gets the field's name.
export function mergeBhajan(base, theirs, ours, conflicts = null) {
  const out = { ...theirs };
  const fields = new Set([...Object.keys(theirs), ...Object.keys(ours)]);
  for (const f of fields) if (f !== 'audio_url' && !_GROUPS.some(g => g.includes(f))) take([f]);
  for (const g of _GROUPS) if (g.some(f => fields.has(f))) take(g);

  function take(group) {
    if (group.every(f => _eq(base?.[f], ours[f]))) return; // we didn't change it
    const theyDid = !group.every(f => _eq(base?.[f], theirs[f]));
    const key = _LISTS[group[0]];
    if (theyDid && key) {
      out[group[0]] = _mergeList(base?.[group[0]], theirs[group[0]], ours[group[0]], key);
      return;
    }
    if (theyDid && !group.every(f => _eq(theirs[f], ours[f]))) conflicts?.push(group[0]);
    for (const f of group) { if (ours[f] === undefined) delete out[f]; else out[f] = ours[f]; }
  }
  // audio_url is the main recording (build-bhajans.py)
  if (!_eq(out.audio_tracks, theirs.audio_tracks)) {
    out.audio_url = out.audio_tracks?.find(x => x.type === 'main')?.url || null;
  }
  return out;
}

// Put edits ({ id: { base, bhajan } }) into a freshly fetched catalog. Everything
// else in it is left as it is. Returns the new list, whether anything changed, what
// each edited bhajan is now, and which fields someone else had changed too.
export function applyBhajanEdits(catalog, edits) {
  const list = [...catalog], committed = {}, conflicts = [];
  let changed = false;
  for (const [id, { base, bhajan }] of Object.entries(edits)) {
    const idx = list.findIndex(b => b.id === id);
    const theirs = idx >= 0 ? list[idx] : null;
    let now = bhajan;
    if (theirs && base) {
      const both = [];
      now = mergeBhajan(base, theirs, bhajan, both);
      if (both.length) conflicts.push({ title: now.title, fields: both });
      if (_eq(now, theirs)) now = theirs;
      else {
        // Fields set in the app: build-bhajans.py keeps them over the markdown's
        const set = [...new Set([...Object.keys(theirs), ...Object.keys(now)])].filter(f => f !== 'edited' && !_eq(theirs[f], now[f]));
        now = { ...now, edited: [...new Set([...(theirs.edited || []), ...set])].sort() };
      }
    } else if (theirs && _eq(theirs, bhajan)) {
      now = theirs; // already uploaded
    } else if (theirs) {
      // Someone else added another bhajan by this title meanwhile: keep both
      let n = 2;
      while (list.some(b => b.id === `${id}-${n}` && !_eq({ ...b, id }, bhajan))) n++;
      now = { ...bhajan, id: `${id}-${n}` };
      const at = list.findIndex(b => b.id === now.id);
      if (at < 0) { list.push(now); changed = true; }
      committed[id] = now;
      continue;
    }
    committed[id] = now;
    if (now === theirs) continue;
    if (idx >= 0) list[idx] = now; else list.push(now);
    changed = true;
  }
  return { list, changed, committed, conflicts };
}

export class BhajanStore {
  constructor() {
    this.bhajans = [];
    this._index = null; // search index, built on demand (_buildIndex)
  }

  // Load the copy kept on this device, or the first time the deployed one (GitHub
  // Pages). refreshFromRepo() then downloads the catalog again only if it has changed:
  // Pages gives every file a new date with each deploy, so its own caching would fetch
  // 1.7 MB again after every saved session. Local edits that aren't in it yet are
  // layered on top (see recordLocalEdit).
  async load() {
    const saved = await _readSaved();
    if (saved) {
      this._sha = saved.sha;
      this._fromSaved = true;
      this._setCatalog(saved.list, saved.time);
      return this.bhajans;
    }
    const page = await this._fetchPage();
    if (!page) throw new Error('Failed to load bhajan catalog');
    this._unsaved = page.text; // kept once refreshFromRepo() knows its commit
    this._setCatalog(page.list, page.time);
    return this.bhajans;
  }

  // The deployed copy. 'no-cache' revalidates, so the browser's HTTP cache (max-age=600
  // on Pages) can't serve one that is up to 10 minutes stale.
  async _fetchPage() {
    const res = await fetch('data/bhajans.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    const time = Date.parse(res.headers.get('last-modified') || '');
    const text = await res.text();
    return { text, list: JSON.parse(text), time: Number.isFinite(time) ? time : null };
  }

  _setCatalog(list, sourceTime) {
    this.bhajans = list;
    this._sourceTime = sourceTime;
    this._applyOverrides();
    // The search index takes a moment to build — do it when the browser is
    // idle, or on the first search if that comes sooner
    this._index = null;
    const idle = globalThis.requestIdleCallback || (fn => setTimeout(fn, 200));
    idle(() => { if (!this._index) this._buildIndex(); });
  }

  // ── Edits made on this device ───────────────────────────────────────────────
  // Kept in localStorage as { id: { bhajan, at, base, pending } } and laid over
  // whichever catalog loads.
  //   pending: still to be uploaded (App._uploadBhajans). Stays until it has been.
  //     base is the bhajan as it was before the edit, null for a new one, so the
  //     edit can be merged with what others changed meanwhile.
  //   otherwise: uploaded, but GitHub Pages takes a minute or more to redeploy; or
  //     made without sync. Dropped once the loaded catalog is newer than the edit
  //     (or contains it), and after 3 days regardless.

  // opened: the bhajan as the edit form showed it (null for a new one). The catalog
  // may have been refreshed since, so only what was changed in the form is applied.
  // Returns the bhajan as it is now.
  recordLocalEdit(opened, edited, pending) {
    const o = _readOverrides(), id = edited.id, prev = o[id];
    const current = this.getById(id);
    const bhajan = opened && current ? mergeBhajan(opened, current, edited) : edited;
    // Edited before and not uploaded yet: those changes still count from the catalog's copy
    const base = prev && 'base' in prev ? (prev.base && (this._under?.[id] || prev.base)) : current;
    o[id] = { bhajan, at: Date.now(), base, ...(pending || prev?.pending ? { pending: true } : {}) };
    _writeOverrides(o);

    const idx = this.bhajans.findIndex(b => b.id === id);
    if (idx >= 0) this.bhajans[idx] = bhajan; else this.bhajans.push(bhajan);
    this._buildIndex();
    return bhajan;
  }

  // { id: { base, bhajan, at } } still to be uploaded
  pendingEdits() {
    return Object.fromEntries(Object.entries(_readOverrides()).filter(([, e]) => e.pending));
  }

  // Bhajans added on this device before it had sync are to be uploaded too
  queueAdditions() {
    const o = _readOverrides();
    for (const e of Object.values(o)) if ('base' in e && !e.base) e.pending = true;
    _writeOverrides(o);
  }

  // `sent` (from pendingEdits) is on GitHub. committed: { id: bhajan as saved };
  // list: the whole catalog as it is there now, at commit `sha` made at `time`.
  markUploaded(sent, { committed, list, sha, time }) {
    const o = _readOverrides();
    for (const [id, { at }] of Object.entries(sent)) {
      const e = o[id], saved = committed[id];
      if (!e) continue;
      delete o[id];
      // Edited again meanwhile: only what changed since is left to upload
      o[saved.id] = e.at === at ? { bhajan: saved, at: time }
        : { ...e, bhajan: { ...e.bhajan, id: saved.id }, base: { ...sent[id].bhajan, id: saved.id } };
    }
    _writeOverrides(o);
    if (sha) {
      this._sha = sha;
      _writeSaved(catalogText(list), sha, time);
    }
    this._setCatalog(list, time);
  }

  _applyOverrides() {
    const o = _readOverrides();
    const ids = Object.keys(o);
    this._under = {}; // the catalog's own copy of each edited bhajan
    if (!ids.length) return;
    const now = Date.now();
    let changed = false;
    for (const id of ids) {
      const { bhajan, at, base, pending } = o[id] || {};
      const idx = this.bhajans.findIndex(b => b.id === id);
      const current = idx >= 0 ? this.bhajans[idx] : null;
      const caughtUp = (this._sourceTime && this._sourceTime > at)
        || (current && _eq(current, bhajan));
      if (!bhajan || (!pending && (caughtUp || now - at > OVERRIDE_TTL))) { delete o[id]; changed = true; continue; }
      if (current) this._under[id] = current;
      const shown = current && base ? mergeBhajan(base, current, bhajan) : bhajan;
      if (idx >= 0) this.bhajans[idx] = shown;
      else          this.bhajans.push(shown);
    }
    if (changed) _writeOverrides(o);
  }

  // ── Fresh copy straight from the repo ───────────────────────────────────────
  // Asks the GitHub API for the latest commit touching data/bhajans.json. If the
  // copy we loaded predates it (Pages not redeployed yet, or a stale cache), the
  // file is fetched from raw.githubusercontent.com at that exact commit SHA —
  // an immutable URL, so it is never stale. Resolves true if the catalog changed.
  async refreshFromRepo(pat = null) {
    if (this._refreshing) return false;
    this._refreshing = true;
    try {
      const headers = { Accept: 'application/vnd.github+json' };
      if (pat) headers.Authorization = `Bearer ${pat}`;
      const res = await fetch(
        `https://api.github.com/repos/${REPO_SLUG}/commits?path=data/bhajans.json&sha=main&per_page=1`,
        { headers, cache: 'no-store' },
      ).catch(() => null);
      if (!res?.ok) return await this._refreshFromPage();
      const [latest] = await res.json();
      const sha = latest?.sha;
      if (!sha) return false;
      const commitTime = Date.parse(latest.commit?.committer?.date || '') || null;

      if (sha === this._sha) return false;  // already showing this commit
      if (this._sha == null && commitTime && this._sourceTime && this._sourceTime >= commitTime) {
        this._sha = sha;                    // Pages copy was deployed after this commit
        if (this._unsaved) await _writeSaved(this._unsaved, sha, commitTime);
        this._unsaved = null;
        return false;
      }

      const raw = await fetch(
        `https://raw.githubusercontent.com/${REPO_SLUG}/${sha}/data/bhajans.json`,
        { cache: 'no-store' },
      );
      if (!raw.ok) return false;
      const text = await raw.text();
      const list = JSON.parse(text);
      if (!Array.isArray(list) || !list.length) return false;
      this._sha = sha;
      this._unsaved = null;
      await _writeSaved(text, sha, commitTime);
      this._setCatalog(list, commitTime);
      return true;
    } catch {
      return false;
    } finally {
      this._refreshing = false;
    }
  }

  // GitHub's API won't answer (its hourly limit, mostly): without it a saved copy could
  // stay old, so use the deployed one if that is newer. Once per visit.
  async _refreshFromPage() {
    if (!this._fromSaved) return false;
    this._fromSaved = false;
    const page = await this._fetchPage();
    if (!page?.time || page.time <= this._sourceTime) return false;
    this._sha = null;
    this._unsaved = page.text;
    this._setCatalog(page.list, page.time);
    return true;
  }

  _buildIndex() {
    const lines = s => (s || '').split('\n').map(l => l.trim()).filter(Boolean);
    this._nameVocab = new Set();   // words of titles and the like, matched loosely
    this._postings  = new Map();   // word → [bhajan index × _FIELDS.length + field index, …]
    this._index = this.bhajans.map((b, i) => {
      // The bhajan's own YouTube videos often spell its title differently
      // ("Allah Eshwar Tum Ho" for "Allah Eshwar Tu"); search finds it by those too
      const aliases = (b.videos || []).filter(v => v.start == null).map(v => _videoTitleName(v.title)).filter(Boolean);
      const lyr     = lines(b.lyrics).map(l => _tokens(l));
      const nat     = lines(b.lyrics_native).map(l => _tokens(l));
      const title   = _tokens(b.title);
      const alias   = aliases.map(a => _tokens(a));
      // The opening line is what people remember a bhajan by, in either script
      const opening = [lyr[0], nat[0]].filter(Boolean);
      const entry = {
        id:           b.id,
        titleLower:   (b.title || '').toLowerCase(),
        titleWords:   _uniq(title),
        aliasWords:   _uniq(alias.flat()),
        openingWords: _uniq(opening.flat()),
        deityWords:   _words(b.deity),
        langWords:    _words(b.language),
        otherWords:   _words([b.raga, b.beat, b.scale, ...(b.tags || [])].join(' ')),
        lyricWords:   _uniq([...lyr, ...nat].flat()),
        meaningWords: _words(b.meaning).filter(w => w.w.length >= 3 && !_STOP.has(w.w)),
        // Sound-alike keys run together, so "saishwara" finds "Sai Ishwara" and
        // a phrase finds the line it comes from
        titleKey:     _joinKeys(title),
        aliasKeys:    alias.map(_joinKeys),
        // Lines keep their word breaks, so a phrase must start on a word
        openingKeys:  opening.map(_lineKey),
        lyricKeys:    [...lyr, ...nat].map(_lineKey),
      };
      _FIELDS.forEach(({ key, loose }, f) => {
        for (const { w } of entry[key]) {
          if (loose) this._nameVocab.add(w);
          let p = this._postings.get(w);
          if (!p) this._postings.set(w, p = []);
          p.push(i * _FIELDS.length + f);
        }
      });
      return entry;
    });
  }

  // How a query token matches each distinct catalog word, compared as typed
  // and by sound-alike key (_phon), so Ishwar / Eshwar / Eeshwara or
  // Sayeeshwara / Saishwara count as the same word. Returns word → level:
  // 4 same word, 3 word starts with token, 2 token starts with word,
  // 1 token inside a longer word, 0.5 near spelling (typo-tolerant).
  _tokenLevels(tok, tk) {
    const levels = new Map();
    const d = tk.length <= 4 ? 1 : 2;
    for (const { w, k } of _vocab.values()) {
      let l = 0;
      if (w === tok || (k === tk && tk))                                  l = 4;
      else if (w.startsWith(tok) || (tk.length >= 2 && k.startsWith(tk))) l = 3;
      else if (!this._nameVocab.has(w))                                   continue; // only names match loosely
      else if (w.length >= 3 && tok.length - w.length <= 3 && (tok.startsWith(w) || tk.startsWith(k))) l = 2;
      else if (tk.length >= 4 && k.includes(tk))                          l = 1;
      else if (tk.length >= 3 && Math.abs(k.length - tk.length) <= d && _lev(tk, k, d) <= d) l = 0.5;
      if (l) levels.set(w, l);
    }
    return levels;
  }

  // Score one query token (its _tokenLevels) against every bhajan through the
  // word → bhajan postings. Names and other short fields take any level;
  // lyrics, meaning and the like only whole words or prefixes, since they hold
  // so many words. Returns per-bhajan best scores, and whether that best hit
  // was in the title or an alias.
  _tokenScores(levels, long) {
    const n     = this._index.length;
    const score = new Int32Array(n);
    const name  = new Uint8Array(n);
    for (const [w, l] of levels) {
      for (const at of this._postings.get(w) || []) {
        const i = Math.floor(at / _FIELDS.length);
        const { weight, isName, loose, needsLong } = _FIELDS[at % _FIELDS.length];
        if ((!loose && l < 3) || (needsLong && !long)) continue;
        const sc = Math.ceil(weight * l);
        if (sc > score[i]) { score[i] = sc; name[i] = isName ? 1 : 0; }
      }
    }
    return { score, name };
  }

  search(query, filters = {}) {
    const q      = (query || '').toLowerCase().trim();
    if (q && !this._index) this._buildIndex();
    const qToks  = _tokens(q, false);
    const tokens = _uniq(qToks);
    if (q && !tokens.length) tokens.push({ w: q, k: q });   // a single letter
    const qKey   = _joinKeys(qToks);
    const qLine  = _lineKey(qToks);
    const per    = tokens.map(t => this._tokenScores(this._tokenLevels(t.w, t.k), t.w.length >= 3));

    const out = [];
    this.bhajans.forEach((b, i) => {
      if (filters.deity    && !(b.deity    || '').toLowerCase().includes(filters.deity.toLowerCase()))    return;
      if (filters.language && !(b.language || '').toLowerCase().includes(filters.language.toLowerCase())) return;
      if (filters.tempo    && b.tempo !== filters.tempo) return;
      if (filters.level    && b.level !== filters.level) return;

      if (!q) { out.push({ b, score: 0 }); return; }

      const idx = this._index[i];
      let score = 0, hits = 0, named = 0;
      for (const t of per) {
        if (t.score[i] > 0) { score += t.score[i]; hits++; named += t.name[i]; }
      }

      // The whole query as one sound-alike phrase, spaces ignored
      let phrase = 0;
      if (qKey.length >= 3) {
        if (idx.titleKey === qKey)                           phrase = 150; // the whole title
        else if (idx.titleKey.startsWith(qKey))              phrase = 130;
        else if (idx.aliasKeys.some(a => a.startsWith(qKey))) phrase = 105; // the video's name for it
        else if (idx.titleKey.includes(qKey))                phrase = 60;
        else if (idx.aliasKeys.some(a => a.includes(qKey)))  phrase = 50;
        // A run of words from a line says more the longer it is
        else if (idx.openingKeys.some(a => a.includes(qLine))) phrase = 15 + 30 * tokens.length;
        else if (qKey.length >= 6 && idx.lyricKeys.some(a => a.includes(qLine))) phrase = 25 * tokens.length;
      }
      if (hits === 0 && !phrase) return;
      score += phrase;
      if (idx.titleLower === q) score += 30;   // exactly as typed

      // Boost when all tokens matched (AND result wins over partial match),
      // more so when they all matched the name rather than lyrics or meaning
      if (tokens.length > 1) {
        if (hits === tokens.length)  score += 40;
        if (named === tokens.length) score += 30;
        score -= (tokens.length - hits) * 10;
      }

      out.push({ b, score });
    });

    if (!q) return out.map(r => r.b);
    out.sort((a, b) => b.score - a.score);
    return out.map(r => r.b);
  }

  getById(id) {
    return this.bhajans.find(b => b.id === id) || null;
  }

  uniqueValues(field) {
    const vals = new Set();
    for (const b of this.bhajans) {
      if (b[field]) {
        // Some fields have multi-value (e.g., "Guru, Sai") — split on comma
        const parts = b[field].split(/[,/]/).map(p => p.trim()).filter(Boolean);
        for (const p of parts) vals.add(p);
      }
    }
    return [...vals].sort();
  }

  uniqueExact(field) {
    const vals = new Set();
    for (const b of this.bhajans) {
      if (b[field]) vals.add(b[field]);
    }
    return [...vals].sort();
  }
}

// ─── SessionStore ─────────────────────────────────────────────────────────────
// CRUD for bhajan sessions in localStorage.

const STORAGE_KEY = 'bm-sessions-v2';

// The series' history file in the repo. Its slug keeps word breaks as hyphens
// ("weekend-bhajans-e-city-hsr"), unlike the series id, which has none. A renamed
// series keeps its file: series.file is the name it was created with.
export function seriesPath(series) {
  return `data/series/${(series.file || series.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.json`;
}

export class SessionStore extends SessionBase {
  // series: { id, name } — a store only ever holds one series' sessions. null (no
  // series open): stays empty and never touches what's saved on this device.
  constructor(series) {
    super();
    this.series = series;
    this._sessions = this._load();
  }

  _load() {
    if (!this.series) return [];
    try {
      const raw = localStorage.getItem(scoped(STORAGE_KEY));
      return raw ? withIds(JSON.parse(raw), this.series.id) : [];
    } catch {
      return [];
    }
  }

  // Fetch the series' public file (served via GitHub Pages) and merge with local.
  // Used by non-PAT users so they can see history saved by the PAT user.
  // Returns true if any new sessions were merged in. loadFailed: the file couldn't be
  // read, or this is the service worker's saved copy.
  async load(force = false) {
    this.loadFailed = false;
    if (!this.series) return false;
    try {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), 5000);
      const res = await fetch(`./${seriesPath(this.series)}`, { signal: abort.signal, ...(force ? { cache: 'no-store' } : {}) });
      clearTimeout(timer);
      this.loadFailed = (!res.ok && res.status !== 404) || res.headers.has('x-mm-saved-copy');
      if (!res.ok) return false;
      const file = await res.json();
      if (!Array.isArray(file) || !file.length) return false;
      const remote = withIds(file, this.series.id);
      this._sharedIds = new Set(remote.map(s => String(s.id)));
      // Remote (GitHub) wins on ID conflict, unless this device has edits GitHub
      // hasn't got; keep any local-only sessions too
      const kept = applyDeletes(remote, this._sessions);
      const map = new Map();
      for (const s of kept.remote) map.set(s.id, s);
      for (const s of kept.local) if (!map.has(s.id) || isPending(s.id)) map.set(s.id, s);
      this._sessions = [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
      this._save();
      return true;
    } catch {
      this.loadFailed = true;
      return false;
    }
  }

  _save() {
    try {
      localStorage.setItem(scoped(STORAGE_KEY), JSON.stringify(this._sessions));
    } catch (e) {
      console.warn('SessionStore: localStorage save failed', e);
    }
  }

  // On GitHub, so deleting it here alone wouldn't last: the next load brings it back
  isShared(id) { return this._sharedIds ? this._sharedIds.has(String(id)) : wasSeen(id); }

  save(session, { migration = false } = {}) {
    const idx = this._sessions.findIndex(s => s.id === session.id);
    if (!migration) trackEdit(this._sessions[idx], session);
    if (idx >= 0) {
      this._sessions[idx] = { ...session };
    } else {
      this._sessions.push({ ...session });
    }
    this._save();
  }

  delete(id) {
    this._sessions = this._sessions.filter(s => s.id !== id);
    forgetEdits([id]);
    this._save();
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

// "721 - Allah Eshwar Tum Ho | Sri Sathya Sai Bhajans" → "allah eshwar tum ho"
function _videoTitleName(title) {
  return (title || '').toLowerCase().replace(/^\s*\d+\s*-\s*/, '').split(/\s*[|｜]\s*/)[0].trim();
}

// ── Search keys ──────────────────────────────────────────────────────────────
// Bhajan titles are transliterated many ways: Eshwar / Ishwar / Eeshwara,
// Sayeeshwara / Saishwara, Vittala / Vitthala, Shree / Sri, Yeshu / Eshu.
// _phon folds a romanised word to a rough sound-alike key so those compare
// equal: long vowels and doubled letters collapse, aspirates lose their h,
// sh → s, w → v, z → j, and a trailing a / h (Rama / Ram, Allaha / Allah) drops.
// Words in an Indian script are left as they are.
function _phon(word) {
  let s = word.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (!/^[a-z]+$/.test(s)) return word.normalize('NFC');
  s = s.replace(/ee/g, 'i').replace(/oo/g, 'u')
       .replace(/x/g, 'ks').replace(/q/g, 'k').replace(/w/g, 'v').replace(/z/g, 'j')
       .replace(/([kgcjtdpb])h+/g, '$1').replace(/sh/g, 's')
       .replace(/(.)\1+/g, '$1')
       .replace(/ay(?=i)/g, 'a').replace(/ey$/, 'e')
       .replace(/^y(?=e)/, '').replace(/^e/, 'i');
  if (s.length > 3) s = s.replace(/a$/, '');
  if (s.length > 3) s = s.replace(/h$/, '');
  return s;
}

// Fields a query word is looked for in, and what a hit there is worth. Names
// and other short fields match loosely (inside a word, near spelling); the
// rest only as whole words or prefixes. Meaning only for words of 3+ letters.
const _FIELDS = [
  { key: 'titleWords',   weight: 20, isName: true,  loose: true  },
  { key: 'aliasWords',   weight: 16, isName: true,  loose: true  },
  { key: 'openingWords', weight: 12, isName: false, loose: true  },
  { key: 'deityWords',   weight:  8, isName: false, loose: true  },
  { key: 'langWords',    weight:  6, isName: false, loose: false },
  { key: 'lyricWords',   weight:  5, isName: false, loose: false },
  { key: 'otherWords',   weight:  3, isName: false, loose: false },
  { key: 'meaningWords', weight:  2, isName: false, loose: false, needsLong: true },
];

// Every word the catalog index has seen, with its sound-alike key
const _vocab = new Map();

// Words of a string, in order, with their sound-alike keys
function _tokens(str, keep = true) {
  const out = [];
  for (const w of (str || '').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (!w || (w.length < 2 && !(w >= '0' && w <= '9'))) continue;
    let e = _vocab.get(w);
    if (!e) { e = { w, k: _phon(w) }; if (keep) _vocab.set(w, e); }
    out.push(e);
  }
  return out;
}

const _uniq = toks => [...new Map(toks.map(t => [t.w, t])).values()];

// Distinct words of a string with their sound-alike keys
const _words = (str, keep) => _uniq(_tokens(str, keep));

// Words run together as one sound-alike key ("Sai Ishwara" → "saisvar")
const _joinKeys = toks => toks.map(x => x.k).join('').replace(/(.)\1+/g, '$1');

// A line's keys with word breaks kept (" yesu buda prabu tum ho")
const _lineKey = toks => toks.map(x => ' ' + x.k).join('');

// Common English words in meanings that would match almost everything
const _STOP = new Set(('the and you your our are who for with all his her him she they them this that '
  + 'from into who whose which what when lord oh thy thou thee art has have was were will one ever').split(' '));

// Levenshtein distance with early exit when cost exceeds max.
function _lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const val = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, row[j], row[j - 1]);
      prev = row[j];
      row[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > max) return max + 1;
  }
  return row[b.length];
}

export function genId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

export function todayISO() {
  return localDate(new Date());
}

export function monthLabel(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

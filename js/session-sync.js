// ─── Session sync helpers ────────────────────────────────────────────────────
// Remembers which sessions have edits that haven't reached GitHub yet, so a sync
// never silently replaces them with the remote copy. Shared by SessionStore and
// GitHubStore: users on the shared token start on SessionStore until sign-in.
//
// PENDING_KEY holds { sessionId: base }, where base is the session as it was
// before the unsent edits (null for one GitHub hasn't seen). It is the common
// ancestor for the three-way merge in mergeSession().
//
// DELETED_KEY holds { sessionId: session } for deletions GitHub hasn't got yet.
// SEEN_KEY lists every session id this device has seen on GitHub. A cached session
// that was seen there but is gone now was deleted elsewhere; one never seen there
// just hasn't been uploaded. The list only grows, so another tab can't forget an id.

// Reading an entry of a session. Old ones have one `singer`; several deities are "A, B" or "A/B".
export const entrySingers = e => e.singers || (e.singer ? [e.singer] : []);
export const splitDeities = deity => (deity || '').split(/[,/]/).map(d => d.trim()).filter(Boolean);

// Everything a series keeps on this device sits under keys ending in its id, so
// two series never mix: see setSeriesScope() and scoped().

let _scope = '';

export const scoped = key => (_scope ? `${key}:${_scope}` : key);

// Call before creating a store. `adopt` is for the one series that predates the
// ids, by name: what this device kept under the plain keys becomes its own.
export function setSeriesScope(id, { adopt = null } = {}) {
  _scope = id;
  if (!adopt) return;
  try {
    for (const key of ['bm-sessions-v2', 'bm-draft-session', PENDING_KEY, DELETED_KEY, SEEN_KEY, 'mm-bg-sessions']) {
      const old = localStorage.getItem(key);
      if (old === null) continue;
      if (localStorage.getItem(scoped(key)) === null) localStorage.setItem(scoped(key), old);
      localStorage.removeItem(key);
      if (key !== 'bm-sessions-v2') continue;
      // Sessions of other series that were only ever tried out on this device
      const all  = JSON.parse(old) || [];
      const mine = all.filter(s => !s.series || s.series === adopt);
      if (mine.length === all.length) continue;
      localStorage.setItem(scoped(key), JSON.stringify(mine));
      const pending = JSON.parse(localStorage.getItem(PENDING_KEY)) || {};
      for (const s of all) if (!mine.includes(s)) delete pending[s.id];
      localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    }
  } catch { /* storage full / unavailable */ }
}

const PENDING_KEY = 'bm-pending-sessions';
const DELETED_KEY = 'bm-pending-deletes';
const SEEN_KEY    = 'bm-synced-ids';

function _read(key = PENDING_KEY) {
  try { return JSON.parse(localStorage.getItem(scoped(key))) || {}; } catch { return {}; }
}

function _write(pending, key = PENDING_KEY) {
  try {
    if (Object.keys(pending).length) localStorage.setItem(scoped(key), JSON.stringify(pending));
    else localStorage.removeItem(scoped(key));
  } catch { /* storage full / unavailable */ }
}

function _seenIds() {
  try { return new Set(JSON.parse(localStorage.getItem(scoped(SEEN_KEY))) || []); } catch { return new Set(); }
}

function _markSeen(sessions) {
  const seen = _seenIds();
  const before = seen.size;
  for (const s of sessions) seen.add(String(s.id));
  if (seen.size === before) return;
  try { localStorage.setItem(scoped(SEEN_KEY), JSON.stringify([...seen])); } catch { /* storage full */ }
}

// Has this device ever seen this session on GitHub?
export function wasSeen(id) { return _seenIds().has(String(id)); }

// Gives a session saved without an id one, or it can't be opened. The id comes from
// the date, so every device picks the same one; the next upload stores it.
export function withIds(sessions, seriesId) {
  if (sessions.every(s => s.id)) return sessions;
  const taken = new Set(sessions.map(s => s.id));
  return sessions.map(s => {
    if (s.id) return s;
    let id = `${seriesId}-${s.date}`;
    while (taken.has(id)) id += '-2';
    taken.add(id);
    return { ...s, id };
  });
}

const _same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Any edits or deletions still to be uploaded?
export function hasPending() {
  return Object.keys(_read()).length > 0 || Object.keys(_read(DELETED_KEY)).length > 0;
}

export function isPending(id) { return String(id) in _read(); }

// Call on every save, with the session as it was before (if any) and as it is now.
export function trackEdit(prev, next) {
  const pending = _read();
  const id = String(next.id);
  const deleted = _read(DELETED_KEY);
  if (id in deleted) { // re-created before the deletion was uploaded: replaces the old one
    prev = prev || deleted[id];
    delete deleted[id];
    _write(deleted, DELETED_KEY);
  }
  if (!(id in pending)) {
    if (prev && _same(prev, next)) return;
    pending[id] = prev || null;
  } else if (pending[id] && _same(pending[id], next)) {
    delete pending[id]; // edited back to where it started (e.g. Cancel)
  }
  _write(pending);
}

export function forgetEdits(ids) {
  const pending = _read();
  for (const id of ids) delete pending[String(id)];
  _write(pending);
}

export function trackDeletes(sessions) {
  const deleted = _read(DELETED_KEY);
  for (const s of sessions) deleted[String(s.id)] = s;
  _write(deleted, DELETED_KEY);
  forgetEdits(sessions.map(s => s.id));
}

// A commit of `sent` succeeded. Sessions edited again meanwhile stay pending.
export function markCommitted(sent, current) {
  const pending = _read();
  const sentById = new Map(sent.map(s => [String(s.id), s]));
  const nowById  = new Map(current.map(s => [String(s.id), s]));
  for (const id of Object.keys(pending)) {
    if (!sentById.has(id)) continue;
    if (_same(sentById.get(id), nowById.get(id))) delete pending[id];
    else pending[id] = sentById.get(id);
  }
  _write(pending);
  const deleted = _read(DELETED_KEY);
  for (const id of Object.keys(deleted)) if (!sentById.has(id)) delete deleted[id];
  _write(deleted, DELETED_KEY);
  _markSeen(sent);
}

// Reconcile deletions made on either side, before merging what's left:
// drop from `remote` what this device deleted, and from `local` what was deleted
// elsewhere. A session with unsent edits here is kept, so the edits aren't lost.
export function applyDeletes(remote, local) {
  const deleted = _read(DELETED_KEY);
  const pending = _read();
  const seen = _seenIds();
  const remoteIds = new Set(remote.map(s => String(s.id)));
  _markSeen(remote);
  return {
    remote: remote.filter(s => !(String(s.id) in deleted)),
    // An empty remote means the file was reset, not that everything was deleted
    local: !remote.length ? local : local.filter(s => {
      const id = String(s.id);
      return remoteIds.has(id) || id in pending || !seen.has(id);
    }),
  };
}

// Merge GitHub's sessions with this device's. Remote wins, except that unsent
// edits are merged on top of it. Sessions not uploaded yet are kept.
export function mergeWithRemote(allRemote, allLocal) {
  const { remote, local } = applyDeletes(allRemote, allLocal);
  const pending = _read();
  const map = new Map(remote.map(s => [s.id, s]));
  for (const s of local) {
    const theirs = map.get(s.id);
    const id = String(s.id);
    if (!theirs) { map.set(s.id, s); continue; }
    if (!(id in pending)) continue;
    const merged = mergeSession(pending[id], theirs, s);
    map.set(s.id, merged);
    if (_same(merged, theirs)) delete pending[id];
    else pending[id] = theirs;
  }
  _write(pending);
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
}

// Three-way merge: each side's changes since `base` are kept; where both changed
// the same field, the local edit wins.
export function mergeSession(base, remote, local) {
  const merged = _mergeFields(base, remote, local);
  const [b, r, l] = [base, remote, local].map(s => s?.bhajans || []);
  if (_same(b, l)) merged.bhajans = r;
  else if (_same(b, r) || ![b, r, l].every(_hasUniqueIds)) merged.bhajans = l;
  else {
    merged.bhajans = _mergeEntries(b, r, l);
    merged.singers = [...new Set(merged.bhajans.flatMap(entrySingers))];
  }
  return merged;
}

function _mergeFields(base, remote, local) {
  const out = {};
  for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    const v = _same(local[k], base?.[k]) ? remote[k] : local[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function _hasUniqueIds(entries) {
  return entries.every(e => e.id) && new Set(entries.map(e => e.id)).size === entries.length;
}

function _mergeEntries(base, remote, local) {
  const byId = list => new Map(list.map(e => [e.id, e]));
  const b = byId(base), r = byId(remote), l = byId(local);

  // Follow the local order only if this device reordered; else the remote order
  const reordered = !_same(base.filter(e => l.has(e.id)).map(e => e.id),
                           local.filter(e => b.has(e.id)).map(e => e.id));
  const [spine, other] = reordered ? [local, remote] : [remote, local];

  const order = spine.map(e => e.id);
  other.forEach((e, i) => {
    if (order.includes(e.id)) return;
    // Slot it in after the entry it follows on its own side
    const after = i ? order.indexOf(other[i - 1].id) : -1;
    order.splice(after + 1, 0, e.id);
  });

  return order.map(id => {
    const was = b.get(id), theirs = r.get(id), ours = l.get(id);
    if (theirs && ours) return _mergeFields(was, theirs, ours);
    const only = theirs || ours;
    // Missing on one side: removed there, unless it's new or was edited here
    return was && _same(was, only) ? null : only;
  }).filter(Boolean);
}

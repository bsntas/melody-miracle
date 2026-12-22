// ─── Session sync helpers ────────────────────────────────────────────────────
// Remembers which sessions have edits that haven't reached GitHub yet, so a sync
// never silently replaces them with the remote copy. Shared by SessionStore and
// GitHubStore: users on the shared token start on SessionStore until sign-in.
//
// PENDING_KEY holds { sessionId: base }, where base is the session as it was
// before the unsent edits (null for one GitHub hasn't seen). It is the common
// ancestor for the three-way merge in mergeSession().

const PENDING_KEY = 'bm-pending-sessions';

function _read() {
  try { return JSON.parse(localStorage.getItem(PENDING_KEY)) || {}; } catch { return {}; }
}

function _write(pending) {
  try {
    if (Object.keys(pending).length) localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    else localStorage.removeItem(PENDING_KEY);
  } catch { /* storage full / unavailable */ }
}

const _same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function hasPending() { return Object.keys(_read()).length > 0; }

export function isPending(id) { return String(id) in _read(); }

// Call on every save, with the session as it was before (if any) and as it is now.
export function trackEdit(prev, next) {
  const pending = _read();
  const id = String(next.id);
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
}

// Merge GitHub's sessions with this device's. Remote wins, except that unsent
// edits are merged on top of it. Local-only sessions are kept.
export function mergeWithRemote(remote, local) {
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
    merged.singers = [...new Set(merged.bhajans.flatMap(e => e.singers || (e.singer ? [e.singer] : [])))];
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

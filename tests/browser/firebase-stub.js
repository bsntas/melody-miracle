// single module standing in for firebase-app/auth/database
const W = (window.__fb ||= {
  tree: window.__seed || {},
  subs: [],
  user: window.__user || null,
  authCbs: [],
  online: true,
  log: [],
});
const parts = p => p.split('/').filter(Boolean);
const clean = v => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object') return v;
  const o = Array.isArray(v) ? [] : {};
  let n = 0;
  for (const k of Object.keys(v)) {
    if (v[k] === undefined) throw new Error('undefined in ' + k);
    const c = clean(v[k]);
    if (c !== null) {
      o[k] = c;
      n++;
    }
  }
  return n ? o : null;
};
const rd = p => {
  if (p === '.info/connected') return W.online;
  let t = W.tree;
  for (const k of parts(p)) {
    if (t == null || typeof t !== 'object') return null;
    t = t[k];
  }
  return t === undefined ? null : structuredClone(t);
};
const wr = (p, v) => {
  const ks = parts(p);
  v = clean(v);
  let t = W.tree;
  if (!ks.length) {
    W.tree = v || {};
    return;
  }
  for (const k of ks.slice(0, -1)) t = t[k] && typeof t[k] === 'object' ? t[k] : (t[k] = {});
  const l = ks.at(-1);
  if (v === null) delete t[l];
  else t[l] = v;
};
const snap = p => ({
  key: parts(p).at(-1),
  val: () => rd(p),
  exists: () => rd(p) !== null,
  forEach(f) {
    for (const k of Object.keys(rd(p) || {})) f(snap(p + '/' + k));
  },
  child: c => snap(p + '/' + c),
});
const fire = () => {
  for (const s of [...W.subs]) {
    const j = JSON.stringify(rd(s.p));
    if (j !== s.last) {
      s.last = j;
      s.run();
    }
  }
};
W.set = (p, v) => {
  wr(p, v);
  fire();
};
W.get = rd;
W.fire = fire;
export const initializeApp = () => ({});
export const getApps = () => [{}];
export const getDatabase = () => ({});
export const ref = (db, p = '') => ({ p });
export const get = async r => {
  if (window.__getFail && r.p.includes(window.__getFail)) throw new Error('Client is offline.');
  return snap(r.p);
};
export const set = (r, v) => {
  W.log.push(['set', r.p]);
  wr(r.p, v);
  fire();
  return Promise.resolve();
};
export const remove = r => set(r, null);
export const update = (r, o) => {
  for (const k of Object.keys(o)) wr(r.p + '/' + k, o[k]);
  fire();
  return Promise.resolve();
};
let n = 0;
export const push = (r, v) => {
  const x = { p: r.p + '/-k' + ++n + Date.now(), key: 'k' + n };
  if (v !== undefined) set(x, v);
  x.then = undefined;
  return x;
};
const sub = (r, run) => {
  const s = { p: r.p, run, last: JSON.stringify(rd(r.p)) };
  W.subs.push(s);
  queueMicrotask(() => W.subs.includes(s) && run());
  return () => {
    W.subs = W.subs.filter(x => x !== s);
  };
};
export const onValue = (r, cb) => sub(r, () => cb(snap(r.p)));
export const onChildAdded = (r, cb) => {
  let seen = {};
  return sub(r, () => {
    const v = rd(r.p) || {};
    for (const k in v)
      if (!seen[k]) {
        seen[k] = 1;
        cb(snap(r.p + '/' + k));
      }
  });
};
export const onChildRemoved = (r, cb) => {
  let prev = rd(r.p) || {};
  return sub(r, () => {
    const v = rd(r.p) || {};
    for (const k in prev) if (!(k in v)) cb({ key: k, val: () => prev[k] });
    prev = v;
  });
};
export const goOffline = () => {};
export const goOnline = () => {};
export const getAuth = () => ({});
export class GoogleAuthProvider {}
export const signInWithPopup = async () => {};
export const signOut = async () => {
  W.user = null;
  W.authCbs.forEach(f => f(null));
};
export const onAuthStateChanged = (a, cb) => {
  W.authCbs.push(cb);
  setTimeout(() => cb(W.user), 20);
  return () => {};
};

export const runTransaction = async (r, f) => {
  const v = f(rd(r.p));
  if (v !== undefined) {
    W.log.push(['tx', r.p]);
    wr(r.p, v);
    fire();
  }
  return { committed: v !== undefined };
};

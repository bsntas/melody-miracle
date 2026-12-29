// ─── SeriesDirectory ──────────────────────────────────────────────────────────
// Who belongs to which series. A series is a group that has the app to itself:
// its members see its sessions, singers, stats and funds, and nothing else.
//
// Data layout (Firebase Realtime Database, under melody-miracle/):
//   series/<id>/meta               { name, createdBy, createdAt, file? }   file: the name it was
//                                  created with, once renamed (names its GitHub file)
//   series/<id>/members/<uid>      { name, email, photo, addedBy, addedAt }
//   series/<id>/admins/<uid>       true
//   series/<id>/editors/<uid>      true    may save sessions to GitHub (admins may anyway)
//   series/<id>/sync               true    the app admin turned on GitHub sync
//   series_pat/<id>                the GitHub token, for that series' admins and editors
//   series/<id>/invited/<emailKey> { email, addedBy, addedAt }   added, not signed in yet
//   series/<id>/requests/<uid>     { name, email, photo, requestedAt }   asked to join
//   series/<id>/funds/…            see funds-live.js
//   series_index/<id>              "name"  the public list of series, readable signed out
//   memberships/<uid>/<id>         true    a user's own list of series
//   invites/<emailKey>/<id>        { name }  picked up when that person signs in
//
// Session history isn't here: it's data/series/<slug>.json in the GitHub repo.
// The rules are in firebase-access-rules.json.
//
// Roles: admins add and remove people, choose the cashier, admins and editors, and
// can delete the series. One cashier (an email, funds/settings/cashier) runs the
// funds. Everyone else is a member. Whoever creates a series is its first admin.
// The app admin (AuthManager.isAdmin) can do all an admin can, in every series.
//
// Adding goes by Google email. It leaves an invite, which claimInvites() turns into
// a membership when that person signs in (or at once, if they have the app open). Someone who
// asked to join (requests/) becomes a member as soon as an admin accepts.
//
// series_index holds names only. Members' apps keep it up to date (publish), so
// series from before it existed get listed the next time a member opens the app.
// ─────────────────────────────────────────────────────────────────────────────

import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import {
  getDatabase, ref, get, update, onValue,
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

const FIREBASE_CONFIG = {
  apiKey:            'AIzaSyB5ljPjYYHikxCZMFMa41oYHOHO41EeKso',
  authDomain:        'melody-miracle.firebaseapp.com',
  databaseURL:       'https://melody-miracle-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId:         'melody-miracle',
  storageBucket:     'melody-miracle.firebasestorage.app',
  messagingSenderId: '26737059113',
  appId:             '1:26737059113:web:dd9019a0ca7f9968be0338',
};

const ROOT = 'melody-miracle';

// The one series that existed before memberships did
export const FIRST_SERIES = { id: 'weekendbhajansecityhsr', name: 'Weekend Bhajans E-City HSR' };

// Series id: the name without anything but a–z and 0–9. Also the room code prefix.
export function seriesId(name) {
  return (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Firebase keys can't hold dots, so an email's dots become commas (no email has commas)
export function emailKey(email) {
  return (email || '').trim().toLowerCase().replace(/\./g, ',');
}

export function isEmail(s) {
  return /^[^\s@,#$[\]/]+@[^\s@,#$[\]/]+\.[^\s@,#$[\]/]+$/.test(s || '');
}

export class SeriesDirectory {
  // user: null when signed out, which only allows watchList()
  constructor(user) {
    this.user = user;
    this._db  = getDatabase(getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG));
  }

  _ref(path = '') { return ref(this._db, path ? `${ROOT}/${path}` : ROOT); }

  _member(addedBy) {
    const u = this.user;
    return { name: u.displayName || '', email: u.email || '', photo: u.photoURL || '', addedBy, addedAt: Date.now() };
  }

  // ── Which series am I in? ───────────────────────────────────────────────────

  // Last known list, so the app opens at once (and offline)
  cached() {
    try { return JSON.parse(localStorage.getItem(`mm-my-series:${this.user.uid}`)) || []; } catch { return []; }
  }

  // [{ id, name, createdBy }], sorted by name. Rejects if Firebase can't answer.
  async mine() {
    await this.claimInvites();
    const ids  = Object.keys((await get(this._ref(`memberships/${this.user.uid}`))).val() || {});
    const found = await Promise.all(ids.map(id => this._load(id)));
    // Removed from it, or it was deleted: drop the leftover pointer
    const gone = ids.filter((_, i) => !found[i]);
    if (gone.length) await update(this._ref(`memberships/${this.user.uid}`), Object.fromEntries(gone.map(id => [id, null])));
    const list = found.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    this._cache(list);
    this.publish(list).catch(e => console.warn('Series list not updated:', e));
    return list;
  }

  // List this user's series in the public index, where missing
  async publish(list) {
    if (!list.length) return;
    const index = (await get(this._ref('series_index'))).val() || {};
    for (const { id, name } of list) {
      if (index[id] !== name) await update(this._ref('series_index'), { [id]: name });
    }
  }

  _cache(list) {
    try { localStorage.setItem(`mm-my-series:${this.user.uid}`, JSON.stringify(list)); } catch {}
  }

  // Not a member any more: don't open it from the cache next time
  forget(id) { this._cache(this.cached().filter(s => s.id !== id)); }

  async _load(id) {
    const me = (await get(this._ref(`series/${id}/members/${this.user.uid}`))).val();
    if (!me) return null; // removed since
    const meta = (await get(this._ref(`series/${id}/meta`))).val();
    return meta && { id, name: meta.name, file: meta.file || null, createdBy: meta.createdBy || null };
  }

  async claimInvites() {
    const key = emailKey(this.user.email);
    if (!key) return;
    const invites = (await get(this._ref(`invites/${key}`))).val() || {};
    for (const [id, invite] of Object.entries(invites)) {
      await update(this._ref(), {
        [`series/${id}/members/${this.user.uid}`]: this._member(invite.addedBy || ''),
        [`series/${id}/invited/${key}`]: null,
        [`memberships/${this.user.uid}/${id}`]: true,
        [`invites/${key}/${id}`]: null,
      });
      this.cancelRequest(id).catch(() => {}); // they had asked too
    }
  }

  // Calls back whenever someone adds this user to a series
  watchInvites(onInvite) {
    return onValue(this._ref(`invites/${emailKey(this.user.email)}`), s => { if (s.exists()) onInvite(); }, () => {});
  }

  // Calls back when this user is invited to a series, or made a member of one
  // that isn't in known() (a request accepted)
  watchAccess(onAccess, known = () => []) {
    const offs = [
      this.watchInvites(onAccess),
      onValue(this._ref(`memberships/${this.user.uid}`), s => {
        const have = known();
        if (Object.keys(s.val() || {}).some(id => !have.includes(id))) onAccess();
      }, () => {}),
    ];
    return () => offs.forEach(off => off());
  }

  // Calls back once if this user is taken out of the series
  watchRemoved(id, onRemoved) {
    return onValue(this._ref(`series/${id}/members/${this.user.uid}`), s => { if (!s.exists()) onRemoved(); }, () => {});
  }

  // ── The list of all series, and asking to join one ──────────────────────────

  // onList([{ id, name, requested }]), sorted by name. `requested`: this user has
  // asked to join and nobody has answered yet.
  watchList(onList, onError) {
    let index = null;
    const requested = {}, offs = {};
    const emit = () => {
      const ids = Object.keys(index);
      if (this.user && ids.some(id => !(id in requested))) return; // still finding out
      onList(ids.map(id => ({ id, name: index[id], requested: !!requested[id] }))
        .sort((a, b) => a.name.localeCompare(b.name)));
    };
    const offIndex = onValue(this._ref('series_index'), s => {
      index = s.val() || {};
      if (this.user) {
        for (const id of Object.keys(index)) {
          offs[id] ||= onValue(this._ref(`series/${id}/requests/${this.user.uid}`),
            r => { requested[id] = r.exists(); emit(); },
            () => { requested[id] = false; emit(); });
        }
      }
      emit();
    }, onError);
    return () => { offIndex(); Object.values(offs).forEach(off => off()); };
  }

  // The list once: [{ id, name }]
  async names() {
    return Object.entries((await get(this._ref('series_index'))).val() || {})
      .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  async request(id, name) {
    const u = this.user;
    await update(this._ref(`series/${id}/requests`), { [u.uid]: {
      name: (name || u.displayName || '').slice(0, 80), email: u.email || '', photo: u.photoURL || '', requestedAt: Date.now(),
    } });
  }

  // Take back this user's own request, or (for admins) decline someone's
  async cancelRequest(id, uid = this.user.uid) {
    await update(this._ref(`series/${id}/requests`), { [uid]: null });
  }

  // For admins: onRequests([{ uid, name, email, … }]), oldest first
  watchRequests(id, onRequests) {
    return onValue(this._ref(`series/${id}/requests`), s => onRequests(
      Object.entries(s.val() || {}).map(([uid, r]) => ({ ...r, uid })).sort((a, b) => a.requestedAt - b.requestedAt),
    ), () => {});
  }

  async accept(id, { uid, name, email, photo }) {
    const key = emailKey(email);
    await update(this._ref(), {
      [`series/${id}/members/${uid}`]: { name: name || '', email, photo: photo || '', addedBy: this.user.uid, addedAt: Date.now() },
      [`series/${id}/requests/${uid}`]: null,
      [`series/${id}/invited/${key}`]: null,
      [`memberships/${uid}/${id}`]: true,
      [`invites/${key}/${id}`]: null,
    });
  }

  // ── Members ─────────────────────────────────────────────────────────────────

  // onPeople({ members: [{ uid, name, email, … }], invited: [{ key, email, … }] })
  watchPeople(id, onPeople, onError) {
    const now = { members: null, invited: null };
    const emit = () => { if (now.members && now.invited) onPeople(now); };
    const list = (val, k) => Object.entries(val || {}).map(([key, v]) => ({ ...v, [k]: key }));
    const offs = [
      onValue(this._ref(`series/${id}/members`), s => { now.members = list(s.val(), 'uid'); emit(); }, onError),
      onValue(this._ref(`series/${id}/invited`), s => { now.invited = list(s.val(), 'key'); emit(); }, onError),
    ];
    return () => offs.forEach(off => off());
  }

  async add(series, email) {
    const key = emailKey(email);
    const addedBy = this.user.uid;
    await update(this._ref(), {
      [`series/${series.id}/invited/${key}`]: { email: email.trim().toLowerCase(), addedBy, addedAt: Date.now() },
      [`invites/${key}/${series.id}`]: { name: series.name, addedBy },
    });
  }

  async cancelInvite(id, key) {
    await update(this._ref(), { [`series/${id}/invited/${key}`]: null, [`invites/${key}/${id}`]: null });
  }

  // Takes their roles with them
  async remove(id, uid, { isCashier = false } = {}) {
    await update(this._ref(), {
      [`memberships/${uid}/${id}`]: null,
      [`series/${id}/members/${uid}`]: null,
      [`series/${id}/admins/${uid}`]: null,
      [`series/${id}/editors/${uid}`]: null,
      ...(isCashier ? { [`series/${id}/funds/settings/cashier`]: null } : {}),
    });
  }

  // The app admin can add themselves to any series
  async joinAsAppAdmin(id) {
    const uid = this.user.uid;
    await update(this._ref(), {
      [`series/${id}/members/${uid}`]: this._member(uid),
      [`series/${id}/requests/${uid}`]: null,
      [`memberships/${uid}/${id}`]: true,
    });
  }

  // ── Roles ───────────────────────────────────────────────────────────────────

  // Its id and GitHub file stay as they were, so everything saved stays with it
  async renameSeries(series, name) {
    await update(this._ref(), {
      [`series/${series.id}/meta/name`]: name,
      ...(series.file ? {} : { [`series/${series.id}/meta/file`]: series.name }),
      [`series_index/${series.id}`]: name,
    });
  }

  // Calls back with { name, file } now and whenever the series is renamed
  watchName(id, onName) {
    return onValue(this._ref(`series/${id}/meta`), s => {
      const m = s.val();
      if (m?.name) onName({ name: m.name, file: m.file || null });
    }, () => {});
  }

  // onRoles({ admins: { uid: true }, editors: { uid: true }, sync, cashier })
  watchRoles(id, onRoles) {
    const now = {}, paths = { admins: 'admins', editors: 'editors', sync: 'sync', cashier: 'funds/settings/cashier' };
    const offs = Object.entries(paths).map(([key, path]) => onValue(this._ref(`series/${id}/${path}`), s => {
      now[key] = s.val();
      if (Object.keys(now).length < 4) return;
      onRoles({ admins: now.admins || {}, editors: now.editors || {}, sync: !!now.sync, cashier: now.cashier || null });
    }, () => {}));
    return () => offs.forEach(off => off());
  }

  // role: 'admins' | 'editors'
  async setRole(id, role, uid, on) {
    await update(this._ref(`series/${id}/${role}`), { [uid]: on ? true : null });
  }

  async setCashier(id, email) {
    await update(this._ref(`series/${id}/funds/settings`), { cashier: email ? email.toLowerCase() : null });
  }

  // ── GitHub sync ─────────────────────────────────────────────────────────────
  // One token covers the whole repo, so the app admin turns sync on per series.

  async fetchPat(id) { return (await get(this._ref(`series_pat/${id}`))).val(); }

  // App admin: ids of the series with sync on. Read from the series, not from
  // series_pat: a deleted series leaves its entry there, and its name can be reused.
  async syncedSeries() {
    const ids = (await this.names()).map(s => s.id);
    const on = await Promise.all(ids.map(id => get(this._ref(`series/${id}/sync`))));
    return ids.filter((_, i) => on[i].val());
  }

  // App admin: turn sync on (pat) or off (null) for these series
  async setSync(ids, pat) {
    const changes = {};
    for (const id of ids) {
      changes[`series_pat/${id}`] = pat;
      changes[`series/${id}/sync`] = pat ? true : null;
    }
    if (ids.length) await update(this._ref(), changes);
  }

  // Keep this member's name in step with the singer name they chose
  async rename(id, name) {
    await update(this._ref(`series/${id}/members/${this.user.uid}`), { name });
  }

  // ── Series ──────────────────────────────────────────────────────────────────

  // Rejects with code PERMISSION_DENIED when the id is taken (rules don't allow overwriting)
  async create(name) {
    const id = seriesId(name), uid = this.user.uid;
    await update(this._ref(), {
      [`series/${id}`]: {
        meta: { name, createdBy: uid, createdAt: Date.now() },
        members: { [uid]: this._member(uid) },
        admins: { [uid]: true },
      },
      [`memberships/${uid}/${id}`]: true,
    });
    return { id, name, createdBy: uid };
  }

  // Members' own lists drop it by themselves the next time they open the app
  async destroy(id) {
    const invited = (await get(this._ref(`series/${id}/invited`))).val() || {};
    const changes = { [`memberships/${this.user.uid}/${id}`]: null };
    for (const key of Object.keys(invited)) changes[`invites/${key}/${id}`] = null;
    await update(this._ref(), changes);
    await update(this._ref('series'), { [id]: null });
    await update(this._ref('series_index'), { [id]: null }).catch(e => console.warn('Series still listed:', e));
  }
}

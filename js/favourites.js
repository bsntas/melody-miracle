// ─── FavouritesStore ──────────────────────────────────────────────────────────
// Stores per-user bhajan favourites in Firebase Realtime Database.
//
// Data layout:
//   melody-miracle/users/{uid}/favourites/{bhajanId}: true
//
// Required Firebase DB rules (add under "melody-miracle"):
//   "users": {
//     "$uid": {
//       ".read":  "auth != null && auth.uid === $uid",
//       ".write": "auth != null && auth.uid === $uid",
//       "favourites": {
//         "$bhajanId": { ".validate": "newData.val() === true" }
//       }
//     }
//   }
//
// PlaylistStore keeps each user's one Listen playlist alongside, covered by the
// same $uid rule:
//   melody-miracle/users/{uid}/playlist: { items: [bhajanId, …], updatedAt }
// ─────────────────────────────────────────────────────────────────────────────

import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import {
  getDatabase, ref, set, remove, get, onValue,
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

const FAV_BASE = 'melody-miracle/users';

function _getApp() {
  return getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
}

export class FavouritesStore {
  constructor() {
    this._db    = null;
    this._uid   = null;
    this._ids   = new Set();
    this._unsub = null;
  }

  async load(uid, onUpdate) {
    this._uid = uid;
    this._db  = getDatabase(_getApp());
    const favRef = ref(this._db, `${FAV_BASE}/${uid}/favourites`);

    // One-time read so favourites are available immediately
    const snap = await get(favRef);
    this._ids = new Set(Object.keys(snap.val() || {}));

    // Live subscription so changes on other devices propagate
    if (this._unsub) this._unsub();
    this._unsub = onValue(favRef, snapshot => {
      this._ids = new Set(Object.keys(snapshot.val() || {}));
      onUpdate?.(this._ids);
    });

    return this._ids;
  }

  unload() {
    if (this._unsub) { this._unsub(); this._unsub = null; }
    this._uid = null;
    this._db  = null;
    this._ids = new Set();
  }

  isFavourite(bhajanId) {
    return this._ids.has(String(bhajanId));
  }

  get allIds() { return new Set(this._ids); }

  async toggle(bhajanId) {
    if (!this._uid || !this._db) return false;
    const id = String(bhajanId);
    const r  = ref(this._db, `${FAV_BASE}/${this._uid}/favourites/${id}`);
    if (this._ids.has(id)) {
      await remove(r);
      return false; // removed
    } else {
      await set(r, true);
      return true;  // added
    }
  }
}

// ─── PlaylistStore ────────────────────────────────────────────────────────────
// The signed-in user's Listen playlist: an ordered list of bhajan ids, written
// whole on each change (it's short), and watched so other devices' edits arrive.

export class PlaylistStore {
  constructor() {
    this._ref   = null;
    this._unsub = null;
    this.uid    = null;
  }

  // Resolves with the saved items; `onUpdate(items)` then fires on every change
  async load(uid, onUpdate) {
    this.unload();
    this.uid  = uid;
    this._ref = ref(getDatabase(_getApp()), `${FAV_BASE}/${uid}/playlist`);
    const items = PlaylistStore._items((await get(this._ref)).val());
    this._unsub = onValue(this._ref, snap => onUpdate?.(PlaylistStore._items(snap.val())));
    return items;
  }

  unload() {
    if (this._unsub) { this._unsub(); this._unsub = null; }
    this._ref = null;
    this.uid  = null;
  }

  get loaded() { return !!this._ref; }

  async save(items) {
    if (!this._ref) return;
    if (!items.length) await remove(this._ref);
    else await set(this._ref, { items, updatedAt: Date.now() });
  }

  // Firebase hands an array back as an object when keys have gaps
  static _items(val) {
    const items = val?.items;
    const list = Array.isArray(items) ? items : Object.values(items || {});
    return list.filter(id => typeof id === 'string');
  }
}

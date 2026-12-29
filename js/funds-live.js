// ─── FundsLive ────────────────────────────────────────────────────────────────
// A series' funds, in Firebase (rules: firebase-access-rules.json).
//
// Data layout (melody-miracle/series/<seriesId>/funds/):
//   settings              { cashier, rate, startWeek }   cashier: set by an admin (series.js)
//   households/<id>       { name, members[], emails[], since, until }
//   payments/<id>         { household, member, amount, date, weeks, … }
//   pending/<pushId>      receipts waiting for the cashier
//
// Firebase drops empty arrays, but "covers no weeks" and "weeks not worked out
// yet" differ (_fundsNormalize fills in the latter), so a payment's weeks are
// stored as a comma-separated string.
// ─────────────────────────────────────────────────────────────────────────────

import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import {
  getDatabase, ref, push, set, remove, update, onValue,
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

function _getDb() {
  const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
  return getDatabase(app);
}

const _byId = list => Object.fromEntries((list || []).map(({ id, ...rest }) => [id, rest]));
const _list = val => Object.entries(val || {}).map(([id, v]) => ({ ...v, id }));

// App shape → database shape
export function encodeFunds(data) {
  if (!data) return {};
  const { cashier = null, rate = null, rates = null, startWeek = null, households, payments } = data;
  // Through JSON: Firebase refuses undefined values
  return JSON.parse(JSON.stringify({
    settings: { cashier, rate, rates, startWeek },
    households: _byId(households),
    payments: _byId((payments || []).map(p => ({ ...p, weeks: Array.isArray(p.weeks) ? p.weeks.join(',') : null }))),
  }));
}

// Database shape → app shape. No settings yet means no cashier yet.
export function decodeFunds(val) {
  return {
    cashier: null,
    ...(val?.settings || {}),
    households: _list(val?.households).map(h => ({ ...h, members: h.members || [], emails: h.emails || [] })),
    payments: _list(val?.payments)
      .map(p => ({ ...p, weeks: typeof p.weeks === 'string' ? p.weeks.split(',').filter(Boolean) : undefined }))
      .sort((a, b) => (a.recordedAt || '').localeCompare(b.recordedAt || '')),
  };
}

export class FundsLive {
  constructor(seriesId) {
    this._base  = `melody-miracle/series/${seriesId}/funds`;
    this._saved = null;   // funds as last seen in the database (encoded)
    this._unsub = null;
  }

  // onChange(data, pending) fires at once and on every change, from any device.
  // The promise resolves after the first one.
  listen(onChange) {
    return new Promise((resolve, reject) => {
      this._unsub = onValue(ref(_getDb(), this._base), snap => {
        const val = snap.val() || {};
        this._saved = encodeFunds(decodeFunds(val));
        onChange(decodeFunds(val), _list(val.pending));
        resolve();
      }, reject);
    });
  }

  // The funds without any unsaved edits
  current() { return decodeFunds(this._saved); }

  // Writes only the houses, payments and settings that changed, so two people
  // saving at once don't undo each other.
  async save(data, { receipt = null } = {}) {
    const next = encodeFunds(data), prev = this._saved || {}, changes = {};
    const same = (a, b) => _stable(a) === _stable(b);
    if (!same(prev.settings, next.settings)) changes.settings = next.settings;
    for (const kind of ['households', 'payments']) {
      for (const id of new Set([...Object.keys(prev[kind] || {}), ...Object.keys(next[kind] || {})])) {
        const now = next[kind]?.[id] ?? null;
        if (!same(prev[kind]?.[id] ?? null, now)) changes[`${kind}/${id}`] = now;
      }
    }
    if (receipt) changes[`pending/${receipt}`] = null; // approved: gone in the same write
    if (Object.keys(changes).length) await update(ref(_getDb(), this._base), changes);
  }

  // Member submits a pending payment receipt.
  async submitPayment(data) {
    const r = push(ref(_getDb(), `${this._base}/pending`));
    await set(r, { ...data, id: r.key });
    return r.key;
  }

  // Remove a pending entry after approve or reject.
  async removePending(id) {
    await remove(ref(_getDb(), `${this._base}/pending/${id}`));
  }

  destroy() {
    this._unsub?.();
    this._unsub = null;
  }
}

// JSON with sorted keys and no empty values, which Firebase doesn't keep
function _stable(v) {
  return JSON.stringify(v, (_k, x) => {
    if (!x || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.length ? x : undefined;
    return Object.fromEntries(Object.keys(x).sort().filter(k => x[k] != null).map(k => [k, x[k]]));
  });
}

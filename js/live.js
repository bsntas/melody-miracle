// ─── LiveSession ─────────────────────────────────────────────────────────────
// Firebase Realtime Database session sharing — equal-ownership model.
//
// There is no host/observer distinction at the transport layer. All participants
// read state via onValue() and write it directly. The "coordinator"
// concept (who sees play controls, who saves the draft) is a UI-level decision
// enforced in app.js, not here.
//
// Why equal ownership works with Firebase:
//   Trystero/MQTT required one device to be the relay node — that was the host.
//   Firebase is already the central store; no relay is needed. An edit is written as
//   a transaction that merges it, per field and per bhajan entry, into what the room
//   holds by then (mergeLiveState), so people can edit at the same time. Where two
//   change the same field, the last one wins.
//
//   The room also holds `host` { id, uid, name }: who is coordinating. A coordinator
//   that sees another id there steps down.
//
// Freeze / offline behaviour:
//   Each participant tracks their own Firebase WebSocket state via /.info/connected.
//   When a mobile browser backgrounds and drops the WebSocket, onConnectionChange(false)
//   fires so the UI can show a freeze banner. State
//   remains readable (Firebase client cache). onConnectionChange(true) fires on
//   reconnect and Firebase auto-delivers the latest state. No grace timers needed.
//
// Session data is never deleted on a disconnect — only on explicit end()/leave().
//
// Data layout:
//   melody-miracle/series/<seriesId>/rooms/<roomCode>/state       ← full session state
//   melody-miracle/series/<seriesId>/rooms/<roomCode>/host        ← { id, uid, name, since }
//   melody-miracle/series/<seriesId>/rooms/<roomCode>/observers/  ← { joined: ts } per participant
//     Under the series so the rules can keep rooms to its members.
//     (no onDisconnect on observers — a backgrounded device must not reduce the count)
//
// ─── One-time Firebase setup ─────────────────────────────────────────────────
// 1. Create a project at https://console.firebase.google.com
// 2. Build → Realtime Database → Create Database (any region, start in locked mode)
// 3. Go to the Rules tab and replace what's there with firebase-access-rules.json.
// 4. Project Settings → General → Your apps → Add web app → copy values below.
//    The API key is intentionally public; security is enforced by the DB rules above.
//    Note: databaseURL uses a regional subdomain for non-US databases, e.g.
//    https://<projectId>-default-rtdb.asia-southeast1.firebasedatabase.app
// ─────────────────────────────────────────────────────────────────────────────
const FIREBASE_CONFIG = {
  apiKey:            'AIzaSyB5ljPjYYHikxCZMFMa41oYHOHO41EeKso',
  authDomain:        'melody-miracle.firebaseapp.com',
  databaseURL:       'https://melody-miracle-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId:         'melody-miracle',
  storageBucket:     'melody-miracle.firebasestorage.app',
  messagingSenderId: '26737059113',
  appId:             '1:26737059113:web:dd9019a0ca7f9968be0338',
};
// ─────────────────────────────────────────────────────────────────────────────

import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import {
  getDatabase, ref, set, push, remove, get,
  onValue, onChildAdded, onChildRemoved, runTransaction,
  goOffline, goOnline,
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { mergeSession } from './session-sync.js?v=20261229.6';

// roomCode is <seriesId>-YYYY-MM-DD (app.js _roomCode)
const roomPath = code => `melody-miracle/series/${code.replace(/-\d{4}-\d{2}-\d{2}$/, '')}/rooms/${code}`;

function _getDb() {
  if (FIREBASE_CONFIG.apiKey.startsWith('REPLACE_')) {
    throw new Error('Firebase not configured — fill in FIREBASE_CONFIG in js/live.js');
  }
  const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
  return getDatabase(app);
}

// The way Firebase keeps a value: sorted keys, nothing null or empty. Edits are
// compared in this form, so a missing field and a null one count as the same.
function _canon(v) {
  if (v === undefined || v === null || typeof v !== 'object') return v ?? null;
  if (Array.isArray(v)) {
    const list = v.map(_canon).filter(x => x !== null);
    return list.length ? list : null;
  }
  const keys = Object.keys(v).sort().map(k => [k, _canon(v[k])]).filter(([, x]) => x !== null);
  return keys.length ? Object.fromEntries(keys) : null;
}

function _canonState(state) {
  const s = _canon(state) || {};
  if (s.bhajans && !Array.isArray(s.bhajans)) s.bhajans = Object.values(s.bhajans);
  return s;
}

// One person's edit (base → ours) on top of what the room holds now (theirs)
export function mergeLiveState(base, theirs, ours) {
  const [b, t, o] = [base, theirs, ours].map(_canonState);
  const merged = mergeSession(b, t, o);
  if (!t.singers && !o.singers) delete merged.singers; // filled in when the session is saved
  // The automatic closing Aarati: once, and still last after others' additions
  const last = [t, o].some(s => s.bhajans?.at(-1)?.autoAarti);
  const autos = merged.bhajans.filter(e => e.autoAarti);
  if (autos.length > 1 || (last && autos.length && !merged.bhajans.at(-1).autoAarti)) {
    merged.bhajans = [...merged.bhajans.filter(e => !e.autoAarti), autos[0]];
  }
  return _canonState(merged);
}

export class LiveSession {
  // me: { uid, email, name } of this device's user
  // onEnded(state, hosted): someone else ended (state) or discarded (null) the session;
  //   hosted: this device has been its host
  // onHostLost(host): another device ({ uid, name }) is the host now, this one isn't
  constructor({ me, onStateChange, onEnded, onHostLost, onPeerChange, onObserversChange, onConnectionChange, onError }) {
    this.me                 = me || {};
    this.onStateChange      = onStateChange;
    this.onEnded            = onEnded;
    this.onHostLost         = onHostLost || null;
    this.onPeerChange       = onPeerChange;
    this.onObserversChange  = onObserversChange || null;
    this.onConnectionChange = onConnectionChange || null;
    this.onError            = onError;

    this.isHost       = false;  // true for session coordinator; only affects app.js UI
    this.hosted       = false;  // has been the coordinator, even if someone took over
    this.hostInfo     = null;   // { id, uid, name } of the current coordinator
    this.roomCode     = null;
    this.peerCount    = 0;      // live participant count (coordinator display)
    this._id           = Math.random().toString(36).slice(2, 12); // this connection, as host
    this._observers   = new Map(); // key → { key, joined, email?, name? }
    this._db           = null;
    this._stateRef     = null;
    this._presenceRef  = null;   // this participant's own presence node
    this._localState   = null;   // latest known state: what this device's next edit starts from
    this._unsubs       = [];     // listener cleanup functions
    this._obsUnsubs    = [];     // the same, for the observer list (host only)
    this._pendingInit  = false;  // true while host() is resolving the initial get/write
    this._pending      = null;   // { base, state } edited during the _pendingInit window
  }

  // ── Coordinator: create and own the session ───────────────────────────────
  host(sessionState, code) {
    this.isHost       = true;
    this.hosted       = true;
    this.roomCode     = code;
    this._localState  = { phase: 'setup', ...sessionState };
    this._pendingInit = true; // queue edits until the get/write resolves

    try {
      this._db       = _getDb();
      const db       = this._db;
      const sessRef  = ref(db, roomPath(code));
      this._stateRef = ref(db, `${roomPath(code)}/state`);

      const attachListeners = () => {
        this._pendingInit = false;
        if (this._db !== db) return;
        this._watchConnection();
        this._watchState(); // coordinator also listens so participant edits update the UI
        this._watchHost();
        if (this.isHost) this._bindObserverListeners(); // participant count and details
      };

      // Check whether an active session already exists for this room code.
      // If one is found, adopt Firebase as the source of truth rather than
      // overwriting it — this preserves participant edits when the host
      // rejoins or resumes after a page reload.
      get(sessRef)
        .then(snap => {
          if (this._db !== db) { this._pendingInit = false; return; }
          const room = snap.val();
          if (room?.state && room.state.phase !== 'ended') {
            if (room.host?.uid && room.host.uid !== this.me.uid) this._stepDown(room.host);
            else this._writeHost();
            attachListeners();
          } else {
            // No active session — write fresh initial state then attach listeners
            return set(sessRef, { state: this._localState, host: this._hostRecord() }).then(attachListeners);
          }
        })
        .catch(e => {
          this._pendingInit = false;
          this.onError?.(`Failed to start live session: ${e.message}`);
          this._cleanup();
        });

    } catch (e) {
      this._pendingInit = false;
      this.onError?.(`${e.message} — session continues offline.`);
    }

    return code;
  }

  // ── Participant: join an existing session ─────────────────────────────────
  join(code) {
    return new Promise((resolve, reject) => {
      this.roomCode = code;
      this.isHost   = false;

      try {
        this._db = _getDb();
      } catch (e) {
        reject(new Error(e.message));
        return;
      }

      this._stateRef = ref(this._db, `${roomPath(code)}/state`);

      const fail = msg => { clearTimeout(joinTimeout); this._cleanup(); reject(new Error(msg)); };
      let joinTimeout = setTimeout(() => fail('Couldn\'t reach the session. Check your internet connection and try again.'), 30000);

      this._watchState(() => {
        clearTimeout(joinTimeout);
        this._watchConnection();
        this._watchHost();
        this._announce();
        resolve();
      }, () => {
        // The server says there is no such room. Wait a moment, in case it is being opened now.
        clearTimeout(joinTimeout);
        joinTimeout = setTimeout(() => fail('No session is open for that date. Check the date, or ask the host to open it.'), 2000);
      });
    });
  }

  // ── Any participant: take over as coordinator ─────────────────────────────
  // The previous one sees the new host record and becomes a participant.
  claimHost() {
    if (!this._db) return;
    this.isHost = true;
    this.hosted = true;
    if (this._presenceRef) {
      remove(this._presenceRef).catch(() => {});
      this._presenceRef = null;
    }
    this._writeHost();
    this._bindObserverListeners();
  }

  _hostRecord() {
    return { id: this._id, uid: this.me.uid || null, name: this.me.name || null, since: Date.now() };
  }

  _writeHost() {
    this.hostInfo = this._hostRecord();
    set(ref(this._db, `${roomPath(this.roomCode)}/host`), this.hostInfo)
      .catch(e => this.onError?.(`Could not become the host — ${e.message || 'network error'}`));
  }

  _watchHost() {
    this._unsubs.push(onValue(ref(this._db, `${roomPath(this.roomCode)}/host`), snap => {
      const host = snap.val();
      if (!host) return; // hosted by an older version of the app
      this.hostInfo = host;
      if (this.isHost && host.id !== this._id) this._stepDown(host);
    }));
  }

  // Someone else is the host: carry on as a participant
  _stepDown(host) {
    this.isHost   = false;
    this.hostInfo = host;
    this._obsUnsubs.forEach(fn => fn());
    this._obsUnsubs = [];
    this._announce();
    this.onHostLost?.(host);
  }

  // Register own presence so the coordinator sees an accurate count and identity.
  // The Firebase Auth UID is the key: set() on an existing key just updates the node
  // without triggering onChildAdded, so rejoining doesn't produce a duplicate entry.
  _announce() {
    const { uid, email, name } = this.me;
    const data = { joined: Date.now(), ...(email ? { email } : {}), ...(name ? { name } : {}) };
    const all  = `${roomPath(this.roomCode)}/observers`;
    if (uid) {
      this._presenceRef = ref(this._db, `${all}/${uid}`);
      set(this._presenceRef, data).catch(() => {});
    } else {
      this._presenceRef = push(ref(this._db, all), data);
    }
  }

  // ── Any participant: force a reconnect when stuck ────────────────────────
  // Cycles the WebSocket by briefly going offline then online. Safe to call
  // while already disconnected — Firebase will flush queued writes on reconnect.
  reconnect() {
    if (!this._db) return;
    goOffline(this._db);
    setTimeout(() => { if (this._db) goOnline(this._db); }, 300);
  }

  // Latest state seen or written; an edit must be built from this
  get state() { return this._localState; }

  // ── All participants: save an edit ────────────────────────────────────────
  // newState must be built from the state last given to onStateChange. Only what
  // was changed in it is written, merged into what the room holds by then, so
  // edits made at the same time by others are kept.
  updateState(newState) {
    const base = this._localState;
    this._localState = { ...newState };
    if (this._pendingInit) {
      // Written by _watchState() once the room's own state is known
      this._pending = { base: this._pending?.base || base, state: this._localState };
      return;
    }
    this._write(base, this._localState);
  }

  _write(base, ours) {
    const stateRef = this._stateRef;
    const failed = e => {
      // Closing the session cancels edits still on their way; they are in what it wrote
      if (this._stateRef === stateRef) this.onError?.(`Could not save change — ${e.message || 'network error'}`);
    };
    try {
      runTransaction(stateRef, now => {
        if (now === null) return null;         // the room is gone: don't bring it back
        if (now.phase === 'ended') return undefined;
        return mergeLiveState(base, now, ours);
      }).catch(failed);
    } catch (e) {
      failed(e);
    }
  }

  // ── Coordinator: signal session ended, then clean up ──────────────────────
  end() {
    if (!this._stateRef) { this._cleanup(); return; }

    const stateRef   = this._stateRef;
    const sessRef    = ref(this._db, roomPath(this.roomCode));
    const finalState = { ...this._localState, phase: 'ended' };

    this._cleanup(); // first, so our own write isn't taken for someone else's
    // Write 'ended' so participants see a clean close, then remove after a
    // short wait. Non-critical: stale nodes are harmless and date-scoped.
    set(stateRef, finalState)
      .then(() => new Promise(r => setTimeout(r, 3000)))
      .then(() => remove(sessRef))
      .catch(() => {});
  }

  // ── Leave: voluntary exit for coordinator (discard) or participant ─────────
  leave() {
    const presenceRef = this._presenceRef;
    // Coordinator discarding: remove the session so participants know it's gone
    const sessRef = this.isHost && this._db && this.roomCode ? ref(this._db, roomPath(this.roomCode)) : null;
    this._cleanup(); // first, so our own removal isn't taken for someone else's
    if (presenceRef) remove(presenceRef).catch(() => {});
    if (sessRef) remove(sessRef).catch(() => {});
  }

  // ── Detach: disconnect listeners without deleting the Firebase session node ──
  // Use this when backgrounding a session so it stays open for collaborators.
  // Unlike leave(), the session remains discoverable in Open Sessions and retains
  // all bhajans added so far. The coordinator can rejoin later via host().
  detach() {
    if (this._presenceRef) {
      remove(this._presenceRef).catch(() => {}); // remove from observer list
    }
    // Session node is intentionally NOT removed — Firebase state persists.
    this._cleanup();
  }

  // ── Static: the room as it is now, or null ({ state, host, observers }) ───
  // Rejects when offline.
  static async peek(roomCode) {
    return (await get(ref(_getDb(), roomPath(roomCode)))).val();
  }

  // ── Static: remove an orphaned Firebase session node ─────────────────────
  // Call this when discarding a backgrounded session. Unlike leave(), this is
  // invoked without a live connection. If someone else (not `uid`) has become its
  // host, the session stays and their record is returned. Failures are swallowed.
  static async cleanupOrphan(roomCode, uid) {
    if (!roomCode) return null;
    try {
      const room = ref(_getDb(), roomPath(roomCode));
      const host = (await get(ref(_getDb(), `${roomPath(roomCode)}/host`))).val();
      if (host?.uid && host.uid !== uid) return host;
      await remove(room);
    } catch { /* non-critical */ }
    return null;
  }

  // ─────────────────────────────────────────────────────────────────────────

  // Everyone listens to the room's state. end() and leave() stop listening before
  // they write, so an ended or missing room means someone else closed it.
  // onFirst: called once, when the room's state first arrives.
  _watchState(onFirst, onMissing) {
    let seen = false;
    this._unsubs.push(onValue(this._stateRef, snapshot => {
      let state = snapshot.val();
      if (state === null) {
        if (seen) this._closed(null);
        else onMissing?.();
        return;
      }
      if (!seen) {
        seen = true;
        onFirst?.();
      }
      if (state.phase === 'ended') { this._closed(state); return; }
      if (this._pending) {
        // Edits made before the room answered: show them at once, then save them
        const { base, state: ours } = this._pending;
        this._pending = null;
        state = mergeLiveState(base, state, ours);
        this._write(base, ours);
      }
      this._localState = { ...state };
      this.onStateChange(state);
    }));
  }

  _closed(state) {
    const hosted = this.hosted;
    this._cleanup();
    this.onEnded(state, hosted);
  }

  // Track this device's own Firebase WebSocket connection.
  // onConnectionChange(true/false) lets the UI show a freeze banner when offline.
  _watchConnection() {
    if (!this._db || !this.onConnectionChange) return;
    const unsub = onValue(ref(this._db, '.info/connected'), (snap) => {
      this.onConnectionChange(!!snap.val());
    });
    this._unsubs.push(unsub);
  }

  // Attach onChildAdded / onChildRemoved on the observers ref.
  // Tracks count AND per-observer details; fires both onPeerChange and onObserversChange.
  _bindObserverListeners() {
    const obsRef = ref(this._db, `${roomPath(this.roomCode)}/observers`);
    this.peerCount  = 0;
    this._observers = new Map();

    const unsubOA = onChildAdded(obsRef, (snap) => {
      const data     = snap.val() || {};
      const incoming = { key: snap.key, ...data };

      // Deduplicate by email: stale push-key entries from earlier joins (before the
      // UID-key fix, or from a previous join in the same session) produce a second
      // onChildAdded for the same person. Replace the older entry instead of adding
      // a duplicate, keeping the count correct.
      if (incoming.email) {
        for (const [k, o] of this._observers) {
          if (o.email === incoming.email) {
            this._observers.delete(k);
            this.peerCount = Math.max(0, this.peerCount - 1);
            break;
          }
        }
      }

      this._observers.set(snap.key, incoming);
      this.peerCount++;
      this.onPeerChange(this.peerCount);
      this.onObserversChange?.(Array.from(this._observers.values()));
    });
    const unsubOR = onChildRemoved(obsRef, (snap) => {
      if (!this._observers.has(snap.key)) return; // already evicted during dedup
      this._observers.delete(snap.key);
      this.peerCount = Math.max(0, this.peerCount - 1);
      this.onPeerChange(this.peerCount);
      this.onObserversChange?.(Array.from(this._observers.values()));
    });
    this._obsUnsubs.push(unsubOA, unsubOR);
  }

  _cleanup() {
    [...this._unsubs, ...this._obsUnsubs].forEach(fn => fn());
    this._unsubs      = [];
    this._obsUnsubs   = [];
    this._db          = null;
    this._stateRef    = null;
    this._presenceRef = null;
    this._localState   = null;
    this._pending      = null;
    this.hostInfo      = null;
    this._observers   = new Map();
    this.roomCode      = null;
    this.isHost        = false;
    this.peerCount     = 0;
    this._pendingInit  = false;
  }

  get isConnected() { return !!this._db; }
}

// ── List currently open sessions ───────────────────────────────────────────
// Probes each room code with a one-time read and returns those whose state
// exists and has not ended. Uses the per-roomCode Firebase rules.
export async function listOpenSessions(roomCodes) {
  if (!roomCodes.length) return [];
  let db;
  try { db = _getDb(); } catch { return []; }

  const results = await Promise.allSettled(
    roomCodes.map(async code => {
      const snap = await get(ref(db, `${roomPath(code)}/state`));
      const state = snap.val();
      if (!state || state.phase === 'ended') return null;
      return { code, state };
    })
  );

  return results
    .filter(r => r.status === 'fulfilled' && r.value !== null)
    .map(r => r.value);
}

// The Session view with no session open: My Sessions, Open Sessions, a new session, and
// joining, leaving open and picking up sessions.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { formatDate, todayISO, escHtml } from '../store.js?v=20261230.4';
import { localDate } from '../session-base.js?v=20261230.4';
import { LiveSession, listOpenSessions } from '../live.js?v=20261230.4';
import { scoped } from '../session-sync.js?v=20261230.4';

export class SessionHomePart {
  // ─── Background sessions badge (bottom nav Session tab) ──────────────────
  _updateBgBadge() {
    const badge = document.getElementById('bnav-bg-badge');
    if (!badge) return;
    const count = (this._bgSessions || []).length;
    badge.textContent = count || '';
    badge.classList.toggle('hidden', count === 0);
  }

  // ─── Observer bookmark ────────────────────────────────────────────────────
  // When an observer makes an edit, save a lightweight entry to _bgSessions so
  // they can find the session in My Sessions after navigating away or closing
  // the tab. Only added once per session; does not save any session state.
  _saveObserverBookmark(state) {
    const { roomCode, label, series, date } = state || {};
    if (!roomCode) return;
    if (this._bgSessions.some(s => s.roomCode === roomCode)) return;
    this._bgSessions.unshift({ roomCode, label: label || roomCode, series, date: date || todayISO(), isHost: false });
    this._saveBgSessions();
  }

  // ─── Leave an observer bg-session entry ───────────────────────────────────
  // Removes the entry from My Sessions WITHOUT destroying the Firebase node.
  async _leaveBgSession(roomCode) {
    const entry = this._bgSessions.find(s => s.roomCode === roomCode);
    if (!entry) return;
    const label = entry.label || 'this session';
    if (!await this._confirm(
      `Leave "${label}"?`,
      'This removes it from My Sessions. The session stays open — the host can continue without you.',
      'Leave'
    )) return;
    this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
    this._saveBgSessions();
    this._renderSession();
    this._toast(`Left "${label}"`);
  }

  // This series' open live sessions, yesterday to 6 days ahead (upcoming weekends)
  _openRooms() {
    return listOpenSessions(Array.from({ length: 8 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() + i - 1);
      return this._roomCode(localDate(d));
    }));
  }

  _sessionHomeHTML(draft) {
    // Merge draft + backgrounded sessions into a single "My Sessions" list.
    // Three semantically distinct card types are rendered differently:
    //   1. Draft    — an incomplete form submit; not yet connected to Firebase.
    //   2. Host bg  — a session you own, backgrounded; Firebase node is alive.
    //   3. Observer — a session you joined (or edited) but do not own.
    const ownSessions = [];
    if (draft) {
      ownSessions.push({ roomCode: draft.roomCode, label: draft.label, series: draft.series, date: draft.date, isHost: true, _isDraft: true });
    }
    for (const s of (this._bgSessions || [])) {
      if (!draft || s.roomCode !== draft.roomCode) ownSessions.push(s);
    }

    const ownCardsHTML = ownSessions.map(s => {
      const isDraft   = !!s._isDraft;
      const isHost    = s.isHost === true || isDraft;
      const dateStr   = s.date ? escHtml(formatDate(s.date)) : '';

      if (isDraft) {
        return `
        <div class="own-session-card own-session-draft-card">
          <div class="own-session-eyebrow">Draft — not started</div>
          <div class="own-session-top">
            <div class="open-session-label">${escHtml(s.label || s.roomCode)}</div>
          </div>
          <div class="own-session-bottom">
            <div class="open-session-meta">${dateStr}</div>
            <div class="own-session-actions">
              <button class="btn btn-sm btn-warning" data-own-resume="${escHtml(s.roomCode)}" data-own-is-draft="1">Resume</button>
              <button class="btn btn-sm btn-outline" data-own-discard="${escHtml(s.roomCode)}" data-own-is-draft="1">Discard</button>
            </div>
          </div>
        </div>`;
      }

      if (isHost) {
        return `
        <div class="own-session-card">
          <div class="own-session-top">
            <div class="open-session-label">${escHtml(s.label || s.roomCode)}</div>
            <span class="session-role-badge session-role-host">Host</span>
          </div>
          <div class="own-session-bottom">
            <div class="open-session-meta">${dateStr}</div>
            <div class="own-session-actions">
              <button class="btn btn-sm btn-warning" data-own-resume="${escHtml(s.roomCode)}">Resume</button>
              <button class="btn btn-sm btn-outline" data-own-discard="${escHtml(s.roomCode)}">Discard</button>
            </div>
          </div>
        </div>`;
      }

      // Observer card
      return `
        <div class="own-session-card own-session-observer-card">
          <div class="own-session-top">
            <div class="open-session-label">${escHtml(s.label || s.roomCode)}</div>
            <span class="session-role-badge session-role-observer">Participant</span>
          </div>
          <div class="own-session-bottom">
            <div class="open-session-meta">${dateStr}</div>
            <div class="own-session-actions">
              <button class="btn btn-sm btn-outline" data-own-rejoin="${escHtml(s.roomCode)}">Rejoin</button>
              <button class="btn btn-sm btn-outline" data-own-leave="${escHtml(s.roomCode)}">Leave</button>
            </div>
          </div>
        </div>`;
    }).join('');

    return `
      <div class="session-home">
        <div class="session-section">
          <button class="btn btn-primary btn-block" id="btn-session-start">Start a session</button>
          <a href="#history" class="session-home-past">${this.sessions.all().length} past sessions →</a>
        </div>
        <div class="open-sessions-section"${ownSessions.length ? '' : ' hidden'} id="my-sessions-section">
          <div class="open-sessions-header">My Sessions</div>
          <div class="open-sessions-list" id="my-sessions-list">${ownCardsHTML}</div>
        </div>
        <div class="open-sessions-section">
          <div class="open-sessions-header">Open Sessions</div>
          <div id="open-sessions-list" class="open-sessions-list">
            <div class="open-sessions-loading"><span class="open-sessions-spinner"></span> Looking for active sessions…</div>
          </div>
        </div>
        <div class="session-home-actions" style="margin-top:0.25rem">
          <button class="btn btn-outline btn-block" id="btn-session-join">Join by Date →</button>
        </div>
      </div>`;
  }

  _bindSessionHome(draft) {
    document.getElementById('btn-session-join')?.addEventListener('click', () => this._openJoinModal());
    document.getElementById('btn-session-start')?.addEventListener('click', () => this._openNewSession());
    document.querySelector('.session-home-past')?.addEventListener('click', () => { this._historyBackTo = '#session'; });
    document.querySelectorAll('[data-own-resume]').forEach(btn => {
      const roomCode = btn.dataset.ownResume;
      const isDraft = btn.dataset.ownIsDraft === '1';
      btn.addEventListener('click', () => isDraft ? this._resumeDraftSession(draft) : this._resumeBgSession(roomCode));
    });
    document.querySelectorAll('[data-own-rejoin]').forEach(btn =>
      btn.addEventListener('click', () => this._joinSessionWithCode(btn.dataset.ownRejoin))
    );
    document.querySelectorAll('[data-own-discard]').forEach(btn => {
      const roomCode = btn.dataset.ownDiscard;
      const isDraft = btn.dataset.ownIsDraft === '1';
      btn.addEventListener('click', () => isDraft ? this._discardDraftFromHome(draft) : this._discardBgSession(roomCode));
    });
    document.querySelectorAll('[data-own-leave]').forEach(btn =>
      btn.addEventListener('click', () => this._leaveBgSession(btn.dataset.ownLeave))
    );

    this._loadOpenSessions();
    // Keep the Open Sessions list fresh: re-probe Firebase every 30 s so a session
    // that starts after this page loaded still appears without a manual refresh.
    clearInterval(this._openSessionsInterval);
    this._openSessionsInterval = setInterval(() => this._loadOpenSessions(), 30_000);
  }

  async _loadOpenSessions() {
    const el = document.getElementById('open-sessions-list');
    if (!el) return;

    const draft = this.sessions.getDraft();
    // Codes already shown in My Sessions via local storage (draft + bgSessions)
    const ownCodes = new Set([
      ...(draft?.roomCode ? [draft.roomCode] : []),
      ...(this._bgSessions || []).map(s => s.roomCode),
    ]);

    try {
      const open = await this._openRooms();

      if (!el.isConnected) return;

      // Sessions not already tracked in My Sessions (draft or bgSessions)
      const joinable = open.filter(({ code }) => !ownCodes.has(code));

      if (!joinable.length) {
        el.innerHTML = '<div class="open-sessions-empty">No other active sessions right now</div>';
        return;
      }

      el.innerHTML = joinable.map(({ code, state }) => `
        <div class="open-session-card" data-code="${escHtml(code)}" role="button" tabindex="0">
          <div class="open-session-info">
            <div class="open-session-label">${escHtml(state.label || code)}</div>
            <div class="open-session-meta">
              <span class="live-dot"></span>
              ${state.phase === 'playing' ? 'Playing now' : 'In setup'}
              · ${escHtml(formatDate(state.date || ''))}
            </div>
          </div>
          <span class="open-session-join">Join →</span>
        </div>`).join('');

      el.querySelectorAll('.open-session-card').forEach(btn => {
        btn.addEventListener('click', () => this._joinSessionWithCode(btn.dataset.code));
      });
    } catch {
      const el2 = document.getElementById('open-sessions-list');
      if (el2?.isConnected) el2.innerHTML = '<div class="open-sessions-empty">Could not check for active sessions</div>';
    }
  }

  // ─── New Session Modal ────────────────────────────────────────────────────

  async _openNewSession(backdated = false) {
    if (!await this._warnNoPat('This session')) return;

    // If a session is currently live, background it before starting a new one.
    if (this.liveState) {
      const label = this.liveState.label || 'the current session';
      if (!await this._confirm(
        `"${label}" is active`,
        'It will be moved to My Sessions so you can start a new one.',
        'Continue'
      )) return;
      this._backgroundSession();
    } else {
      // No active liveState but there may be an orphaned draft (user navigated away
      // from a session without ending it). Guard it so the draft isn't silently
      // overwritten when starting a new session from the home screen.
      const draft = this.sessions.getDraft();
      if (draft?.roomCode) {
        if (this._bgSessions.some(s => s.roomCode === draft.roomCode)) {
          // Already tracked in My Sessions — just clear the stale draft, no prompt needed.
          this.sessions.clearDraft();
        } else {
          const label = draft.label || 'a previous session';
          if (!await this._confirm(
            `"${label}" was not ended`,
            'Move it to My Sessions before starting a new one?',
            'Move to My Sessions'
          )) return;
          this._parkDraft();
        }
      }
    }

    this._sfIsBackdated = backdated;

    const dateInput = document.getElementById('sf-date');
    if (dateInput) dateInput.value = todayISO();

    document.getElementById('sf-time-group').style.display = backdated ? '' : 'none';
    document.getElementById('sf-backdated-note').style.display = backdated ? '' : 'none';

    document.getElementById('btn-mform-submit').textContent = backdated ? 'Add Session' : 'Start Session';
    document.getElementById('mform-title').textContent = backdated ? 'Add Past Session' : 'New Session';

    this._openModal('modal-session-form');
    setTimeout(() => document.getElementById('sf-date')?.focus(), 100);
  }

  _submitSessionForm() {
    const series    = this.series.name;
    const backdated = this._sfIsBackdated;

    const date = document.getElementById('sf-date')?.value;
    if (!date) { this._toast('Please set a date', 'error'); return; }

    this._closeModal('modal-session-form');

    const roomCode = this._roomCode(date);

    // By date, not just id: older sessions have other ids, and a session's date can change
    const onDate = this.sessions.onDate(date);
    const taken  = onDate || this.sessions.get(roomCode);
    if (taken) {
      this._toast(onDate ? 'A session on this date already exists'
        : `The session first made for this date is now dated ${formatDate(taken.date)}`, 'warn');
      location.hash = `#session-detail/${taken.id}`;
      return;
    }

    if (backdated) {
      this.sessions.save({
        id: roomCode, label: series, series, date, roomCode,
        singers: [], bhajans: [],
        status: 'completed', isBackdated: true,
        createdAt: new Date().toISOString(),
        startTime: document.getElementById('sf-start-time')?.value || null,
        duration: null,
      }, { local: true });
      location.hash = `#session-detail/${roomCode}`;
    } else {
      // Live session
      this._startLiveSession({
        id: roomCode, label: series, series, date, roomCode,
        singers: [], bhajans: [],
        status: 'live', isBackdated: false,
        createdAt: new Date().toISOString(),
        startTime: document.getElementById('sf-start-time')?.value || null,
        duration: null,
      });
    }
  }

  // Can a session kept on this device be opened again? Its room may be gone: ended or
  // discarded on another device. Then it's not started again without asking.
  async _canReopen({ id, roomCode, label, date }) {
    let room;
    try { room = await LiveSession.peek(roomCode); }
    catch { return true; } // offline: open this device's copy
    if (room?.state && room.state.phase !== 'ended') return true;

    const saved = this.sessions.get(id || roomCode);
    if (saved) {
      this._clearDraft(roomCode);
      this._dropBgSession(roomCode);
      this._toast('This session has ended and is in the history');
      location.hash = `#session-detail/${encodeURIComponent(saved.id)}`;
      return false;
    }
    if (date && this.sessions.onDate(date)) {
      this._toast('There is already a session on this date in the history', 'warn');
      return false;
    }
    return this._confirm(`"${label || 'This session'}" is closed`,
      'It was ended or discarded on another device. You can open it again from the copy on this device.',
      'Open again');
  }

  // The device keeps one draft. Before session `code` takes its place, the draft of
  // another one moves to My Sessions.
  _parkDraft(code = null) {
    const draft = this.sessions.getDraft();
    if (!draft?.roomCode || draft.roomCode === code) return;
    this._bgSessions = this._bgSessions.filter(s => s.roomCode !== draft.roomCode);
    this._bgSessions.unshift({ roomCode: draft.roomCode, label: draft.label, series: draft.series, date: draft.date || todayISO(), isHost: true, snapshot: draft });
    this._saveBgSessions();
    this.sessions.clearDraft();
  }

  _clearDraft(code) {
    if (this.sessions.getDraft()?.roomCode === code) this.sessions.clearDraft();
  }

  _dropBgSession(roomCode) {
    this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
    this._saveBgSessions();
  }

  async _resumeDraftSession(draft) {
    if (!await this._canReopen(draft)) return;
    const sessionData = { ...draft, status: 'live' };
    // Pass resuming:true so host() checks Firebase first and won't overwrite
    // participant edits. Phase and bhajans are delivered via onStateChange once
    // Firebase resolves; no manual updateState() call needed here.
    this._startLiveSession(sessionData, { resuming: true });
    this._toast('Session resumed', 'success');
  }

  // ─── Join Session ─────────────────────────────────────────────────────────

  _openJoinModal() {
    document.getElementById('mjoin-date').value = todayISO();
    this._openModal('modal-join-session');
    setTimeout(() => document.getElementById('mjoin-date').focus(), 100);
  }

  _joinSession() {
    const date = document.getElementById('mjoin-date').value;
    if (!date) { this._toast('Please select a date', 'error'); return; }
    this._closeModal('modal-join-session');
    this._joinSessionWithCode(this._roomCode(date));
  }

  async _joinSessionWithCode(code) {
    const el = document.getElementById('session-content');
    el.innerHTML = `<div class="connecting-state">
      <div class="connecting-spinner"></div>
      <p>Connecting to session <strong>${escHtml(code)}</strong>…</p>
    </div>`;
    location.hash = '#session';

    const live = this._newLive();
    this.liveState = null;
    try {
      await live.join(code);
    } catch (err) {
      if (this.live !== live) return; // left meanwhile
      this._toast(err.message, 'error');
      this.live = null;
      if (document.getElementById('view-session').classList.contains('active')) this._renderSession();
    }
  }

  _backgroundSession({ silent = false } = {}) {
    const label    = this.liveState?.label || 'Session';
    const roomCode = this.live?.roomCode;
    const series   = this.liveState?.series || null;
    const date     = this.liveState?.date || todayISO();
    const isHost   = this.live?.isHost ?? true; // capture before this.live is nulled
    // Snapshot the current state so Resume can seed the local view before Firebase replies.
    const snapshot = this.liveState ? { ...this.liveState } : null;

    this._releaseWakeLock();
    this.live?.detach();
    this.live = null;
    this.liveState = null;
    this._updateLiveRibbon();

    // Track so the session can be resumed or discarded later even after the
    // localStorage draft is overwritten by a new session.
    if (roomCode) {
      this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
      this._bgSessions.unshift({ roomCode, label, series, date, isHost, snapshot });
      this._saveBgSessions();
    }
    // Clear the draft so a stale localStorage entry doesn't trigger the
    // "was not ended" confirm when starting a new session. Resume rebuilds
    // from Firebase via _resumeBgSession(), so the draft is not needed. (Leaving a
    // session joined as a participant keeps the draft of this device's own.)
    this._clearDraft(roomCode);

    document.getElementById('bnav-session-icon').classList.remove('is-live');
    if (!silent) {
      this._renderSession();
      this._toast(`"${label}" is open — others can join from Open Sessions`);
    }
  }

  _saveBgSessions() {
    if (this._bgSessions.length > 10) this._bgSessions = this._bgSessions.slice(0, 10);
    try { localStorage.setItem(scoped('mm-bg-sessions'), JSON.stringify(this._bgSessions)); } catch {}
    this._updateBgBadge();
  }

  async _cleanupExpiredBgSessions() {
    if (!this._bgSessions.length) return;
    // Keep sessions within the Open Sessions probe window (yesterday through +6 days).
    // Anything older than 2 days ago is outside the window and can never be
    // discovered or joined — remove its Firebase node to prevent orphans.
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 2);
    const cutoff = localDate(cutoffDate);
    // Entries without a date are also treated as expired (no way to verify they're current).
    const expired = this._bgSessions.filter(s => !s.date || s.date < cutoff);
    if (!expired.length) return;
    this._bgSessions = this._bgSessions.filter(s => s.date && s.date >= cutoff);
    this._saveBgSessions();
    // Only clean up Firebase nodes for host-owned sessions; observer entries don't own the node.
    await Promise.allSettled(expired.filter(s => s.isHost !== false).map(s => LiveSession.cleanupOrphan(s.roomCode, this.auth?.currentUser?.uid)));
  }

  async _resumeBgSession(roomCode) {
    const entry = this._bgSessions.find(s => s.roomCode === roomCode);
    if (!entry || !await this._canReopen({ id: entry.snapshot?.id, ...entry })) return;
    // Seed from the snapshot so the UI is populated immediately; Firebase then
    // overwrites with authoritative state once the connection is established.
    const sessionData = entry.snapshot ? { ...entry.snapshot } : {
      id: entry.roomCode,
      roomCode: entry.roomCode,
      label: entry.label,
      series: entry.series,
      date: entry.date,
      status: 'live',
      phase: 'setup',
      bhajans: [],
    };
    // Remove from background list — it becomes the foreground session, so the
    // badge count must not include it (avoids red dot + count clashing on the tab).
    this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
    this._saveBgSessions();
    this._startLiveSession(sessionData, { resuming: true });
    this._toast('Session resumed', 'success');
  }

  async _discardBgSession(roomCode) {
    const entry = this._bgSessions.find(s => s.roomCode === roomCode);
    if (!entry) return;
    const label = entry.label || 'this session';
    if (!await this._confirm(
      `Discard "${label}"?`,
      'This will close the session for all collaborators. Bhajans will not be saved.',
      'Discard', { danger: true }
    )) return;
    this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
    this._saveBgSessions();
    // Only the host owns the Firebase node; observers must never destroy it.
    const host = entry.isHost !== false && await LiveSession.cleanupOrphan(roomCode, this.auth?.currentUser?.uid);
    this._renderSession();
    this._toast(host ? `Removed from your sessions. ${host.name || 'Someone else'} is hosting "${label}" now, so it stays open` : `"${label}" discarded`);
  }

  async _discardDraftFromHome(draft) {
    if (!draft) return;
    const label = draft.label || 'this session';
    const bhCount = (draft.bhajans || []).length;
    const body = bhCount
      ? `${bhCount} bhajan${bhCount !== 1 ? 's' : ''} will not be saved.`
      : 'Nothing will be saved.';
    if (!await this._confirm(`Discard "${label}"?`, body, 'Discard', { danger: true })) return;
    this.sessions.clearDraft();
    this._bgSessions = (this._bgSessions || []).filter(s => s.roomCode !== draft.roomCode);
    this._saveBgSessions();
    const host = await LiveSession.cleanupOrphan(draft.roomCode, this.auth?.currentUser?.uid);
    this._renderSession();
    this._toast(host ? `Removed from your sessions. ${host.name || 'Someone else'} is hosting "${label}" now, so it stays open` : `"${label}" discarded`);
  }
}

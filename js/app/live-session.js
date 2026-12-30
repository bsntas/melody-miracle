// The Session view: hosting a live session or taking part in one.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { genId, formatDate, todayISO, escHtml } from '../store.js?v=20261230.4';
import { GitHubStore } from '../github-store.js?v=20261230.4';
import { LiveSession } from '../live.js?v=20261230.4';
import { AARTI_ID, _isAutoAarti, entrySingers, splitDeities, ICONS } from './shared.js?v=20261230.4';

export class LiveSessionPart {
  _bindSession() {
    // Session form modal
    document.getElementById('mform-close')?.addEventListener('click', () => this._closeModal('modal-session-form'));
    document.getElementById('btn-mform-cancel')?.addEventListener('click', () => this._closeModal('modal-session-form'));
    document.getElementById('modal-session-form')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-session-form')) this._closeModal('modal-session-form');
    });
    document.getElementById('btn-mform-submit')?.addEventListener('click', () => this._submitSessionForm());

    // Join modal
    document.getElementById('mjoin-close')?.addEventListener('click', () => this._closeModal('modal-join-session'));
    document.getElementById('btn-mjoin-cancel')?.addEventListener('click', () => this._closeModal('modal-join-session'));
    document.getElementById('btn-mjoin-join')?.addEventListener('click', () => this._joinSession());
    document.getElementById('mjoin-date')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') this._joinSession();
    });
    document.getElementById('modal-join-session')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-join-session')) this._closeModal('modal-join-session');
    });

    // Observer list modal
    document.getElementById('mobservers-close')?.addEventListener('click', () => this._closeModal('modal-observers'));
    document.getElementById('btn-mobservers-done')?.addEventListener('click', () => this._closeModal('modal-observers'));
    document.getElementById('modal-observers')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-observers')) this._closeModal('modal-observers');
    });
  }

  _bindSessionContent() {
    // Persistent delegated listeners on the stable session container.
    // Per-element listeners attached during _renderLiveSession are lost whenever Firebase
    // triggers a re-render (onStateChange → innerHTML replaced). Delegation on #session-content
    // (which is never replaced, only its children are) survives every re-render.
    const sessionContent = document.getElementById('session-content');

    // Click anywhere on a bhajan entry in view mode → open bhajan detail modal.
    sessionContent?.addEventListener('click', e => {
      if (e.target.closest('.session-offline-banner')) {
        this.live?.reconnect();
        return;
      }
      const removeBtn = e.target.closest('.entry-action-btn[data-action="remove"]');
      if (removeBtn) { this._removeBhajanEntry(removeBtn.dataset.entryId); return; }
      if (this._liveEditMode) return;
      // (the one playing opens from its title only: it holds the lyrics and their switch)
      const entry = e.target.closest('.session-bhajan-entry[data-entry-id], .session-entry-playing .entry-title');
      if (!entry) return;
      const st = this.liveState;
      if (!st) return;
      const bhajans = st.bhajans || [];
      const entryData = bhajans.find(b => b.id === entry.dataset.entryId);
      if (!entryData) return;
      const bhajanIds = bhajans.map(b => b.bhajan_id);
      const idx = bhajans.findIndex(b => b.id === entry.dataset.entryId);
      this._openBhajanModal(entryData.bhajan_id, { bhajans: bhajanIds, index: idx });
    });

    // Swipe-to-remove in edit mode: horizontal left swipe on a bhajan entry deletes it.
    {
      let swipeEl = null, contentEl = null, startX = 0, startY = 0, swiping = false, armed = false;

      const onSwipeMove = (e) => {
        if (!swipeEl) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!swiping) {
          if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
          if (Math.abs(dx) >= Math.abs(dy)) {
            swiping = true;
          } else {
            swipeEl = null; contentEl = null; return; // vertical scroll wins
          }
        }
        e.preventDefault();
        const clamped = Math.min(0, dx);
        contentEl.style.transition = 'none';
        contentEl.style.transform = `translateX(${clamped}px)`;
        const wasArmed = armed;
        armed = clamped < -90;
        if (armed !== wasArmed) swipeEl.classList.toggle('swipe-delete-armed', armed);
      };

      const onSwipeEnd = () => {
        document.removeEventListener('pointermove', onSwipeMove);
        document.removeEventListener('pointerup', onSwipeEnd);
        document.removeEventListener('pointercancel', onSwipeCancel);
        if (!swipeEl) return;
        const el = swipeEl, cel = contentEl, del = armed;
        swipeEl = null; contentEl = null; swiping = false; armed = false;
        if (del) {
          const entryId = el.dataset.entryId;
          cel.style.transition = 'transform 0.18s ease-out';
          cel.style.transform = 'translateX(-110%)';
          setTimeout(() => {
            el.style.transition = 'max-height 0.18s ease, padding-top 0.18s ease, padding-bottom 0.18s ease';
            el.style.overflow = 'hidden';
            el.style.maxHeight = el.offsetHeight + 'px';
            el.offsetHeight; // force reflow
            el.style.maxHeight = '0';
            el.style.paddingTop = '0';
            el.style.paddingBottom = '0';
            setTimeout(() => this._removeBhajanEntry(entryId), 200);
          }, 170);
        } else {
          cel.style.transition = 'transform 0.25s ease';
          cel.style.transform = '';
          el.classList.remove('swipe-delete-armed');
        }
      };

      const onSwipeCancel = () => {
        document.removeEventListener('pointermove', onSwipeMove);
        document.removeEventListener('pointerup', onSwipeEnd);
        document.removeEventListener('pointercancel', onSwipeCancel);
        if (swipeEl) {
          contentEl.style.transition = 'transform 0.25s ease';
          contentEl.style.transform = '';
          swipeEl.classList.remove('swipe-delete-armed');
          swipeEl = null; contentEl = null; swiping = false; armed = false;
        }
      };

      sessionContent?.addEventListener('pointerdown', e => {
        if (!this._liveEditMode) return;
        if (e.target.closest('.drag-handle')) return;
        const entry = e.target.closest('.session-bhajan-entry[data-entry-id]');
        if (!entry) return;
        const cel = entry.querySelector('.entry-content');
        if (!cel) return;
        swipeEl = entry;
        contentEl = cel;
        startX = e.clientX;
        startY = e.clientY;
        swiping = false;
        armed = false;
        document.addEventListener('pointermove', onSwipeMove, { passive: false });
        document.addEventListener('pointerup', onSwipeEnd);
        document.addEventListener('pointercancel', onSwipeCancel);
      }, { passive: true });
    }

    if (sessionContent) {
      // A redraw put off while an entry was being edited (_onLiveStateChange)
      sessionContent.addEventListener('focusout', () => setTimeout(() => this._liveCatchUp(), 50));
      this._bindReorder(sessionContent, {
        list: () => this.liveState?.bhajans || [],
        save: bhajans => {
          this._applyLiveEdit({ ...this.liveState, bhajans });
          this._renderSession();
        },
        done: () => this._liveCatchUp(),
      });
    }
    this._bindReorder(document.getElementById('session-detail-content'), {
      list: () => this.sessions.get(this._detailSessionId)?.bhajans || [],
      save: bhajans => {
        this.sessions.save({ ...this.sessions.get(this._detailSessionId), bhajans }, { local: true });
        this._renderSessionDetail(this._detailSessionId);
      },
    });
  }

  // ─── Session View ─────────────────────────────────────────────────────────

  _renderSession() {
    clearInterval(this._openSessionsInterval);
    const el = document.getElementById('session-content');

    if (this.liveState) {
      this._renderLiveSession(el);
    } else {
      // Check for draft
      const draft = this.sessions.getDraft();
      el.innerHTML = this._sessionHomeHTML(draft);
      this._bindSessionHome(draft);
    }
  }

  _renderLiveSession(el) {
    this._liveRedraw = false;
    const st = this.liveState;
    const isHost = this.live?.isHost;
    const phase = st.phase || 'setup';
    const isPlaying = phase === 'playing';
    if (isPlaying) this._liveEditMode = false; // whoever started it, there is nothing to edit now
    const displayBhajans = st.bhajans || [];
    const count = displayBhajans.filter(e => !_isAutoAarti(e)).length;

    const refocus = this._keepHandleFocus(el);
    el.innerHTML = `
      <div class="live-session-view">
        <button class="session-offline-banner" aria-live="polite" title="Tap to retry connection">${ICONS.refresh} Reconnecting… · Tap to retry</button>
        ${!isHost ? `<div class="observer-meta">
          <span class="observer-meta-role">${isPlaying ? ICONS.eye : ICONS.editSm} Participant</span>
          <button class="btn btn-sm btn-outline" id="btn-claim-host">Become host</button>
        </div>` : ''}

        ${(() => {
          const deityTally = {};
          for (const e of displayBhajans.filter(x => !_isAutoAarti(x))) {
            const d = splitDeities(e.bhajan_deity)[0];
            if (d) deityTally[d] = (deityTally[d] || 0) + 1;
          }
          const deityPillsHTML = Object.entries(deityTally)
            .sort((a, b) => b[1] - a[1])
            .map(([deity, count]) => {
              const slug = this._deitySlug(deity);
              return `<span class="deity-pill deity-${slug}">${escHtml(deity)}${count > 1 ? ` ×${count}` : ''}</span>`;
            }).join('');
          return `
        <button class="btn-live-back" id="btn-live-back" aria-label="Background session and go back">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
          Back
        </button>
        <div class="live-header">
          <div class="live-header-top">
            <div>
              <div class="live-session-label">${escHtml(st.label || 'Bhajan Session')}</div>
              <div class="live-session-date">${formatDate(st.date)}</div>
            </div>
            <div class="live-header-right">
              ${isHost ? (() => { const n = this.live?.peerCount || 0; return `<button class="btn-observer-count" id="btn-observer-count" title="See who has joined">${n} participant${n !== 1 ? 's' : ''}</button>`; })() : ''}
            </div>
          </div>
          ${deityPillsHTML ? `<div class="deity-summary-strip">${deityPillsHTML}</div>` : ''}
        </div>`;
        })()}

        ${!isPlaying ? `<div class="session-setup-bar">
          <button class="btn btn-primary btn-sm" id="btn-add-bhajan-live">+ Add Bhajan</button>
          ${isHost ? `<button class="btn btn-success btn-sm" id="btn-start-playing" ${displayBhajans.length === 0 ? 'disabled' : ''}>▶ Start</button>` : ''}
        </div>` : ''}
        ${isHost && !isPlaying ? `<div class="session-mgmt-links">
          <button class="btn-link-muted" id="btn-end-session">Save &amp; Close</button>
          <span aria-hidden="true">·</span>
          <button class="btn-link-muted" id="btn-background-session" title="Leave open for others to add bhajans while you manage another series">Background</button>
          <span aria-hidden="true">·</span>
          <button class="btn-link-muted btn-link-danger" id="btn-discard-session">Discard</button>
        </div>` : ''}

        <div class="section-header section-header-flush">
          <h3 class="section-title">${isPlaying ? 'Sequence' : 'Bhajans'} (${count})</h3>
          ${!isPlaying ? `<button class="btn btn-ghost btn-sm btn-icon-text" id="btn-live-edit-toggle">${this._liveEditMode ? `${ICONS.check} Done` : `${ICONS.pencil} Edit`}</button>` : ''}
        </div>
        <div class="session-bhajans-list" id="live-bhajans-list">
          ${this._sessionBhajansHTML(displayBhajans, phase, this._liveEditMode)}
        </div>

        ${!isHost ? '<div class="session-offline-note">Live updates as bhajans are added</div>' : ''}
        ${isPlaying && isHost ? (() => {
          const bh = st.bhajans || [];
          const ci = bh.findIndex(e => e.id === st.currentBhajan);
          return `
        <div class="playing-float-pill">
          <button class="float-nav-btn" id="btn-float-prev" ${ci > 0 ? '' : 'disabled'} title="Previous bhajan">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <div class="float-pill-center">
            <button class="float-ctrl-btn" id="btn-float-setup" title="Return to setup mode" aria-label="Return to setup mode">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>
            </button>
            <span class="float-divider" aria-hidden="true">·</span>
            <button class="float-ctrl-btn float-ctrl-danger" id="btn-float-end" title="End and save session" aria-label="End and save session">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
            </button>
          </div>
          <button class="float-nav-btn" id="btn-float-next" ${ci >= bh.length - 1 ? 'disabled' : ''} title="Next bhajan">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        </div>
        <div class="playing-float-spacer"></div>`;
        })() : ''}
      </div>`;
    refocus();

    // Singer avatar clicks (compact header strip)
    document.querySelectorAll('.singer-avatar-sm.clickable').forEach(av => {
      av.addEventListener('click', () => {
        location.hash = `#singer/${encodeURIComponent(av.dataset.singer)}`;
      });
    });

    // Singer chip clicks (kept for any remaining full chips)
    document.querySelectorAll('.singer-chip.clickable').forEach(chip => {
      chip.addEventListener('click', () => {
        location.hash = `#singer/${encodeURIComponent(chip.dataset.singer)}`;
      });
    });

    // Bhajan title / full-row click → handled by persistent delegated listener in _bindSessionContent().

    document.getElementById('btn-claim-host')?.addEventListener('click', async () => {
      this._claimHost();
    });

    document.getElementById('btn-observer-count')?.addEventListener('click', () => {
      this._showObserverList();
    });

    document.getElementById('btn-live-back')?.addEventListener('click', () => {
      this._backgroundSession();
    });

    document.getElementById('btn-add-bhajan-live')?.addEventListener('click', () => this._openAddBhajanModal());
    this._bindLyricsScript(document.querySelector('#live-bhajans-list .session-entry-playing'));

    if (!isPlaying) {
      document.getElementById('btn-live-edit-toggle')?.addEventListener('click', async () => {
        this._liveEditMode = !this._liveEditMode;
        this._renderLiveSession(el);
      });
      if (isHost) {
        document.getElementById('btn-discard-session')?.addEventListener('click', () => this._discardSession());
        document.getElementById('btn-background-session')?.addEventListener('click', () => this._backgroundSession());
      }

      // Drag-reorder and remove-button clicks are handled by persistent delegated
      // listeners bound to #session-content in _bindSessionContent(), so no per-element binding here.

      if (this._liveEditMode) {
        document.querySelectorAll('#live-bhajans-list .pitch-editable').forEach(pitchEl => {
          pitchEl.addEventListener('click', e => {
            e.stopPropagation();
            this._inlinePitchEdit(pitchEl, pitchEl.dataset.entryId, 'live');
          });
        });

        document.querySelectorAll('#live-bhajans-list .notes-editable').forEach(notesEl => {
          notesEl.addEventListener('click', e => {
            e.stopPropagation();
            this._inlineNotesEdit(notesEl, notesEl.dataset.entryId, 'live');
          });
        });

        document.querySelectorAll('#live-bhajans-list .singer-editable').forEach(singerEl => {
          singerEl.addEventListener('click', e => {
            e.stopPropagation();
            this._inlineSingerEdit(singerEl, singerEl.dataset.entryId, 'live');
          });
        });
      }

      // Setup controls: host only
      if (isHost) {
        document.getElementById('btn-start-playing').addEventListener('click', () => this._startPlaying());
        document.getElementById('btn-end-session').addEventListener('click', () => this._confirmEndSession());
      }
    } else {
      // Playing phase — controls in floating pill (host only)
      if (isHost) {
        document.getElementById('btn-float-prev')?.addEventListener('click', () => this._prevBhajan());
        document.getElementById('btn-float-next')?.addEventListener('click', () => this._nextBhajan());
        document.getElementById('btn-float-setup')?.addEventListener('click', () => this._exitPlay());
        document.getElementById('btn-float-end')?.addEventListener('click', () => this._confirmEndSession());
      }
    }

    document.getElementById('bnav-session-icon').classList.add('is-live');
  }

  // ─── Observer count helpers ───────────────────────────────────────────────

  _updateObserverCount(count) {
    const n     = count ?? this.live?.peerCount ?? 0;
    const label = `${n} participant${n !== 1 ? 's' : ''}`;
    const btn   = document.getElementById('btn-observer-count');
    if (btn) btn.textContent = label;
  }

  _renderObserverListBody(body) {
    const observers = this._liveObservers;
    if (!observers.length) {
      body.innerHTML = '<p class="observer-list-empty">No one has joined yet.</p>';
      return;
    }
    const now = Date.now();
    body.innerHTML = observers.map(o => {
      const displayName = o.name || o.email || 'Anonymous';
      const initials    = displayName.slice(0, 2).toUpperCase();
      const minutesAgo  = Math.max(0, Math.round((now - (o.joined || now)) / 60000));
      const joinedLabel = minutesAgo === 0 ? 'Just joined' : `${minutesAgo}m ago`;
      return `
        <div class="observer-list-item">
          <div class="observer-list-avatar">${escHtml(initials)}</div>
          <div class="observer-list-info">
            <div class="observer-list-name">${escHtml(displayName)}</div>
            ${o.email && o.name ? `<div class="observer-list-email">${escHtml(o.email)}</div>` : ''}
          </div>
          <div class="observer-list-time">${escHtml(joinedLabel)}</div>
        </div>`;
    }).join('');
  }

  _showObserverList() {
    const n     = this._liveObservers.length;
    const title = document.getElementById('mobservers-title');
    const body  = document.getElementById('mobservers-body');
    if (title) title.textContent = `Participants (${n})`;
    if (body)  this._renderObserverListBody(body);
    this._openModal('modal-observers');
  }

  // ─── Start Live Session ───────────────────────────────────────────────────

  // A connection for a session, as its host or as a participant: that can change
  // while it's open (Become host).
  _newLive() {
    // Detach any existing connection without destroying its Firebase node,
    // so a backgrounded session stays open for collaborators to add bhajans.
    if (this.live) { this.live.detach(); this.live = null; }
    // Clear any stale offline banner left from the previous session. detach()/_cleanup()
    // removes the .info/connected listener but cannot call _handleConnectionChange(true),
    // so the class can linger and show the banner immediately when the new session renders.
    document.getElementById('session-content')?.classList.remove('session-offline');

    const user = this.auth?.currentUser;
    // Ignore what a connection still says after it was replaced
    const mine = fn => (...args) => { if (this.live === live) fn(...args); };
    const live = new LiveSession({
      me: {
        uid:   user?.uid   || null,
        email: user?.email || null,
        name:  this._userProfile?.singerName || user?.displayName || null,
      },
      onStateChange: mine(state => {
        this.liveState = state;
        this._onLiveStateChange();
      }),
      onEnded: mine((state, hosted) => this._onEndedElsewhere(state, hosted)),
      onHostLost: mine(host => this._onHostLost(host)),
      onPeerChange: count => this._updateObserverCount(count),
      onObserversChange: observers => {
        this._liveObservers = observers;
        // Refresh the popover if it's open
        const body = document.getElementById('mobservers-body');
        if (body) this._renderObserverListBody(body);
      },
      onConnectionChange: isOnline => this._handleConnectionChange(isOnline),
      onError: msg => this._toast(msg, 'error'),
    });
    return this.live = live;
  }

  _startLiveSession(sessionData, { resuming = false } = {}) {
    const code = this._newLive().host(sessionData, sessionData.roomCode || null);
    sessionData.roomCode = code;
    // Preserve a snapshot's phase when resuming; only default to 'setup' for new sessions.
    if (!sessionData.phase) sessionData.phase = 'setup';

    this.liveState = { ...sessionData };
    this._parkDraft(code);
    this.sessions.saveDraft(this.liveState);

    location.hash = '#session';
    this._renderSession();
    if (!resuming) this._toast('Session started! Add bhajans then tap ▶ Start.', 'success');
  }

  async _startPlaying() {
    if (!this.liveState?.bhajans?.length) {
      this._toast('Add at least one bhajan before starting', 'warn');
      return;
    }
    const live = this.live, date = await this._startDate();
    if (!date || this.live !== live || !live?.isHost || this.liveState?.phase === 'playing') return;
    const bhajans = this.liveState.bhajans || [];
    if (!bhajans.length) return;
    // Append the Aarati as the final navigable entry for play mode (stripped before save in _endSession/_exitPlay)
    const aarti = this.bhajans.getById(AARTI_ID);
    const hasAarti = bhajans.some(e => e.bhajan_id === AARTI_ID || _isAutoAarti(e));
    const aartiEntry = (aarti && !hasAarti) ? {
      id: genId('e'), bhajan_id: aarti.id, bhajan_title: aarti.title,
      bhajan_deity: aarti.deity, singers: null, pitch: null,
      pitch_indian: null, pitch_western: null, notes: null, addedAt: Date.now(),
      autoAarti: true,
    } : null;
    const newBhajans = aartiEntry ? [...bhajans, aartiEntry] : bhajans;
    const updated = { ...this.liveState, phase: 'playing', currentBhajan: newBhajans[0].id, startedAt: new Date().toISOString(), date, bhajans: newBhajans };
    this.liveState = updated;
    this.live.updateState(updated);
    this.sessions.saveDraft(updated);
    this._acquireWakeLock();
    this._renderSession();
  }

  // The date a session gets when it starts: today, unless today has another session.
  // Then it keeps the date it was planned for (null: cancelled).
  async _startDate() {
    const today = todayISO(), { date, id, roomCode, label } = this.liveState;
    if (date === today || !date) return today;
    const code = this._roomCode(today);
    const other = this.sessions.onDate(today);
    let taken = other && other.id !== id ? other.label || 'Another session' : null;
    if (!taken && code !== roomCode) {
      const wait = new Promise(r => setTimeout(r, 2000)); // don't hold up the start
      const room = await Promise.race([LiveSession.peek(code), wait]).catch(() => null);
      if (room?.state && room.state.phase !== 'ended') taken = room.state.label || 'Another session';
    }
    if (!taken) return today;
    const ok = await this._confirm('Two sessions today?',
      `"${taken}" is already on today's date. "${label || 'This session'}" will keep its planned date, ${formatDate(date)}.`, 'Start');
    return ok ? date : null;
  }

  _nextBhajan() {
    const bhajans = this.liveState?.bhajans || [];
    const currentIdx = bhajans.findIndex(e => e.id === this.liveState?.currentBhajan);
    const nextIdx = currentIdx + 1;
    if (nextIdx >= bhajans.length) return;
    const updated = { ...this.liveState, currentBhajan: bhajans[nextIdx].id };
    this.liveState = updated;
    this.live.updateState(updated);
    this.sessions.saveDraft(updated);
    this._renderSession();
    setTimeout(() => document.querySelector('.session-entry-current')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  _prevBhajan() {
    const bhajans = this.liveState?.bhajans || [];
    const currentIdx = bhajans.findIndex(e => e.id === this.liveState?.currentBhajan);
    if (currentIdx <= 0) return;
    const updated = { ...this.liveState, currentBhajan: bhajans[currentIdx - 1].id };
    this.liveState = updated;
    this.live.updateState(updated);
    this.sessions.saveDraft(updated);
    this._renderSession();
    setTimeout(() => document.querySelector('.session-entry-current')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  _exitPlay() {
    this._liveEditMode = false;
    const bhajans = (this.liveState?.bhajans || []).filter(e => !_isAutoAarti(e));
    const updated = { ...this.liveState, phase: 'setup', bhajans };
    this.liveState = updated;
    this.live.updateState(updated);
    this.sessions.saveDraft(updated);
    this._releaseWakeLock();
    this._renderSession();
  }

  _onLiveStateChange() {
    this._updateLiveRibbon();
    // If session view is active, re-render live portion
    if (document.getElementById('view-session').classList.contains('active')) {
      if (this._liveBusy()) this._liveRedraw = true; // someone else's edit: wait until ours is done
      else this._renderLiveSession(document.getElementById('session-content'));
    }
    if (this.live?.isHost && this.liveState) {
      this.sessions.saveDraft(this.liveState);
      if (this.liveState.phase === 'playing' && !this._wakeLock) this._acquireWakeLock();
    }
  }

  // Typing in an entry, picking its pitch or dragging it: a redraw would cut it short
  _liveBusy() {
    const el = document.getElementById('session-content');
    const at = document.activeElement;
    return !!el.querySelector('.session-bhajan-entry.dragging')
      || (el.contains(at) && !!at.closest('.pitch-inline-dual, .notes-inline-input'));
  }

  // The redraw that waited for that, if any
  _liveCatchUp() {
    if (!this._liveRedraw || this._liveBusy()) return;
    this._liveRedraw = false;
    if (this.liveState && this.live && document.getElementById('view-session').classList.contains('active')) this._renderSession();
  }

  // Another device took over as host: this one carries on as a participant
  _onHostLost(host) {
    if (host.uid === this.auth?.currentUser?.uid) this._toast('You are now hosting this session on another device', 'info');
    else this._toast(`${host.name || 'Someone else'} is now hosting this session`, 'info');
    this._releaseWakeLock();
    this._clearDraft(this.live.roomCode);
    this._dropBgSession(this.live.roomCode);
    this._saveObserverBookmark(this.liveState);
    if (document.getElementById('view-session').classList.contains('active')) this._renderSession();
  }

  async _claimHost() {
    const live = this.live, name = live?.hostInfo?.name;
    if (!await this._confirm('Become the host?',
      `You will control Start, End and Discard. ${name || 'The current host'} becomes a participant.`, 'Become host')) return;
    if (this.live !== live || !live.isConnected) return;
    // This device keeps the session now. A draft of another one waits in My Sessions
    this._dropBgSession(live.roomCode);
    this._parkDraft(live.roomCode);
    live.claimHost();
    this.sessions.saveDraft(this.liveState);
    this._renderSession();
  }

  // Someone else ended the session (state: its last state) or discarded it (null).
  // This device's own End and Discard don't come here. hosted: it was the host at some point
  _onEndedElsewhere(state, hosted) {
    const mine = this.liveState;
    if (!this._mabSessionId) this._closeModal('modal-add-bhajan');
    this._releaseWakeLock();
    this.live = null;
    this.liveState = null;
    this._liveEditMode = false;

    const code = state?.roomCode || mine?.roomCode;
    if (hosted && state) {
      // Whoever ended it may not have sync; this device keeps it for everyone if it can
      if (state.id && this.sessions instanceof GitHubStore && !this.sessions.get(state.id)) {
        this.sessions.save(this._finishedSession(state));
      }
      this._clearDraft(code);
    } else if (hosted && mine) {
      this._parkDraft(code);
      this.sessions.saveDraft(mine); // discarded: whoever hosted it can still open it again
    }
    this._dropBgSession(code);

    document.getElementById('bnav-session-icon').classList.remove('is-live');
    this._updateLiveRibbon();
    if (document.getElementById('view-session').classList.contains('active')) this._renderSession();
    this._toast(!hosted ? (state ? 'The bhajan session has ended.' : 'The session was discarded by its host.')
      : state ? 'The session was ended by another host.'
      : 'The session was discarded by another host. Your copy is in My Sessions.', 'info');
  }

  _handleConnectionChange(isOnline) {
    document.getElementById('session-content')?.classList.toggle('session-offline', !isOnline);
  }

  // ─── Wake Lock ────────────────────────────────────────────────────────────
  // Prevents device sleep during play mode so the screen stays readable.

  async _acquireWakeLock() {
    if (!('wakeLock' in navigator)) return;
    this._releaseWakeLock(); // clear any previous lock first
    const want = this._wakeLockWant = {};
    try {
      const lock = await navigator.wakeLock.request('screen');
      // Released, or asked for again, while waiting: this one is no longer needed
      if (this._wakeLockWant !== want) { lock.release().catch(() => {}); return; }
      this._wakeLock = lock;
      // Re-acquire after tab becomes visible (browser releases the lock on hide)
      this._wakeLockVis = async () => {
        if (document.visibilityState === 'visible' && this.liveState?.phase === 'playing') {
          await this._acquireWakeLock();
        }
      };
      document.addEventListener('visibilitychange', this._wakeLockVis);
    } catch {}
  }

  _releaseWakeLock() {
    this._wakeLockWant = null;
    if (this._wakeLockVis) {
      document.removeEventListener('visibilitychange', this._wakeLockVis);
      this._wakeLockVis = null;
    }
    this._wakeLock?.release().catch(() => {});
    this._wakeLock = null;
  }

  // ─── Live edit helper ─────────────────────────────────────────────────────

  _applyLiveEdit(updatedState) {
    this.liveState = updatedState;
    this.live?.updateState(updatedState);
    if (this.live?.isHost) {
      this.sessions.saveDraft(updatedState);
    } else if (this.live && !this.live.isHost) {
      // Save an observer bookmark so the session appears in My Sessions even if
      // the observer didn't join explicitly (e.g. they joined then navigated away).
      this._saveObserverBookmark(updatedState);
    }
  }

  // ─── Remove / set current bhajan ─────────────────────────────────────────

  _removeBhajanEntry(entryId) {
    const st = this.liveState;
    if (!entryId || !st || st.phase === 'playing') return;
    const list = Array.isArray(st.bhajans) ? st.bhajans : Object.values(st.bhajans || {});
    const entry = list.find(e => e.id === entryId);
    if (!entry) return;
    this._applyLiveEdit({
      ...st,
      bhajans: list.filter(e => e.id !== entryId),
      currentBhajan: st.currentBhajan === entryId ? null : (st.currentBhajan ?? null),
    });
    this._renderSession();
    this._toastRemoved(entry, () => {
      const now = this.liveState;
      if (!now || now.roomCode !== st.roomCode || now.phase === 'playing') return false;
      this._applyLiveEdit({ ...now, bhajans: this._putBack(now.bhajans || [], entry, list) });
      this._renderSession();
      return true;
    });
  }

  // ─── End / Discard Session ────────────────────────────────────────────────

  async _confirmEndSession() {
    if (!await this._warnNoPat('This session')) return;
    const live = this.live;
    if (!live?.isHost) return this._toastNotHost();
    const bhCount = (this.liveState?.bhajans || []).filter(e => !_isAutoAarti(e)).length;
    if (!await this._confirm(
      'End session?',
      `${bhCount} bhajan${bhCount !== 1 ? 's' : ''} will be saved to history.`,
      'End Session'
    )) return;
    if (this.live !== live || !live.isHost) return this._toastNotHost();
    this._endSession();
  }

  // End or Discard was confirmed after someone else had taken over, or closed the session
  _toastNotHost() {
    const name = this.live?.hostInfo?.name || 'Someone else';
    this._toast(this.live ? `${name} is hosting this session now` : 'This session is already closed', 'warn');
  }

  async _discardSession() {
    const live  = this.live;
    const label = this.liveState?.label || 'this session';
    if (!await this._confirm(`Discard "${label}"?`, 'Nothing will be saved.', 'Discard', { danger: true })) return;
    if (this.live !== live || !live?.isHost) return this._toastNotHost();

    const discardedCode = this.liveState?.roomCode;
    this._clearDraft(discardedCode);
    this._releaseWakeLock();
    this.live?.leave();
    this.live = null;
    this.liveState = null;

    if (discardedCode) {
      this._bgSessions = this._bgSessions.filter(s => s.roomCode !== discardedCode);
      this._saveBgSessions();
    }

    document.getElementById('bnav-session-icon').classList.remove('is-live');
    location.hash = '#dashboard';
    this._toast('Session discarded');
  }

  // A live session's state as it goes into history
  _finishedSession(state) {
    // Never started: how long it took isn't known (it may have been prepared days ahead)
    const started  = state.startedAt ? new Date(state.startedAt) : null;
    const duration = started ? Math.round((Date.now() - started.getTime()) / 1000) : null;

    const bhajans = (state.bhajans || []).filter(e => !_isAutoAarti(e));
    const singers = [...new Set(bhajans.flatMap(entrySingers))];

    return {
      ...state,
      bhajans,
      singers,
      status: 'completed',
      endedAt: new Date().toISOString(),
      duration,
    };
  }

  _endSession() {
    const endedCode    = this.liveState.roomCode;
    const finalSession = this._finishedSession(this.liveState);

    this.sessions.save(finalSession);
    this.sessions.commitNow?.('End bhajan session');
    this._clearDraft(endedCode);

    this._releaseWakeLock();
    this.live?.end(); // broadcasts 'ended' to observers before leaving
    this.live = null;
    this.liveState = null;

    if (endedCode) {
      this._bgSessions = this._bgSessions.filter(s => s.roomCode !== endedCode);
      this._saveBgSessions();
    }

    document.getElementById('bnav-session-icon').classList.remove('is-live');

    this._renderSessionEndSummary(finalSession);
  }

  _renderSessionEndSummary(s) {
    const el = document.getElementById('session-content');
    el.innerHTML = `
      <div class="session-end-card">
        <div class="session-end-icon">${ICONS.musicLg}</div>
        <div class="session-end-title">${escHtml(s.label || 'Bhajan Session')} Completed</div>
        <div class="text-muted text-small">${formatDate(s.date)}</div>
        <div class="session-end-stats">
          <div><div class="end-stat-num">${(s.bhajans || []).length}</div><div class="end-stat-label">Bhajans</div></div>
          ${s.singers?.length ? `<div><div class="end-stat-num">${s.singers.length}</div><div class="end-stat-label">Singers</div></div>` : ''}
          ${s.duration ? `<div><div class="end-stat-num">${this._formatDuration(s.duration)}</div><div class="end-stat-label">Duration</div></div>` : ''}
        </div>
        <button class="btn btn-primary" id="btn-end-view">View Session →</button>
      </div>`;
    document.getElementById('btn-end-view').addEventListener('click', () => { location.hash = `#session-detail/${s.id}`; });
  }
}

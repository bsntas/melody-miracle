// The Session view: My Sessions, Open Sessions, and hosting or joining a live session.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { genId, formatDate, todayISO, escHtml } from '../store.js?v=20261229.12';
import { localDate } from '../session-base.js?v=20261229.12';
import { GitHubStore } from '../github-store.js?v=20261229.12';
import { LiveSession, listOpenSessions } from '../live.js?v=20261229.12';
import { scoped } from '../session-sync.js?v=20261229.12';
import { AARTI_ID, _isAutoAarti, KEY_BUTTON, ICONS } from './shared.js?v=20261229.12';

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
      const entry = e.target.closest('.session-bhajan-entry[data-entry-id]');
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

    // Persistent delegated drag-reorder for live session bhajans.
    // Same rationale: per-element listeners on .drag-handle are destroyed on every
    // Firebase re-render. Listening on #session-content (stable) + document (for
    // pointermove/up/cancel once a drag starts) survives re-renders.
    {
      const sc = document.getElementById('session-content');
      if (sc) {
        let dragSrc = null, dragOver = null;

        const liveRows = () => [
          ...(document.getElementById('live-bhajans-list')
            ?.querySelectorAll('.session-bhajan-entry[data-entry-id]') || []),
        ];
        const clearClasses = () =>
          liveRows().forEach(r => r.classList.remove('dragging', 'drag-over-above', 'drag-over-below'));

        const onMove = (e) => {
          if (!dragSrc) return;
          e.preventDefault();
          const others = liveRows().filter(r => r !== dragSrc);
          let newOver = null;
          for (const row of others) {
            const { top, height } = row.getBoundingClientRect();
            if (e.clientY < top + height / 2) { newOver = row; break; }
          }
          if (newOver !== dragOver) {
            clearClasses();
            dragSrc.classList.add('dragging');
            dragOver = newOver;
            if (dragOver) dragOver.classList.add('drag-over-above');
            else if (others.length) others[others.length - 1].classList.add('drag-over-below');
          }
        };

        // A redraw put off while an entry was being edited (_onLiveStateChange)
        sc.addEventListener('focusout', () => setTimeout(() => this._liveCatchUp(), 50));

        const endDrag = (commit) => {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', doCommit);
          document.removeEventListener('pointercancel', doCancel);
          if (!dragSrc) return;
          const src = dragSrc, over = dragOver;
          clearClasses();
          dragSrc = null; dragOver = null;
          setTimeout(() => this._liveCatchUp(), 0);
          if (!commit) return;

          const srcId = src.dataset.entryId;
          const bhajans = this.liveState?.bhajans || [];
          const srcEntry = bhajans.find(b => b.id === srcId);
          if (!srcEntry) return;

          const without = bhajans.filter(b => b.id !== srcId);
          let newBhajans;
          if (!over) {
            newBhajans = [...without, srcEntry];
          } else {
            const tIdx = without.findIndex(b => b.id === over.dataset.entryId);
            newBhajans = tIdx < 0 ? [...without, srcEntry]
              : [...without.slice(0, tIdx), srcEntry, ...without.slice(tIdx)];
          }

          // Only block non-Ganesha from position 0 when a Ganesha is already in the session.
          // Without this guard, ANY reorder among non-Ganesha bhajans is blocked when no
          // Ganesha has been added yet (since one of them would inevitably land at index 0).
          const srcDeity = srcEntry.bhajan_deity || '';
          const srcIsGanesha = srcDeity.split(/[,/]/).map(d => d.trim()).some(d => d.toLowerCase() === 'ganesha');
          const sessionHasGanesha = newBhajans.some(b => {
            const d = b.bhajan_deity || '';
            return d.split(/[,/]/).map(x => x.trim()).some(x => x.toLowerCase() === 'ganesha');
          });
          if (!srcIsGanesha && sessionHasGanesha && newBhajans[0]?.id === srcId) {
            this._toast('Only a Ganesh bhajan can be first', 'warn');
            return;
          }

          if (newBhajans.map(b => b.id).join() !== bhajans.map(b => b.id).join()) {
            const updated = { ...this.liveState, bhajans: newBhajans };
            this._applyLiveEdit(updated, { type: 'reorder-full', order: newBhajans.map(b => b.id) });
            this._renderSession();
          }
        };

        const doCommit = () => endDrag(true);
        const doCancel = () => endDrag(false);

        sc.addEventListener('pointerdown', e => {
          if (!e.target.closest('.drag-handle') || e.button > 0) return;
          e.preventDefault();
          dragSrc = e.target.closest('.session-bhajan-entry');
          if (!dragSrc) return;
          dragSrc.classList.add('dragging');
          document.addEventListener('pointermove', onMove, { passive: false });
          document.addEventListener('pointerup', doCommit);
          document.addEventListener('pointercancel', doCancel);
        }, { passive: false });
      }
    }
  }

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
            <span class="session-role-badge session-role-observer">Joined</span>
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

  _renderLiveSession(el) {
    this._liveRedraw = false;
    const st = this.liveState;
    const isHost = this.live?.isHost;
    const phase = st.phase || 'setup';
    const isPlaying = phase === 'playing';
    const displayBhajans = st.bhajans || [];

    el.innerHTML = `
      <div class="live-session-view">
        <button class="session-offline-banner" aria-live="polite" title="Tap to retry connection">${ICONS.refresh} Reconnecting… · Tap to retry</button>
        ${!isHost ? `<div class="observer-meta">
          <span class="observer-meta-role">${isPlaying ? `${ICONS.eye} Observer` : `${ICONS.editSm} Co-editor`}</span>
          <button class="btn btn-sm btn-outline" id="btn-claim-host">Claim host</button>
        </div>` : ''}

        ${(() => {
          const deityTally = {};
          for (const e of st.bhajans || []) {
            const d = e.bhajan_deity ? e.bhajan_deity.split(/[,/]/)[0].trim() : '';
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
              ${isHost ? (() => { const n = this.live?.peerCount || 0; return `<button class="btn-observer-count" id="btn-observer-count" title="View observer list">${n} observer${n !== 1 ? 's' : ''}</button>`; })() : ''}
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
          <h3 class="section-title">${isPlaying ? 'Sequence' : 'Bhajans'} (${displayBhajans.length})</h3>
          ${!isPlaying ? `<button class="btn btn-ghost btn-sm btn-icon-text" id="btn-live-edit-toggle">${this._liveEditMode ? `${ICONS.check} Done` : `${ICONS.pencil} Edit`}</button>` : ''}
        </div>
        <div class="session-bhajans-list" id="live-bhajans-list">
          ${this._sessionBhajansHTML(displayBhajans, isHost, phase, this._liveEditMode)}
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

    // Bhajan title / full-row click → handled by persistent delegated listener in _bindGlobal.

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
      // listeners bound to #session-content in _bindGlobal(), so no per-element binding here.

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

  _sessionBhajansHTML(bhajans, isHost = false, phase = 'setup', isEditMode = false) {
    const isPlaying = phase === 'playing';
    const currentId = this.liveState?.currentBhajan;

    const hasGanesha = bhajans.some(e => {
      const deity = e.bhajan_deity || '';
      return deity.split(/[,/]/).map(d => d.trim()).some(d => d.toLowerCase() === 'ganesha');
    });
    const showPlaceholder = !isPlaying && !hasGanesha;

    if (!bhajans.length) {
      if (showPlaceholder) {
        return `<div class="session-bhajan-entry ganesh-placeholder">
          <div class="entry-num">1</div>
          <div class="entry-main">
            <div class="entry-title ganesh-placeholder-label">Ganesh bhajan — not yet added</div>
          </div>
        </div>`;
      }
      return '<div class="empty-state" style="padding:1.5rem 0"><p class="text-muted">No bhajans added yet</p></div>';
    }

    const placeholderHTML = showPlaceholder ? `<div class="session-bhajan-entry ganesh-placeholder">
      <div class="entry-num">1</div>
      <div class="entry-main">
        <div class="entry-title ganesh-placeholder-label">Ganesh bhajan — not yet added</div>
      </div>
    </div>` : '';
    const indexOffset = showPlaceholder ? 1 : 0;

    return placeholderHTML + bhajans.map((e, i) => {
      const displayNum = i + 1 + indexOffset;
      const isCurrent = isPlaying && e.id === currentId;
      const eScale = this.bhajans.getById(e.bhajan_id)?.scale || '';
      const eDeity = e.bhajan_deity ? e.bhajan_deity.split(/[,/]/)[0].trim() : '';
      const eDeitySlug = this._deitySlug(eDeity);

      if (isCurrent) {
        const bhajanRec = this.bhajans.getById(e.bhajan_id);
        const pitchIndian  = e.pitch_indian  || e.pitch?.split(' / ')[0] || '';
        const pitchWestern = e.pitch_western || e.pitch?.split(' / ')[1] || '';
        return `
        <div class="session-bhajan-entry session-entry-current session-entry-playing">
          <div class="playing-entry-header">
            <span class="entry-num entry-num-playing">▶</span>
            <div class="entry-main">
              <div class="entry-title-row">
                <span class="entry-title entry-title-link"${isEditMode ? '' : KEY_BUTTON} data-bhajan-id="${escHtml(e.bhajan_id)}" data-entry-idx="${i}">${escHtml(this._entryTitle(e))}</span>
                ${eDeity ? `<span class="deity-pill deity-${eDeitySlug}">${escHtml(eDeity)}</span>` : ''}
              </div>
              ${e.notes ? `<div class="entry-meta"><em>${escHtml(e.notes)}</em></div>` : ''}
            </div>
          </div>
          ${(e.singers?.length || e.singer) ? `<div class="playing-singer-display">
            <span class="playing-singer-pill" title="${escHtml(e.singers?.join(' · ') || e.singer)}">${ICONS.person} ${escHtml(e.singers?.join(' · ') || e.singer)}</span>
          </div>` : ''}
          ${e.pitch ? `<div class="playing-pitch-display">
            <span class="playing-pitch-indian">${escHtml(pitchIndian)}</span>
            ${pitchWestern ? `<span class="playing-pitch-sep">•</span><span class="playing-pitch-western">${escHtml(pitchWestern)}</span>` : ''}
            ${eScale ? `<span class="playing-pitch-scale">${escHtml(eScale)}</span>` : ''}
          </div>` : ''}
          ${this._playingLyricsHTML(bhajanRec)}
        </div>`;
      }

      const pitchIndian  = e.pitch_indian  || e.pitch?.split(' / ')[0] || '';
      const pitchWestern = e.pitch_western || e.pitch?.split(' / ')[1] || '';
      return `
      <div class="session-bhajan-entry${!isEditMode ? ' entry-view-mode' : ''}" data-entry-id="${escHtml(e.id)}">
        ${isEditMode ? `<div class="entry-delete-bg"><span class="entry-delete-icon">${ICONS.trash}</span></div>` : ''}
        <div class="entry-content">
          ${!isPlaying && isEditMode ? `<div class="drag-handle" title="Hold and drag to reorder">⠿</div>` : ''}
          <div class="entry-num">${displayNum}</div>
          <div class="entry-main">
            <div class="entry-title-row">
              <span class="entry-title entry-title-link"${isEditMode ? '' : KEY_BUTTON} data-bhajan-id="${escHtml(e.bhajan_id)}" data-entry-idx="${i}">${escHtml(this._entryTitle(e))}</span>
              ${eDeity ? `<span class="deity-pill deity-${eDeitySlug}">${escHtml(eDeity)}</span>` : ''}
            </div>
            ${(e.singers?.length || e.singer) ? `<div class="entry-singer-row">
              <span class="entry-singer-chip${!isPlaying && isEditMode ? ' singer-editable' : ''}"${!isPlaying && isEditMode ? KEY_BUTTON : ''} data-entry-id="${escHtml(e.id)}" data-mode="live" title="${!isPlaying && isEditMode ? 'Edit singer' : ''}">${ICONS.person} ${escHtml(e.singers?.join(' · ') || e.singer)}</span>
              ${!isPlaying && isEditMode ? `<span class="notes-editable entry-notes-inline"${KEY_BUTTON} data-entry-id="${escHtml(e.id)}" data-mode="live" title="Edit notes">${e.notes ? `<em>${escHtml(e.notes)}</em>` : '+ notes'}</span>` : (e.notes ? `<em class="entry-notes-inline">${escHtml(e.notes)}</em>` : '')}
            </div>` : `<div class="entry-meta">
              ${!isPlaying && isEditMode ? `<span class="singer-editable singer-empty"${KEY_BUTTON} data-entry-id="${escHtml(e.id)}" data-mode="live" title="Add singer">+ singer</span>` : ''}
              ${!isPlaying && isEditMode ? `<span class="notes-editable"${KEY_BUTTON} data-entry-id="${escHtml(e.id)}" data-mode="live" title="Edit notes">${e.notes ? `<em>${escHtml(e.notes)}</em>` : '<span class="pitch-unset">+ notes</span>'}</span>` : (e.notes ? `<em>${escHtml(e.notes)}</em>` : '')}
            </div>`}
            <div class="entry-pitch-row">
              <span class="${!isPlaying && isEditMode ? 'pitch-editable' : ''}"${!isPlaying && isEditMode ? KEY_BUTTON : ''} data-entry-id="${escHtml(e.id)}" data-mode="live" title="${!isPlaying && isEditMode ? 'Tap to edit pitch' : ''}">
                ${e.pitch
                  ? `<span class="pitch-badge pitch-gents session-pitch-badge">${escHtml(pitchIndian)}${pitchWestern ? `<span class="pitch-sep"> •</span><span class="pitch-western-bold"> ${escHtml(pitchWestern)}</span>` : ''}${eScale ? `<span class="pitch-scale"> ${escHtml(eScale)}</span>` : ''}</span>`
                  : (!isPlaying && isEditMode ? `<span class="pitch-unset">+ pitch</span>` : '')}
              </span>
            </div>
          </div>
          ${!isPlaying && isEditMode ? `<button class="entry-action-btn" data-action="remove" data-entry-id="${escHtml(e.id)}" aria-label="Remove ${escHtml(this._entryTitle(e))}">${ICONS.xSm}</button>` : ''}
        </div>
      </div>`;
    }).join('');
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
          this._bgSessions = this._bgSessions.filter(s => s.roomCode !== draft.roomCode);
          this._bgSessions.unshift({ roomCode: draft.roomCode, label: draft.label, series: draft.series, date: draft.date || todayISO(), isHost: true });
          this._saveBgSessions();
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

  // ─── Observer count helpers ───────────────────────────────────────────────

  _updateObserverCount(count) {
    const n     = count ?? this.live?.peerCount ?? 0;
    const label = `${n} observer${n !== 1 ? 's' : ''}`;
    const btn   = document.getElementById('btn-observer-count');
    if (btn) btn.textContent = label;
  }

  _renderObserverListBody(body) {
    const observers = this._liveObservers;
    if (!observers.length) {
      body.innerHTML = '<p class="observer-list-empty">No observers yet.</p>';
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
    if (title) title.textContent = `Observers (${n})`;
    if (body)  this._renderObserverListBody(body);
    this._openModal('modal-observers');
  }

  // ─── Start Live Session ───────────────────────────────────────────────────

  // A connection for a session, as its host or as a participant: that can change
  // while it's open (Claim host).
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
    this.sessions.saveDraft(this.liveState);

    location.hash = '#session';
    this._renderSession();
    if (!resuming) this._toast('Session started! Add bhajans then tap ▶ Start.', 'success');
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
      if (this.sessions.getDraft()?.roomCode === roomCode) this.sessions.clearDraft();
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

  _dropBgSession(roomCode) {
    this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
    this._saveBgSessions();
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

  async _resumeDraftSession(draft) {
    if (!await this._canReopen(draft)) return;
    const sessionData = { ...draft, status: 'live' };
    // Pass resuming:true so host() checks Firebase first and won't overwrite
    // participant edits. Phase and bhajans are delivered via onStateChange once
    // Firebase resolves; no manual updateState() call needed here.
    this._startLiveSession(sessionData, { resuming: true });
    this._toast('Session resumed', 'success');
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
    if (this.sessions.getDraft()?.roomCode === this.live.roomCode) this.sessions.clearDraft();
    this._dropBgSession(this.live.roomCode);
    this._saveObserverBookmark(this.liveState);
    if (document.getElementById('view-session').classList.contains('active')) this._renderSession();
  }

  async _claimHost() {
    const live = this.live, name = live?.hostInfo?.name;
    if (!await this._confirm('Become the host?',
      `You will control Start, End and Discard. ${name || 'The current host'} becomes a co-editor.`, 'Become host')) return;
    if (this.live !== live || !live.isConnected) return;
    // This device keeps the session now. A draft of another one waits in My Sessions
    const draft = this.sessions.getDraft();
    this._dropBgSession(live.roomCode);
    if (draft?.roomCode && draft.roomCode !== live.roomCode) {
      this._dropBgSession(draft.roomCode);
      this._bgSessions.unshift({ roomCode: draft.roomCode, label: draft.label, series: draft.series, date: draft.date || todayISO(), isHost: true, snapshot: draft });
      this._saveBgSessions();
    }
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
      if (this.sessions.getDraft()?.roomCode === code) this.sessions.clearDraft();
    } else if (hosted && mine) {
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
  // Prevents device sleep during play mode so timers/MQTT stay active.

  async _acquireWakeLock() {
    if (!('wakeLock' in navigator)) return;
    this._releaseWakeLock(); // clear any previous lock first
    try {
      this._wakeLock = await navigator.wakeLock.request('screen');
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
    if (this._wakeLockVis) {
      document.removeEventListener('visibilitychange', this._wakeLockVis);
      this._wakeLockVis = null;
    }
    this._wakeLock?.release().catch(() => {});
    this._wakeLock = null;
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
      el.innerHTML = this._sessionHomeHTML(this.sessions.getDraft());
      this._bindSessionHome(this.sessions.getDraft());
    }
  }

  // ─── Live edit helper ─────────────────────────────────────────────────────

  _applyLiveEdit(updatedState, _action) {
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
    }, { type: 'remove-bhajan', entryId });
    this._renderSession();
    this._toastRemoved(entry, () => {
      const now = this.liveState;
      if (!now || now.roomCode !== st.roomCode || now.phase === 'playing') return false;
      this._applyLiveEdit({ ...now, bhajans: this._putBack(now.bhajans || [], entry, list) }, { type: 'add-bhajan', entry });
      this._renderSession();
      return true;
    });
  }

  // "Removed" with an Undo; `undo` returns false when it's too late for it
  _toastRemoved(entry, undo) {
    this._toast(`Removed "${this._entryTitle(entry)}"`, '', {
      label: 'Undo',
      run: () => { if (!undo()) this._toast('Couldn\'t undo: the session has moved on', 'warn'); },
    });
  }

  // `list` with a removed entry back after the entry it followed in `before`.
  // The list may have changed meanwhile, so go by neighbours, not by position.
  _putBack(list, entry, before) {
    if (list.some(e => e.id === entry.id)) return list;
    const earlier = before.slice(0, before.findIndex(e => e.id === entry.id)).reverse();
    const prev = earlier.find(p => list.some(e => e.id === p.id));
    const at = prev ? list.findIndex(e => e.id === prev.id) + 1 : 0;
    return [...list.slice(0, at), entry, ...list.slice(at)];
  }


  // ─── End / Discard Session ────────────────────────────────────────────────

  async _confirmEndSession() {
    if (!await this._warnNoPat('This session')) return;
    const bhCount = (this.liveState?.bhajans || []).length;
    if (!await this._confirm(
      'End session?',
      `${bhCount} bhajan${bhCount !== 1 ? 's' : ''} will be saved to history.`,
      'End Session'
    )) return;
    this._endSession();
  }

  _backgroundSession({ silent = false } = {}) {
    const label    = this.liveState?.label || 'Session';
    const roomCode = this.live?.roomCode;
    const series   = this.liveState?.series || null;
    const date     = this.liveState?.date || todayISO();
    const isHost   = this.live?.isHost ?? true; // capture before this.live is nulled
    // Snapshot the current state so Resume can seed the local view before Firebase replies.
    const snapshot = this.liveState ? { ...this.liveState } : null;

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
    // from Firebase via _resumeBgSession(), so the draft is not needed.
    this.sessions.clearDraft();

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

  async _discardSession() {
    const label         = this.liveState?.label || 'this session';
    if (!await this._confirm(`Discard "${label}"?`, 'Nothing will be saved.', 'Discard', { danger: true })) return;

    const discardedCode = this.liveState?.roomCode;
    this.sessions.clearDraft();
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
    const startTs  = state.startedAt || state.createdAt;
    const started  = startTs ? new Date(startTs) : null;
    const duration = started ? Math.round((Date.now() - started.getTime()) / 1000) : null;

    const bhajans = (state.bhajans || []).filter(e => !_isAutoAarti(e));
    const singers = [...new Set(bhajans.flatMap(e => e.singers || (e.singer ? [e.singer] : [])))];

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
    this.sessions.clearDraft();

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

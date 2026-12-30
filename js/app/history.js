// History: the list, and a saved session.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { formatDate, todayISO, monthLabel, escHtml } from '../store.js?v=20261230.4';
import { GitHubStore } from '../github-store.js?v=20261230.4';
import { withBhajans, ICONS } from './shared.js?v=20261230.4';

export class HistoryPart {
  _bindHistory() {
    // History
    document.getElementById('btn-add-backdated')?.addEventListener('click', () => this._openNewSession(true));
    document.getElementById('btn-history-back')?.addEventListener('click', () => {
      location.hash = this._historyBackTo || '#dashboard';
      this._historyBackTo = null;
    });
    document.getElementById('btn-session-detail-back')?.addEventListener('click', () => { location.hash = '#history'; });
  }

  // ─── History ──────────────────────────────────────────────────────────────

  _renderHistory() {
    const titleEl = document.querySelector('#view-history .page-title');
    if (titleEl) titleEl.textContent = 'Session History';
    const backBtn = document.getElementById('btn-history-back');
    if (backBtn) backBtn.innerHTML = this._historyBackTo === '#session'
      ? `${ICONS.chevronLeft}Sessions`
      : `${ICONS.chevronLeft}Dashboard`;

    const all = this.sessions.all();
    const el  = document.getElementById('history-list');

    if (!all.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${ICONS.calendarLg}</div>
        <p>No sessions recorded yet.</p></div>`;
      return;
    }

    // Group by month
    const byMonth = {};
    for (const s of all) {
      const m = monthLabel(s.date);
      if (!byMonth[m]) byMonth[m] = [];
      byMonth[m].push(s);
    }

    el.innerHTML = Object.entries(byMonth).map(([month, sessions]) => `
      <div class="history-month">${month}</div>
      ${sessions.map(s => this._sessionCardHTML(s)).join('')}
    `).join('');

    el.querySelectorAll('.session-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('a')) return;
        location.hash = `#session-detail/${card.dataset.id}`;
      });
    });
  }

  // ─── Inline date edit ────────────────────────────────────────────────────

  _inlineDateEdit(triggerEl, sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    const inp = document.createElement('input');
    inp.type = 'date';
    inp.className = 'notes-inline-input form-input';
    inp.value = session.date;
    inp.max = todayISO();

    triggerEl.replaceWith(inp);
    inp.focus();

    const save = () => {
      const newDate = inp.value;
      if (!newDate || newDate === session.date) {
        inp.replaceWith(triggerEl);
        return;
      }
      if (newDate > todayISO()) {
        this._toast('Date cannot be in the future', 'warn');
        inp.replaceWith(triggerEl);
        return;
      }
      if (this.sessions.onDate(newDate)) {
        this._toast('A session on this date already exists', 'warn');
        inp.replaceWith(triggerEl);
        return;
      }
      const isNowBackdated = newDate < todayISO();
      const updated = { ...session, date: newDate, isBackdated: isNowBackdated };
      this.sessions.save(updated, { local: true });
      this._renderSessionDetail(sessionId);
      this._toast('Session date updated', 'success');
    };

    let done = false;
    // A date typed by keyboard fires 'change' on every digit (each partial entry is
    // a valid date), so wait for Enter / blur then; a picked date saves at once.
    let typing = false;
    inp.addEventListener('change', () => { if (!done && !typing) { done = true; save(); } });
    inp.addEventListener('keydown', ev => {
      typing = true;
      if (ev.key === 'Enter')  inp.blur(); // blur saves
      if (ev.key === 'Escape') { done = true; inp.replaceWith(triggerEl); }
    });
    inp.addEventListener('blur', () => { if (!done) { done = true; save(); } });
  }

  // ─── Session Detail ───────────────────────────────────────────────────────

  _renderSessionDetail(id) {
    if (id !== this._detailSessionId) { this._detailEditMode = false; this._detailEditSnapshot = null; }
    this._detailSessionId = id;
    const s = this.sessions.get(id);
    if (!s) {
      document.getElementById('session-detail-content').innerHTML =
        `<div class="empty-state"><p>Session not found</p></div>`;
      return;
    }

    const canEdit   = s.status === 'completed' || s.isBackdated;
    const hasPat    = this.sessions instanceof GitHubStore;
    const isEditMode = canEdit && this._detailEditMode;

    const _bCount = (s.bhajans || []).length;
    const _MAX_AVS = 8;
    const _singers = s.singers || [];
    const _shownSingers = _singers.slice(0, _MAX_AVS);
    const _extraSingers = _singers.length - _MAX_AVS;
    const _singerStackHTML = _singers.length ? `
      <div class="sdh-singer-stack">
        ${_shownSingers.map(name => `<button class="sdh-avatar" data-singer="${escHtml(name)}" title="${escHtml(name)}" aria-label="View ${escHtml(name)}">${escHtml(name[0]?.toUpperCase() || '?')}</button>`).join('')}
        ${_extraSingers > 0 ? `<span class="sdh-avatar sdh-avatar-more" title="${escHtml(_singers.slice(_MAX_AVS).join(', '))}">+${_extraSingers}</span>` : ''}
      </div>` : '';

    const refocus = this._keepHandleFocus(document.getElementById('session-detail-content'));
    document.getElementById('session-detail-content').innerHTML = `
      <div class="session-detail-header">
        <div class="sdh-top">
          <div class="session-detail-title">${escHtml(s.label || 'Bhajan Session')}</div>
          <div class="sdh-more-wrap">
            <button class="sdh-more-btn" id="btn-detail-more" aria-label="More options">···</button>
            <div class="sdh-more-menu" id="sdh-more-menu">
              <button class="sdh-more-item sdh-more-danger" id="btn-detail-delete">Delete session</button>
            </div>
          </div>
        </div>
        <div class="sdh-meta">
          <span class="${isEditMode ? 'date-editable' : ''}" id="session-detail-date-display">${formatDate(s.date)}${s.isBackdated ? ' · Backdated' : ''}</span>
          <span class="sdh-sep">·</span>
          <span>${_bCount} bhajan${_bCount !== 1 ? 's' : ''}</span>
          ${s.duration ? `<span class="sdh-sep">·</span><span>${this._formatDuration(s.duration)}</span>` : ''}
        </div>
        ${_singerStackHTML}
        <div class="sdh-actions">
          ${isEditMode && hasPat ? `<button class="btn btn-outline btn-sm" id="btn-detail-save">↑ Save</button>` : ''}
          ${canEdit ? `<button class="btn btn-outline btn-sm" id="btn-detail-add-bhajan">+ Bhajan</button>` : ''}
          ${isEditMode ? `<button class="btn btn-outline btn-sm" id="btn-detail-cancel">Cancel</button>` : ''}
          ${canEdit ? `<button class="btn ${isEditMode ? 'btn-success' : 'btn-outline'} btn-sm btn-icon-text" id="btn-detail-edit-toggle">${isEditMode ? `${ICONS.check} Done` : `${ICONS.pencil} Edit`}</button>` : ''}
        </div>
      </div>

      ${(s.bhajans || []).length
        ? `<div class="session-bhajan-timeline">
            ${s.bhajans.map((e, i) => this._entryHTML(e, i, { mode: 'detail', num: i + 1, editing: isEditMode })).join('')}
          </div>`
        : `<div class="empty-state"><p class="text-muted">No bhajans in this session${canEdit ? '. Use "+ Bhajan" to add.' : '.'}</p></div>`}
    `;
    refocus();

    // Bind singer avatar clicks
    document.querySelectorAll('#session-detail-content .sdh-avatar[data-singer]').forEach(el => {
      el.addEventListener('click', () => { location.hash = `#singer/${encodeURIComponent(el.dataset.singer)}`; });
    });

    // Clickable bhajan titles → open modal with session context
    document.querySelectorAll('#session-detail-content .tl-title-link').forEach(el => {
      el.addEventListener('click', () => {
        const bhajanIds = (s.bhajans || []).map(e => e.bhajan_id);
        const idx = parseInt(el.dataset.entryIdx);
        this._openBhajanModal(el.dataset.bhajanId, { bhajans: bhajanIds, index: idx });
      });
    });

    // Edit mode toggle
    document.getElementById('btn-detail-edit-toggle')?.addEventListener('click', async () => {
      if (!this._detailEditMode && !await this._warnNoPat('Changes to this session')) return;
      if (!this._detailEditMode) {
        this._detailEditSnapshot = JSON.parse(JSON.stringify(this.sessions.get(id)));
      } else {
        this._detailEditSnapshot = null;
        if (this.sessions.syncPending?.('Save session to GitHub')) this._toast('Saving to GitHub…', 'success');
      }
      this._detailEditMode = !this._detailEditMode;
      this._renderSessionDetail(id);
    });

    // Add bhajan (always available when canEdit, regardless of edit mode)
    if (canEdit) {
      document.getElementById('btn-detail-add-bhajan')?.addEventListener('click', async () => {
        if (!await this._warnNoPat('Adding a bhajan to this session')) return;
        this._openAddBhajanModal(null, s.id);
      });
    }

    // Edit-mode-only controls
    if (isEditMode) {
      document.getElementById('btn-detail-save')?.addEventListener('click', () => {
        // Same as Done. Staying in edit mode would let Cancel undo what was just
        // uploaded, including other people's changes merged in by the sync.
        document.getElementById('btn-detail-edit-toggle')?.click();
      });

      document.getElementById('btn-detail-cancel')?.addEventListener('click', () => {
        if (this._detailEditSnapshot) {
          this.sessions.save(this._detailEditSnapshot, { local: true });
          this._detailEditSnapshot = null;
          // If a sync ran while editing, undo the cancelled edits on GitHub too
          this.sessions.syncPending?.('Save session to GitHub');
        }
        this._detailEditMode = false;
        this._renderSessionDetail(id);
      });

      document.querySelectorAll('#session-detail-content .entry-action-btn[data-action="remove"]').forEach(btn => {
        btn.addEventListener('click', () => {
          const list = s.bhajans || [];
          const entry = list.find(e => e.id === btn.dataset.entryId);
          if (!entry) return;
          this.sessions.save(withBhajans(s, list.filter(e => e !== entry)), { local: true });
          this._renderSessionDetail(id);
          this._toastRemoved(entry, () => {
            const now = this.sessions.get(id);
            if (!now) return false;
            this.sessions.save(withBhajans(now, this._putBack(now.bhajans || [], entry, list)), { local: true });
            if (this._viewHash() === `#session-detail/${id}`) this._renderSessionDetail(id);
            else this.sessions.syncPending?.();
            return true;
          });
        });
      });

      document.querySelectorAll('#session-detail-content .pitch-editable').forEach(el => {
        el.addEventListener('click', e => {
          e.stopPropagation();
          this._inlinePitchEdit(el, el.dataset.entryId, 'detail');
        });
      });

      document.querySelectorAll('#session-detail-content .notes-editable').forEach(el => {
        el.addEventListener('click', e => {
          e.stopPropagation();
          this._inlineNotesEdit(el, el.dataset.entryId, 'detail');
        });
      });

      document.querySelectorAll('#session-detail-content .singer-editable').forEach(el => {
        el.addEventListener('click', e => {
          e.stopPropagation();
          this._inlineSingerEdit(el, el.dataset.entryId, 'detail');
        });
      });

      document.getElementById('session-detail-date-display')?.addEventListener('click', e => {
        e.stopPropagation();
        this._inlineDateEdit(e.currentTarget, id);
      });
    }

    // ··· menu toggle (reveals Delete)
    if (this._detailMoreDismiss) {
      document.removeEventListener('click', this._detailMoreDismiss);
      this._detailMoreDismiss = null;
    }
    const _moreBtn = document.getElementById('btn-detail-more');
    const _moreMenu = document.getElementById('sdh-more-menu');
    if (_moreBtn && _moreMenu) {
      _moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        _moreMenu.classList.toggle('visible');
      });
      this._detailMoreDismiss = (e) => {
        if (!e.target.closest('#sdh-more-menu') && e.target !== _moreBtn)
          _moreMenu.classList.remove('visible');
      };
      document.addEventListener('click', this._detailMoreDismiss);
    }

    document.getElementById('btn-detail-delete').addEventListener('click', async () => {
      if (!(this.sessions instanceof GitHubStore) && this.sessions.isShared(id)) {
        // It would only go from this device, and come back with the next load
        this._toast(`Can't delete a shared session without GitHub sync. ${this._noSyncReason()}`, 'warn');
        return;
      }
      if (await this._confirm('Delete this session?', 'This cannot be undone.', 'Delete', { danger: true })) {
        this.sessions.delete(id);
        location.hash = '#history';
        this._toast('Session deleted');
      }
    });
  }
}

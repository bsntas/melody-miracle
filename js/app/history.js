// History: the list, a saved session, and editing its entries in place.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { formatDate, formatTime, todayISO, monthLabel, escHtml } from '../store.js?v=20261229.12';
import { GitHubStore } from '../github-store.js?v=20261229.12';
import {
  KEY_BUTTON, PITCH_OPTIONS, pitchByIndian, pitchByCombined, pitchByWestern, ICONS,
} from './shared.js?v=20261229.12';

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

  // ─── Backdated Session ────────────────────────────────────────────────────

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

  // ─── Inline pitch edit ───────────────────────────────────────────────────

  _pitchIndianOptionsHTML(current = '') {
    const mk = (p) => `<option${p.indian === current ? ' selected' : ''}>${escHtml(p.indian)}</option>`;
    const pancham = PITCH_OPTIONS.filter(p => p.series === 'Pancham').map(mk).join('');
    const madhyam = PITCH_OPTIONS.filter(p => p.series === 'Madhyam').map(mk).join('');
    return `<option value="">Indian…</option><optgroup label="Pancham">${pancham}</optgroup><optgroup label="Madhyam">${madhyam}</optgroup>`;
  }

  _pitchWesternOptionsHTML(current = '') {
    const notes = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
    return `<option value="">Western…</option>` +
      notes.map(n => `<option${n === current ? ' selected' : ''}>${escHtml(n)}</option>`).join('');
  }

  _inlinePitchEdit(triggerEl, entryId, mode) {
    const entries = mode === 'live'
      ? (this.liveState?.bhajans || [])
      : (this.sessions.get(this._detailSessionId)?.bhajans || []);
    const entry = entries.find(e => e.id === entryId);
    if (!entry) return;

    const currentP = pitchByCombined(entry.pitch || '') || null;

    const container = document.createElement('div');
    container.className = 'pitch-inline-dual';

    const indianSel = document.createElement('select');
    indianSel.className = 'pitch-inline-select form-input';
    indianSel.innerHTML = this._pitchIndianOptionsHTML(currentP?.indian || '');

    const westernSel = document.createElement('select');
    westernSel.className = 'pitch-inline-select form-input';
    westernSel.innerHTML = this._pitchWesternOptionsHTML(currentP?.western || '');

    container.append(indianSel, westernSel);
    triggerEl.replaceWith(container);
    indianSel.focus();

    const save = () => {
      const p = pitchByIndian(indianSel.value);
      const newPitch   = p?.combined || null;
      const newIndian  = p?.indian   || null;
      const newWestern = p?.western  || null;
      if (mode === 'live') {
        const updated = {
          ...this.liveState,
          bhajans: (this.liveState.bhajans || []).map(e =>
            e.id === entryId ? { ...e, pitch: newPitch, pitch_indian: newIndian, pitch_western: newWestern } : e),
        };
        this._applyLiveEdit(updated, { type: 'update-pitch', entryId, pitch: newPitch, pitch_indian: newIndian, pitch_western: newWestern });
        this._renderSession();
      } else {
        const session = this.sessions.get(this._detailSessionId);
        if (!session) return;
        const updated = {
          ...session,
          bhajans: session.bhajans.map(e =>
            e.id === entryId ? { ...e, pitch: newPitch, pitch_indian: newIndian, pitch_western: newWestern } : e),
        };
        this.sessions.save(updated, { local: true });
        this._renderSessionDetail(this._detailSessionId);
      }
    };

    // Indian → auto-set Western → save
    indianSel.addEventListener('change', () => {
      const p = pitchByIndian(indianSel.value);
      westernSel.value = p?.western || '';
      save();
    });

    // Western → keep current series → auto-set Indian → save
    westernSel.addEventListener('change', () => {
      const series = pitchByIndian(indianSel.value)?.series || 'Pancham';
      const p = pitchByWestern(westernSel.value, series);
      if (p) { indianSel.value = p.indian; save(); }
    });

    // Escape: cancel without saving
    container.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') container.replaceWith(triggerEl);
    });

    // Blur away from the whole container: cancel
    container.addEventListener('focusout', () => {
      setTimeout(() => { if (!container.contains(document.activeElement)) container.replaceWith(triggerEl); }, 0);
    });
  }

  // ─── Inline notes edit ────────────────────────────────────────────────────

  _inlineNotesEdit(triggerEl, entryId, mode) {
    const entries = mode === 'live'
      ? (this.liveState?.bhajans || [])
      : (this.sessions.get(this._detailSessionId)?.bhajans || []);
    const entry = entries.find(e => e.id === entryId);
    if (!entry) return;

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'notes-inline-input form-input';
    inp.value = entry.notes || '';
    inp.placeholder = 'Add notes…';

    triggerEl.replaceWith(inp);
    inp.focus();
    inp.select();

    const save = () => {
      const newNotes = inp.value.trim() || null;
      if (mode === 'live') {
        const updated = {
          ...this.liveState,
          bhajans: (this.liveState.bhajans || []).map(e =>
            e.id === entryId ? { ...e, notes: newNotes } : e),
        };
        this._applyLiveEdit(updated, { type: 'update-notes', entryId, notes: newNotes });
        this._renderSession();
      } else {
        const session = this.sessions.get(this._detailSessionId);
        if (!session) return;
        const updated = {
          ...session,
          bhajans: session.bhajans.map(e =>
            e.id === entryId ? { ...e, notes: newNotes } : e),
        };
        this.sessions.save(updated, { local: true });
        this._renderSessionDetail(this._detailSessionId);
      }
    };

    let done = false;
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter')  inp.blur(); // blur saves
      if (ev.key === 'Escape') { done = true; inp.replaceWith(triggerEl); }
    });
    inp.addEventListener('blur', () => { if (!done) { done = true; save(); } });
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

  // ─── Inline singer edit ───────────────────────────────────────────────────

  _inlineSingerEdit(triggerEl, entryId, mode) {
    const entries = mode === 'live'
      ? (this.liveState?.bhajans || [])
      : (this.sessions.get(this._detailSessionId)?.bhajans || []);
    const entry = entries.find(e => e.id === entryId);
    if (!entry) return;

    const currentSingers = entry.singers || (entry.singer ? [entry.singer] : []);

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'notes-inline-input form-input';
    inp.value = currentSingers.join(', ');
    inp.placeholder = 'Singer(s), comma-separated…';

    triggerEl.replaceWith(inp);
    inp.focus();
    inp.select();

    const save = () => {
      const newSingers = inp.value.split(',').map(s => s.trim()).filter(Boolean);
      if (mode === 'live') {
        const updated = {
          ...this.liveState,
          bhajans: (this.liveState.bhajans || []).map(e =>
            e.id === entryId ? { ...e, singers: newSingers.length ? newSingers : null } : e),
        };
        this._applyLiveEdit(updated, { type: 'update-singers', entryId, singers: newSingers });
        this._renderSession();
      } else {
        const session = this.sessions.get(this._detailSessionId);
        if (!session) return;
        const updated = {
          ...session,
          bhajans: session.bhajans.map(e =>
            e.id === entryId ? { ...e, singers: newSingers.length ? newSingers : null } : e),
        };
        this.sessions.save(updated, { local: true });
        this._renderSessionDetail(this._detailSessionId);
      }
    };

    let done = false;
    inp.addEventListener('keydown', ev => {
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
            ${(s.bhajans).map((e, i) => {
              const eScale = this.bhajans.getById(e.bhajan_id)?.scale || '';
              const eDeity = e.bhajan_deity ? e.bhajan_deity.split(/[,/]/)[0].trim() : '';
              const eDeitySlug = this._deitySlug(eDeity);
              const pitchIndian  = e.pitch_indian  || e.pitch?.split(' / ')[0] || '';
              const pitchWestern = e.pitch_western || e.pitch?.split(' / ')[1] || '';
              const hasSinger = e.singers?.length || e.singer;
              return `
              <div class="session-bhajan-entry${!isEditMode ? ' entry-view-mode' : ''}" data-entry-id="${escHtml(e.id)}">
                <div class="entry-content">
                  ${isEditMode ? '<div class="drag-handle" title="Hold and drag to reorder">⠿</div>' : ''}
                  <div class="entry-num">${i + 1}</div>
                  <div class="entry-main">
                    <div class="entry-title-row">
                      <span class="entry-title tl-title-link"${KEY_BUTTON} data-bhajan-id="${escHtml(e.bhajan_id)}" data-entry-idx="${i}">${escHtml(this._entryTitle(e))}</span>
                      ${eDeity ? `<span class="deity-pill deity-${eDeitySlug}">${escHtml(eDeity)}</span>` : ''}
                    </div>
                    ${hasSinger ? `
                      <div class="entry-singer-row">
                        <span class="entry-singer-chip${isEditMode ? ' singer-editable' : ''}"${isEditMode ? KEY_BUTTON : ''} data-entry-id="${escHtml(e.id)}" data-mode="detail" title="${isEditMode ? 'Edit singer' : ''}">${escHtml(e.singers?.join(' · ') || e.singer)}</span>
                        ${isEditMode
                          ? `<span class="notes-editable entry-notes-inline"${KEY_BUTTON} data-entry-id="${escHtml(e.id)}" data-mode="detail" title="Edit notes">${e.notes ? `<em>${escHtml(e.notes)}</em>` : '+ notes'}</span>`
                          : (e.notes ? `<em class="entry-notes-inline">${escHtml(e.notes)}</em>` : '')}
                      </div>` : `
                      <div class="entry-meta">
                        ${isEditMode ? `<span class="singer-editable singer-empty"${KEY_BUTTON} data-entry-id="${escHtml(e.id)}" data-mode="detail" title="Add singer">+ singer</span>` : ''}
                        ${isEditMode ? `<span class="notes-editable"${KEY_BUTTON} data-entry-id="${escHtml(e.id)}" data-mode="detail" title="Edit notes">${e.notes ? `<em>${escHtml(e.notes)}</em>` : '<span class="pitch-unset">+ notes</span>'}</span>` : (e.notes ? `<em>${escHtml(e.notes)}</em>` : '')}
                      </div>`}
                    <div class="entry-pitch-row">
                      <span class="${isEditMode ? 'pitch-editable' : ''}"${isEditMode ? KEY_BUTTON : ''} data-entry-id="${escHtml(e.id)}" data-mode="detail" title="${isEditMode ? 'Edit pitch' : ''}">
                        ${e.pitch
                          ? `<span class="pitch-badge pitch-gents session-pitch-badge">${escHtml(pitchIndian)}${pitchWestern ? `<span class="pitch-sep"> •</span><span class="pitch-western-bold"> ${escHtml(pitchWestern)}</span>` : ''}${eScale ? `<span class="pitch-scale"> ${escHtml(eScale)}</span>` : ''}</span>`
                          : (isEditMode ? `<span class="pitch-unset">+ pitch</span>` : '')}
                      </span>
                    </div>
                  </div>
                  <div class="entry-actions">
                    <span class="tl-time">${formatTime(e.addedAt)}</span>
                    ${isEditMode ? `<button class="entry-action-btn" data-action="remove" data-entry-id="${escHtml(e.id)}" aria-label="Remove ${escHtml(this._entryTitle(e))}">${ICONS.xSm}</button>` : ''}
                  </div>
                </div>
              </div>`;
            }).join('')}
          </div>`
        : `<div class="empty-state"><p class="text-muted">No bhajans in this session${canEdit ? '. Use "+ Bhajan" to add.' : '.'}</p></div>`}
    `;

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

      // Drag-to-reorder for session detail timeline
      {
        const dc = document.getElementById('session-detail-content');
        if (dc) {
          let dragSrc = null, dragOver = null;
          const tlRows = () => [...dc.querySelectorAll('.session-bhajan-entry[data-entry-id]')];
          const clearCls = () => tlRows().forEach(r => r.classList.remove('dragging', 'drag-over-above', 'drag-over-below'));

          const onMove = (e) => {
            if (!dragSrc) return;
            e.preventDefault();
            const others = tlRows().filter(r => r !== dragSrc);
            let newOver = null;
            for (const row of others) {
              const { top, height } = row.getBoundingClientRect();
              if (e.clientY < top + height / 2) { newOver = row; break; }
            }
            if (newOver !== dragOver) {
              clearCls();
              dragSrc.classList.add('dragging');
              dragOver = newOver;
              if (dragOver) dragOver.classList.add('drag-over-above');
              else if (others.length) others[others.length - 1].classList.add('drag-over-below');
            }
          };

          const endDrag = (commit) => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', doCommit);
            document.removeEventListener('pointercancel', doCancel);
            if (!dragSrc) return;
            const src = dragSrc, over = dragOver;
            clearCls();
            dragSrc = null; dragOver = null;
            if (!commit) return;

            const srcId = src.dataset.entryId;
            const current = this.sessions.get(id);
            if (!current) return;
            const bhajans = current.bhajans || [];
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

            // Guard: only a Ganesha bhajan can be first when one exists in the session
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
              this.sessions.save({ ...current, bhajans: newBhajans }, { local: true });
              this._renderSessionDetail(id);
            }
          };

          const doCommit = () => endDrag(true);
          const doCancel = () => endDrag(false);

          dc.addEventListener('pointerdown', e => {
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

      document.querySelectorAll('#session-detail-content .entry-action-btn[data-action="remove"]').forEach(btn => {
        btn.addEventListener('click', () => {
          const list = s.bhajans || [];
          const entry = list.find(e => e.id === btn.dataset.entryId);
          if (!entry) return;
          this.sessions.save({ ...s, bhajans: list.filter(e => e !== entry) }, { local: true });
          this._renderSessionDetail(id);
          this._toastRemoved(entry, () => {
            const now = this.sessions.get(id);
            if (!now) return false;
            this.sessions.save({ ...now, bhajans: this._putBack(now.bhajans || [], entry, list) }, { local: true });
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

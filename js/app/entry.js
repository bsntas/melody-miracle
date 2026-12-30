// One bhajan of a session: how it looks in a live and in a saved session, editing it in
// place, and undoing its removal.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { formatTime, escHtml } from '../store.js?v=20261230.4';
import {
  entrySingers, isGanesha, splitDeities, withBhajans,
  KEY_BUTTON, PITCH_OPTIONS, pitchByIndian, pitchByCombined, pitchByWestern, ICONS,
} from './shared.js?v=20261230.4';

export class EntryPart {
  // ─── How an entry looks ───────────────────────────────────────────────────

  // The bhajans of the live session
  _sessionBhajansHTML(bhajans, phase = 'setup', editing = false) {
    const isPlaying = phase === 'playing';
    const placeholder = !isPlaying && !bhajans.some(e => isGanesha(e.bhajan_deity));
    if (!bhajans.length && !placeholder) {
      return '<div class="empty-state" style="padding:1.5rem 0"><p class="text-muted">No bhajans added yet</p></div>';
    }
    return (placeholder ? `<div class="session-bhajan-entry ganesh-placeholder">
      <div class="entry-num">1</div>
      <div class="entry-main">
        <div class="entry-title ganesh-placeholder-label">Ganesh bhajan — not yet added</div>
      </div>
    </div>` : '') + bhajans.map((e, i) => (isPlaying && e.id === this.liveState?.currentBhajan
      ? this._playingEntryHTML(e, i)
      : this._entryHTML(e, i, { mode: 'live', num: i + 1 + (placeholder ? 1 : 0), editing }))).join('');
  }

  _entryDeityHTML(e) {
    const deity = splitDeities(e.bhajan_deity)[0];
    return deity ? `<span class="deity-pill deity-${this._deitySlug(deity)}">${escHtml(deity)}</span>` : '';
  }

  _entryPitch(e) {
    const [indian = '', western = ''] = (e.pitch || '').split(' / ');
    return {
      indian: e.pitch_indian || indian,
      western: e.pitch_western || western,
      scale: this.bhajans.getById(e.bhajan_id)?.scale || '',
    };
  }

  // One entry of a session. mode: 'live' or 'detail' (a saved session). While `editing`,
  // tapping its singer, notes or pitch changes them.
  _entryHTML(e, i, { mode, num, editing }) {
    const live = mode === 'live';
    const title = escHtml(this._entryTitle(e));
    const singers = entrySingers(e).join(' · ');
    const pitch = this._entryPitch(e);
    const field = `data-entry-id="${escHtml(e.id)}" data-mode="${mode}"`;
    const remove = editing ? `<button class="entry-action-btn" data-action="remove" data-entry-id="${escHtml(e.id)}" aria-label="Remove ${title}">${ICONS.xSm}</button>` : '';
    const notes = e.notes ? `<em>${escHtml(e.notes)}</em>` : '';

    return `
      <div class="session-bhajan-entry${editing ? '' : ' entry-view-mode'}" data-entry-id="${escHtml(e.id)}">
        ${live && editing ? `<div class="entry-delete-bg"><span class="entry-delete-icon">${ICONS.trash}</span></div>` : ''}
        <div class="entry-content">
          ${editing ? this._dragHandleHTML(title) : ''}
          <div class="entry-num">${num}</div>
          <div class="entry-main">
            <div class="entry-title-row">
              <span class="entry-title ${live ? 'entry-title-link' : 'tl-title-link'}"${live && editing ? '' : KEY_BUTTON} data-bhajan-id="${escHtml(e.bhajan_id)}" data-entry-idx="${i}">${title}</span>
              ${this._entryDeityHTML(e)}
            </div>
            ${singers ? `<div class="entry-singer-row">
              <span class="entry-singer-chip${editing ? ' singer-editable' : ''}"${editing ? KEY_BUTTON : ''} ${field} title="${editing ? 'Edit singer' : ''}">${live ? `${ICONS.person} ` : ''}${escHtml(singers)}</span>
              ${editing
                ? `<span class="notes-editable entry-notes-inline"${KEY_BUTTON} ${field} title="Edit notes">${notes || '+ notes'}</span>`
                : notes.replace('<em>', '<em class="entry-notes-inline">')}
            </div>` : `<div class="entry-meta">
              ${editing ? `<span class="singer-editable singer-empty"${KEY_BUTTON} ${field} title="Add singer">+ singer</span>
              <span class="notes-editable"${KEY_BUTTON} ${field} title="Edit notes">${notes || '<span class="pitch-unset">+ notes</span>'}</span>` : notes}
            </div>`}
            <div class="entry-pitch-row">
              <span class="${editing ? 'pitch-editable' : ''}"${editing ? KEY_BUTTON : ''} ${field} title="${editing ? 'Edit pitch' : ''}">
                ${e.pitch
                  ? `<span class="pitch-badge pitch-gents session-pitch-badge">${escHtml(pitch.indian)}${pitch.western ? `<span class="pitch-sep"> •</span><span class="pitch-western-bold"> ${escHtml(pitch.western)}</span>` : ''}${pitch.scale ? `<span class="pitch-scale"> ${escHtml(pitch.scale)}</span>` : ''}</span>`
                  : (editing ? '<span class="pitch-unset">+ pitch</span>' : '')}
              </span>
            </div>
          </div>
          ${live ? remove : `<div class="entry-actions">
            <span class="tl-time">${formatTime(e.addedAt)}</span>
            ${remove}
          </div>`}
        </div>
      </div>`;
  }

  // The bhajan being sung: larger, with its lyrics
  _playingEntryHTML(e, i) {
    const singers = escHtml(entrySingers(e).join(' · '));
    const pitch = this._entryPitch(e);
    return `
        <div class="session-bhajan-entry session-entry-current session-entry-playing">
          <div class="playing-entry-header">
            <span class="entry-num entry-num-playing">▶</span>
            <div class="entry-main">
              <div class="entry-title-row">
                <span class="entry-title entry-title-link"${KEY_BUTTON} data-entry-id="${escHtml(e.id)}" data-bhajan-id="${escHtml(e.bhajan_id)}" data-entry-idx="${i}">${escHtml(this._entryTitle(e))}</span>
                ${this._entryDeityHTML(e)}
              </div>
              ${e.notes ? `<div class="entry-meta"><em>${escHtml(e.notes)}</em></div>` : ''}
            </div>
          </div>
          ${singers ? `<div class="playing-singer-display">
            <span class="playing-singer-pill" title="${singers}">${ICONS.person} ${singers}</span>
          </div>` : ''}
          ${e.pitch ? `<div class="playing-pitch-display">
            <span class="playing-pitch-indian">${escHtml(pitch.indian)}</span>
            ${pitch.western ? `<span class="playing-pitch-sep">•</span><span class="playing-pitch-western">${escHtml(pitch.western)}</span>` : ''}
            ${pitch.scale ? `<span class="playing-pitch-scale">${escHtml(pitch.scale)}</span>` : ''}
          </div>` : ''}
          ${this._playingLyricsHTML(this.bhajans.getById(e.bhajan_id))}
        </div>`;
  }

  // ─── Removing, with Undo ──────────────────────────────────────────────────

  // undo() returns false if it no longer can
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
    const entry = this._findEntry(entryId, mode);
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
      this._saveEntry(entryId, mode, { pitch: p?.combined || null, pitch_indian: p?.indian || null, pitch_western: p?.western || null });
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

  // ─── Inline notes and singer edit ─────────────────────────────────────────

  _inlineNotesEdit(triggerEl, entryId, mode) {
    const entry = this._findEntry(entryId, mode);
    if (!entry) return;
    this._inlineTextEdit(triggerEl, entry.notes || '', 'Add notes…', text =>
      this._saveEntry(entryId, mode, { notes: text.trim() || null }));
  }

  _inlineSingerEdit(triggerEl, entryId, mode) {
    const entry = this._findEntry(entryId, mode);
    if (!entry) return;
    this._inlineTextEdit(triggerEl, entrySingers(entry).join(', '), 'Singer(s), comma-separated…', text => {
      const singers = text.split(',').map(s => s.trim()).filter(Boolean);
      this._saveEntry(entryId, mode, { singers: singers.length ? singers : null });
    });
  }

  // A text field in place of triggerEl. Enter and leaving it save, Escape cancels.
  _inlineTextEdit(triggerEl, value, placeholder, save) {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'notes-inline-input form-input';
    inp.value = value;
    inp.placeholder = placeholder;

    triggerEl.replaceWith(inp);
    inp.focus();
    inp.select();

    let done = false;
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter')  inp.blur(); // blur saves
      if (ev.key === 'Escape') { done = true; inp.replaceWith(triggerEl); }
    });
    inp.addEventListener('blur', () => { if (!done) { done = true; save(inp.value); } });
  }

  // ─── Reading and changing an entry ────────────────────────────────────────

  // mode: 'live', or 'detail' for the saved session on screen
  _findEntry(entryId, mode) {
    const session = mode === 'live' ? this.liveState : this.sessions.get(this._detailSessionId);
    return (session?.bhajans || []).find(e => e.id === entryId);
  }

  // Sets the fields in `change`, in the session as it is by now
  _saveEntry(entryId, mode, change) {
    const changed = (list, fields) => (list || []).map(e => (e.id === entryId ? { ...e, ...fields } : e));
    if (mode === 'live') {
      if (!this.liveState) return; // closed meanwhile
      this._applyLiveEdit({ ...this.liveState, bhajans: changed(this.liveState.bhajans, change) });
      this._renderSession();
      return;
    }
    const session = this.sessions.get(this._detailSessionId);
    if (!session) return;
    this.sessions.save('singers' in change
      // `singer` is the old form of `singers`: it would show again if they are cleared
      ? withBhajans(session, changed(session.bhajans, { ...change, singer: null }))
      : { ...session, bhajans: changed(session.bhajans, change) }, { local: true });
    this._renderSessionDetail(this._detailSessionId);
  }
}

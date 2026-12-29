// New / Edit Bhajan and uploading catalog edits.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { escHtml, genId } from '../store.js?v=20261229.14';
import { GitHubStore } from '../github-store.js?v=20261229.14';
import {
  SONG_TYPES, TRACK_KINDS, PITCH_OPTIONS, LYRICS_SCRIPTS, pitchByIndian, pitchByCombined,
} from './shared.js?v=20261229.14';

export class BhajanFormPart {
  _bindBhajanForm() {
    // New / Edit Bhajan
    document.getElementById('btn-new-bhajan')?.addEventListener('click', () => this._openNewBhajanModal());
    document.getElementById('mbhajan-edit')?.addEventListener('click', () => {
      // The form opens over the details, which show the changes once it's saved
      const id = document.getElementById('mbhajan-add-to-session').dataset.bhajanId;
      this._openEditBhajanModal(id);
    });

    // New Bhajan modal
    document.getElementById('mnb-close')?.addEventListener('click', () => this._closeModal('modal-new-bhajan'));
    document.getElementById('btn-mnb-cancel')?.addEventListener('click', () => this._closeModal('modal-new-bhajan'));
    document.getElementById('modal-new-bhajan')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-new-bhajan')) this._closeModal('modal-new-bhajan');
    });
    document.getElementById('btn-mnb-submit')?.addEventListener('click', () => this._submitNewBhajanForm());
  }

  // ─── New / Edit Bhajan ────────────────────────────────────────────────────


  async _openNewBhajanModal() {
    if (!await this._warnNoPat('This new bhajan')) return;
    this._editBhajanId = null;
    document.getElementById('mnb-modal-title').textContent = 'New Bhajan';
    document.getElementById('btn-mnb-submit').textContent = 'Add Bhajan';
    document.getElementById('mnb-hint').textContent =
      'With GitHub sync, this is saved to the catalog for everyone. Without it, it stays on this device for 3 days.';
    this._mnbFill({});
    this._modalCleanup = this._modalCleanup || {};
    this._modalCleanup['modal-new-bhajan'] = () => { this._editBhajanId = null; };
    this._openModal('modal-new-bhajan');
    setTimeout(() => document.getElementById('mnb-title').focus(), 100);
  }

  async _openEditBhajanModal(id) {
    const b = this.bhajans.getById(id);
    if (!b) return;
    if (!await this._warnNoPat('Changes to this bhajan')) return;
    this._editBhajanId = id;
    this._editBhajanFrom = b;
    document.getElementById('mnb-modal-title').textContent = 'Edit Bhajan';
    document.getElementById('btn-mnb-submit').textContent = 'Save Changes';
    document.getElementById('mnb-hint').textContent =
      'Changes are applied immediately. With GitHub sync enabled they are committed to the catalog.';
    this._mnbFill(b);
    this._modalCleanup = this._modalCleanup || {};
    this._modalCleanup['modal-new-bhajan'] = () => { this._editBhajanId = null; };
    this._openModal('modal-new-bhajan');
    setTimeout(() => document.getElementById('mnb-title').focus(), 100);
  }

  // Fixed option lists and the row buttons; built once
  _mnbInit() {
    if (this._mnbReady) return;
    this._mnbReady = true;
    document.getElementById('mnb-type').innerHTML = Object.entries(SONG_TYPES)
      .map(([v, label]) => `<option value="${v}">${escHtml(label.replace(/s$/, '').replace(/s &/, ' &'))}</option>`).join('');
    document.getElementById('mnb-lyrics-script').innerHTML = '<option value="">Script…</option>' +
      Object.entries(LYRICS_SCRIPTS).map(([k, { label }]) => `<option value="${k}">${k} — ${label}</option>`).join('');
    document.getElementById('mnb-add-track').addEventListener('click', () => {
      const row = this._mnbTrackRow({ type: 'main', label: '', url: '' });
      document.getElementById('mnb-tracks').append(row);
      row.querySelector('.mnb-url').focus();
    });
    document.getElementById('mnb-add-video').addEventListener('click', () => {
      const row = this._mnbVideoRow({ id: '', title: '' });
      document.getElementById('mnb-videos').append(row);
      row.querySelector('.mnb-url').focus();
    });
    ['mnb-tracks', 'mnb-videos'].forEach(id => document.getElementById(id).addEventListener('click', e => {
      e.target.closest('.mnb-remove')?.closest('.mnb-row').remove();
    }));
  }

  _mnbFill(b) {
    this._mnbInit();
    const uniq = (field, split) => [...new Set(this.bhajans.bhajans.flatMap(x =>
      (x[field] ? (split ? x[field].split(',') : [x[field]]) : []).map(v => v.trim()).filter(Boolean)))].sort();
    const list = (id, vals) => document.getElementById(id).innerHTML =
      vals.map(v => `<option value="${escHtml(v)}">`).join('');
    list('mnb-deity-list', uniq('deity', true));
    // "Sanskrit / Hindi" is one language — split on commas only
    list('mnb-lang-list', uniq('language', true));
    list('mnb-raga-list', uniq('raga', false).map(r => r.replace(/^~\s*/, '')).filter((r, i, a) => a.indexOf(r) === i));
    list('mnb-beat-list', uniq('beat', false));

    const set = (id, v) => { document.getElementById(id).value = v || ''; };
    set('mnb-title', b.title);
    set('mnb-type', b.type || 'bhajan');
    set('mnb-deity', b.deity);
    set('mnb-language', b.language);
    set('mnb-raga', b.raga);
    set('mnb-beat', b.beat);
    this._mnbSelect('mnb-tempo', b.tempo);
    this._mnbSelect('mnb-level', b.level);
    this._mnbSelect('mnb-scale', b.scale);
    this._mnbPitchSelect('mnb-gents-pitch', b.gents_pitch_indian || b.gents_pitch);
    this._mnbPitchSelect('mnb-ladies-pitch', b.ladies_pitch_indian || b.ladies_pitch);
    set('mnb-tags', (b.tags || []).join(', '));
    set('mnb-lyrics', b.lyrics);
    this._mnbSelect('mnb-lyrics-script', b.lyrics_script);
    set('mnb-lyrics-native', b.lyrics_native);
    document.getElementById('mnb-native-section').open = !!b.lyrics_native;
    set('mnb-meaning', b.meaning);
    set('mnb-source-url', b.source_url);
    document.getElementById('mnb-tracks').replaceChildren(...this._bhajanTracks(b).map(t => this._mnbTrackRow(t)));
    document.getElementById('mnb-videos').replaceChildren(...(b.videos || []).map(v => this._mnbVideoRow(v)));
  }

  // Set a <select>, adding the value as an option first if the list lacks it
  // (older entries carry values like "Medium, Slow"), so saving doesn't drop it
  _mnbSelect(id, value) {
    const sel = document.getElementById(id);
    sel.querySelectorAll('option[data-extra]').forEach(o => o.remove());
    if (value && ![...sel.options].some(o => o.value === value)) {
      const o = new Option(value, value);
      o.dataset.extra = '1';
      sel.add(o);
    }
    sel.value = value || '';
  }

  _mnbPitchSelect(id, value) {
    const sel = document.getElementById(id);
    sel.innerHTML = '<option value="">—</option>' + ['Pancham', 'Madhyam'].map(series => `
      <optgroup label="${series}">${PITCH_OPTIONS.filter(p => p.series === series)
        .map(p => `<option value="${escHtml(p.indian)}">${escHtml(p.combined)}</option>`).join('')}</optgroup>`).join('');
    const p = pitchByIndian(value) || pitchByCombined(value);
    this._mnbSelect(id, p ? p.indian : value);
  }

  _mnbTrackRow(t) {
    const row = document.createElement('div');
    row.className = 'mnb-row mnb-track';
    if (t.source) { row.dataset.source = t.source; row.dataset.url = t.url; }
    row.innerHTML = `
      <select class="form-input mnb-kind" aria-label="Kind">${Object.entries(TRACK_KINDS)
        .map(([k, label]) => `<option value="${k}">${escHtml(label)}</option>`).join('')}</select>
      <input type="url" class="form-input mnb-url" placeholder="https://…/bhajan.mp3" aria-label="Audio URL" autocomplete="off">
      <input type="text" class="form-input mnb-label" placeholder="Label (optional), e.g. 19 Oct 2025 · Students" aria-label="Label" autocomplete="off">
      <button type="button" class="btn btn-ghost btn-sm mnb-remove" aria-label="Remove recording">✕</button>`;
    const kind = row.querySelector('.mnb-kind');
    if (!TRACK_KINDS[t.type]) kind.add(new Option(t.type, t.type));
    kind.value = t.type;
    row.querySelector('.mnb-url').value = t.url || '';
    row.querySelector('.mnb-label').value = t.label || '';
    return row;
  }

  _mnbVideoRow(v) {
    const row = document.createElement('div');
    row.className = 'mnb-row mnb-video';
    // Keep what the link doesn't say (title, chapter times) for videos left as they were
    if (v.id) row.dataset.video = JSON.stringify(v);
    row.innerHTML = `
      <input type="url" class="form-input mnb-url" placeholder="https://youtu.be/…" aria-label="YouTube link" autocomplete="off">
      <button type="button" class="btn btn-ghost btn-sm mnb-remove" aria-label="Remove video">✕</button>
      ${v.id ? `<p class="form-hint mnb-video-title">${escHtml(this._videoLabel(v))}${v.end != null ? `–${this._clock(v.end)}` : ''}</p>` : ''}`;
    row.querySelector('.mnb-url').value = v.id ? `https://youtu.be/${v.id}` : '';
    return row;
  }

  _mnbTracks() {
    return [...document.querySelectorAll('#mnb-tracks .mnb-track')].map(row => {
      const url = row.querySelector('.mnb-url').value.trim();
      const t = { type: row.querySelector('.mnb-kind').value, label: row.querySelector('.mnb-label').value.trim(), url };
      // The post link describes the recording it came with, not a URL typed over it
      if (row.dataset.source && row.dataset.url === url) t.source = row.dataset.source;
      return t;
    }).filter(t => t.url);
  }

  // Videos from the rows; null (with a toast) if a link isn't a YouTube video
  _mnbVideos() {
    const out = [];
    for (const row of document.querySelectorAll('#mnb-videos .mnb-video')) {
      const raw = row.querySelector('.mnb-url').value.trim();
      if (!raw) continue;
      const id = /^[\w-]{11}$/.test(raw) ? raw : this._youtubeId(raw);
      if (!id) { this._toast(`Not a YouTube video link: ${raw}`, 'error'); return null; }
      const old = row.dataset.video ? JSON.parse(row.dataset.video) : null;
      const v = old?.id === id ? old : { id, title: '' };
      if (!out.some(o => o.id === v.id && o.start === v.start)) out.push(v);
    }
    return out;
  }

  // From the title. One not in Roman letters would leave little or nothing: a made-up id
  _newBhajanId(title) {
    const plain = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const slug = plain.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-');
    const otherScript = /[^\p{Script=Latin}\P{L}]/u.test(title);
    if (!otherScript && /[a-z0-9]/.test(slug)) return slug;
    return this.bhajans.bhajans.find(b => b.title === title)?.id || genId('b');
  }

  async _submitNewBhajanForm() {
    const title = document.getElementById('mnb-title').value.trim();
    if (!title) { this._toast('Title is required', 'error'); return; }
    const videos = this._mnbVideos();
    if (!videos) return;
    const tracks = this._mnbTracks();
    const bad = tracks.find(t => !/^https?:\/\//.test(t.url));
    if (bad) { this._toast(`Recording links must start with https://: ${bad.url}`, 'error'); return; }

    const isEdit = !!this._editBhajanId;
    let id;

    if (isEdit) {
      id = this._editBhajanId;
    } else {
      id = this._newBhajanId(title);
      if (this.bhajans.getById(id)) {
        this._toast('A bhajan with a similar title already exists', 'warn');
        return;
      }
      // A YouTube video that's already one bhajan's own video means the
      // bhajan is in the catalog, often under another spelling of its title
      const ytIds = new Set([this._youtubeId(document.getElementById('mnb-source-url').value),
        ...videos.map(v => v.id)].filter(Boolean));
      const dup = this.bhajans.bhajans.find(b => b.videos?.some(v => ytIds.has(v.id) && v.start == null));
      if (dup) {
        const open = await this._confirm('Already in the catalog',
          `This video is already linked to “${dup.title}”. It's most likely the same bhajan — open it instead?`,
          'Open it');
        if (open) {
          this._closeModal('modal-new-bhajan');
          this._openBhajanModal(dup.id);
        }
        return;
      }
    }

    const existing = isEdit ? this._editBhajanFrom : {}; // as the form was filled
    const val = id => document.getElementById(id).value.trim();

    const gentsRaw  = val('mnb-gents-pitch');
    const ladiesRaw = val('mnb-ladies-pitch');
    const gp = pitchByIndian(gentsRaw);
    const lp = pitchByIndian(ladiesRaw);
    const native = val('mnb-lyrics-native');
    const script = val('mnb-lyrics-script');
    if (native && !script) { this._toast('Pick the script of the native lyrics', 'error'); return; }

    const bhajan = {
      ...existing,
      id,
      title,
      type:                val('mnb-type') || 'bhajan',
      deity:               val('mnb-deity'),
      language:            val('mnb-language'),
      raga:                val('mnb-raga'),
      tempo:               val('mnb-tempo'),
      level:               val('mnb-level'),
      gents_pitch:         gp ? gp.combined : gentsRaw,
      gents_pitch_indian:  gp ? gp.indian   : null,
      gents_pitch_western: gp ? gp.western  : null,
      ladies_pitch:         lp ? lp.combined : ladiesRaw,
      ladies_pitch_indian:  lp ? lp.indian   : null,
      ladies_pitch_western: lp ? lp.western  : null,
      scale:        val('mnb-scale'),
      beat:         val('mnb-beat'),
      tags:         [...new Set(val('mnb-tags').split(',').map(t => t.trim()).filter(Boolean))],
      source_url:   val('mnb-source-url'),
      lyrics:       val('mnb-lyrics'),
      meaning:      val('mnb-meaning'),
      // audio_url is the main (Sai Rhythms) recording, as build-bhajans.py sets it
      audio_tracks: tracks,
      audio_url:    tracks.find(t => t.type === 'main')?.url || null,
    };
    // A video added here has no title of its own; the Watch picker shows it as the bhajan
    videos.forEach(v => { v.title ||= title; });
    if (videos.length) bhajan.videos = videos; else delete bhajan.videos;
    if (native) Object.assign(bhajan, { lyrics_native: native, lyrics_script: script });
    else { delete bhajan.lyrics_native; delete bhajan.lyrics_script; }

    // Roles not known yet (offline start): queue it, in case this person can sync
    const queued = this.sessions instanceof GitHubStore || !this._roles || this._canSync();
    this.bhajans.recordLocalEdit(isEdit ? existing : null, bhajan, queued);
    this._editBhajanId = null;
    this._closeModal('modal-new-bhajan');
    this._renderBrowse();
    if (isEdit && this._bhajanModalId === id) this._openBhajanModal(id, this._bhajanModalContext);

    const action = isEdit ? 'updated' : 'added';
    if (this.sessions instanceof GitHubStore) {
      this._toast(`"${title}" ${action} — saving to GitHub…`);
      this._uploadBhajans();
    } else {
      this._toast(queued ? `"${title}" ${action} on this device. It uploads once connected to GitHub`
        : `"${title}" ${action} on this device for 3 days (no GitHub sync)`, 'success');
    }
  }

  // Upload the bhajan edits GitHub hasn't got yet. They stay queued on this device
  // until it has: tried after each edit, on connecting, and on coming back to the app.
  async _uploadBhajans() {
    if (!(this.sessions instanceof GitHubStore) || !this.bhajans.bhajans.length) return;
    if (this._uploadingBhajans) { this._uploadBhajansAgain = true; return; }
    const sent = this.bhajans.pendingEdits(), edits = Object.values(sent);
    if (!edits.length) return;
    this._uploadingBhajans = true;
    const what = edits.length === 1 ? `"${edits[0].bhajan.title}"` : `${edits.length} bhajans`;
    this._updateSyncIndicator('syncing');
    try {
      const done = await this.sessions.commitBhajans(sent, edits.length > 1 ? `Update ${edits.length} bhajans`
        : `${edits[0].base ? 'Edit' : 'Add'} bhajan: ${edits[0].bhajan.title}`);
      this.bhajans.markUploaded(sent, done);
      this._updateSyncIndicator('ok');
      const both = done.conflicts.map(c => `${c.title}: ${c.fields.map(f => f.replace(/_/g, ' ')).join(', ')}`).join('; ');
      if (both) this._toast(`Saved. Someone else had changed the same fields, and yours replaced them (${both})`, 'warn');
      else this._toast(`${what} saved to GitHub`, 'success');
      if (this._viewHash().startsWith('#browse')) this._renderBrowse();
    } catch (err) {
      console.warn('Bhajans not uploaded:', err);
      this._updateSyncIndicator('error');
      this._toast(`${what} kept on this device, will try GitHub again later: ${err.message}`, 'error');
    } finally {
      this._uploadingBhajans = false;
    }
    if (this._uploadBhajansAgain) { this._uploadBhajansAgain = false; this._uploadBhajans(); }
  }

  // Video id of a YouTube link (watch?v=, youtu.be/, shorts/, embed/), or null
  _youtubeId(url) {
    const m = (url || '').match(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([\w-]{11})/);
    return m ? m[1] : null;
  }
}

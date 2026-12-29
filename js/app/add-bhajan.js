// The Add Bhajan sheet, for the live session or a saved one.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { genId, escHtml } from '../store.js?v=20261229.14';
import {
  AARTI_ID, _isAutoAarti, pitchByIndian, pitchByCombined, pitchByWestern, splitPitchCombined, ICONS, withBhajans,
} from './shared.js?v=20261229.14';

export class AddBhajanPart {
  _bindAddBhajan() {
    // Add Bhajan modal
    document.getElementById('mab-close')?.addEventListener('click', () => this._closeModal('modal-add-bhajan'));
    document.getElementById('btn-mab-cancel')?.addEventListener('click', () => this._closeModal('modal-add-bhajan'));
    document.getElementById('modal-add-bhajan')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-add-bhajan')) this._closeModal('modal-add-bhajan');
    });
    document.getElementById('mab-search')?.addEventListener('input', () => {
      clearTimeout(this._mabSearchTimer);
      this._mabSearchTimer = setTimeout(() => this._mabSearch(), 180);
    });
    document.getElementById('mab-search')?.addEventListener('search', () => this._mabSearch());
    document.getElementById('btn-mab-back')?.addEventListener('click', () => this._mabGoStep(1));
    document.getElementById('btn-mab-add')?.addEventListener('click', () => this._mabConfirmAdd());
    document.getElementById('btn-pitch-gents')?.addEventListener('click', () => {
      const b = this._mabSelected;
      if (b?.gents_pitch) { this._setMabPitch(b.gents_pitch); this._setPitchSuggActive('gents'); }
    });
    document.getElementById('btn-pitch-ladies')?.addEventListener('click', () => {
      const b = this._mabSelected;
      if (b?.ladies_pitch) { this._setMabPitch(b.ladies_pitch); this._setPitchSuggActive('ladies'); }
    });
    // Dual pitch selects — bidirectional linking
    document.getElementById('mab-pitch-indian')?.addEventListener('change', e => {
      const p = pitchByIndian(e.target.value);
      document.getElementById('mab-pitch-western').value = p?.western || '';
      document.getElementById('mab-pitch').value         = p?.combined || '';
      this._clearPitchSuggActive();
    });
    document.getElementById('mab-pitch-western')?.addEventListener('change', e => {
      const series = pitchByIndian(document.getElementById('mab-pitch-indian').value)?.series || 'Pancham';
      const p = pitchByWestern(e.target.value, series);
      document.getElementById('mab-pitch-indian').value = p?.indian || '';
      document.getElementById('mab-pitch').value        = p?.combined || '';
      this._clearPitchSuggActive();
    });
    const singerInp = document.getElementById('mab-singer');
    if (singerInp) {
      singerInp.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); this._mabAddSingerFromInput(); }
        if (e.key === 'Backspace' && !singerInp.value && this._mabSingers.length) {
          this._mabSingers.pop();
          this._mabRenderSingerChips();
          this._mabUpdatePitchHint();
          this._mabUpdateSuggChips();
        }
      });
      singerInp.addEventListener('input', () => {
        if (singerInp.value.includes(',')) {
          singerInp.value = singerInp.value.replace(/,/g, '').trim();
          this._mabAddSingerFromInput();
        }
      });
      // datalist selection fires 'change' in most browsers
      singerInp.addEventListener('change', () => {
        if (singerInp.value.trim()) this._mabAddSingerFromInput();
      });
    }
    const singerSel = document.getElementById('mab-singer-select');
    if (singerSel) {
      singerSel.addEventListener('change', () => {
        const name = singerSel.value;
        if (name && !this._mabSingers.includes(name)) {
          this._mabSingers.push(name);
          this._mabRenderSingerChips();
          this._mabUpdatePitchHint();
          this._mabUpdateSuggChips();
        }
        singerSel.value = '';
      });
    }
  }

  // Sequencing rules: Ganesha → position 0; others sorted slow→fast; unknown tempo → end.
  // Only called on initial add — manual reorders are not affected.
  _insertWithSequencing(bhajans, newEntry, catalogBhajan) {
    const TEMPO_RANK = { 'Slow': 1, 'Medium Slow': 2, 'Medium, Slow': 2.5, 'Medium': 3, 'Medium Fast': 4, 'Fast': 5 };

    const isGanesha = (entry) => {
      const deity = entry.bhajan_deity || '';
      return deity.split(/[,/]/).map(d => d.trim()).some(d => d.toLowerCase() === 'ganesha');
    };

    if (isGanesha(newEntry)) {
      return [newEntry, ...bhajans];
    }

    const newRank = TEMPO_RANK[catalogBhajan?.tempo] ?? Infinity;
    if (newRank === Infinity) {
      return [...bhajans, newEntry];
    }

    // Find insertion point: after the last entry (Ganesha or non-Ganesha with rank ≤ newRank).
    // Ganesha always stays before all non-Ganesha entries.
    const result = [...bhajans];
    let insertAt = 0;

    for (let i = 0; i < result.length; i++) {
      if (isGanesha(result[i])) {
        insertAt = i + 1; // keep Ganesha before new entry
        continue;
      }
      const b = this.bhajans.getById(result[i].bhajan_id);
      const rank = TEMPO_RANK[b?.tempo] ?? Infinity;
      if (rank <= newRank) insertAt = i + 1;
    }

    result.splice(insertAt, 0, newEntry);
    return result;
  }

  // ─── Add Bhajan Modal ─────────────────────────────────────────────────────

  // Adds to the live session, or to the saved one whose id is given
  async _openAddBhajanModal(preselect = null, sessionId = null) {
    this._mabSessionId = sessionId;
    this._mabSelected = preselect || null;
    this._mabFilledFor = null;
    this._mabStep = preselect ? 2 : 1;

    document.getElementById('mab-search').value = '';
    document.getElementById('mab-notes').value = '';
    document.getElementById('mab-pitch').value = '';
    document.getElementById('mab-pitch-indian').value = '';
    document.getElementById('mab-pitch-western').value = '';
    document.getElementById('mab-pitch-hint').textContent = '';
    document.getElementById('pitch-suggestions-wrap')?.classList.add('hidden');
    document.getElementById('pitch-or-divider')?.classList.add('hidden');
    this._clearPitchSuggActive();

    // Populate singer autocomplete: session bhajan singers first, then all historical
    this._mabSingers = [];
    this._mabRenderSingerChips();
    const sessionSingers = new Set(this._mabEntries().flatMap(e => e.singers || (e.singer ? [e.singer] : [])));
    const allSingers = this.sessions.allSingerNames?.() || [];
    const suggestions = [...new Set([...sessionSingers, ...allSingers])];
    this._mabSuggestions = suggestions;
    document.getElementById('mab-singer-list').innerHTML =
      suggestions.map(s => `<option value="${escHtml(s)}">`).join('');

    // Singer dropdown: all known singers
    const singerSel = document.getElementById('mab-singer-select');
    if (singerSel) {
      singerSel.innerHTML = `<option value="">Select singer…</option>` +
        suggestions.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('');
      singerSel.value = '';
    }

    // Auto-add the logged-in user's singer name as the first chip
    const mySingerName = this._userProfile?.singerName;
    if (mySingerName && !this._mabSingers.includes(mySingerName)) {
      this._mabSingers.push(mySingerName);
      this._mabRenderSingerChips();
      this._mabUpdatePitchHint?.();
      this._mabUpdateSuggChips?.();
    }

    if (preselect) {
      this._mabShowStep2(preselect);
    } else {
      this._mabGoStep(1);
      this._mabSearch('');
    }

    this._openModal('modal-add-bhajan');
    if (!preselect) setTimeout(() => document.getElementById('mab-search').focus(), 100);
  }

  // The entries of the session the Add Bhajan sheet adds to
  _mabEntries() {
    const session = this._mabSessionId ? this.sessions.get(this._mabSessionId) : this.liveState;
    return session?.bhajans || [];
  }

  _mabGoStep(step) {
    this._mabStep = step;
    const s1 = document.getElementById('mab-step-search');
    const s2 = document.getElementById('mab-step-details');
    const backBtn = document.getElementById('btn-mab-back');
    const addBtn  = document.getElementById('btn-mab-add');

    if (step === 1) {
      s1.classList.remove('hidden');
      s2.classList.add('hidden');
      backBtn.classList.add('hidden');
      addBtn.classList.add('hidden');
      this._mabSelected = null;
    } else {
      s1.classList.add('hidden');
      s2.classList.remove('hidden');
      backBtn.classList.remove('hidden');
      addBtn.classList.remove('hidden');
    }
  }

  _mabSearch(q) {
    const query = q !== undefined ? q : document.getElementById('mab-search').value;
    const results = this.bhajans.search(query).slice(0, 50);
    const el = document.getElementById('mab-search-results');
    if (!results.length) {
      el.innerHTML = `<div class="empty-state" style="padding:1rem 0"><p class="text-muted">No results</p></div>`;
      return;
    }
    el.innerHTML = results.map(b => this._bhajanItemHTML(b)).join('');
    el.querySelectorAll('.bhajan-item').forEach(item => {
      item.addEventListener('click', () => {
        const b = this.bhajans.getById(item.dataset.id);
        if (b) this._mabShowStep2(b);
      });
    });
  }

  _mabShowStep2(b) {
    this._mabSelected = b;
    this._mabGoStep(2);
    if (this._mabFilledFor !== b.id) {
      // What was filled in for a bhajan picked before this one isn't this one's
      this._mabFilledFor = b.id;
      this._setMabPitch('');
      this._clearPitchSuggActive();
      document.getElementById('mab-notes').value = '';
    }

    document.getElementById('mab-selected-info').innerHTML = `
      <div class="mab-sel-title">${escHtml(b.title)}</div>
      <div class="mab-sel-meta">${escHtml([b.deity, b.language, b.tempo].filter(Boolean).join(' · '))}</div>`;

    // Deity / duplicate hint
    const existing = this._mabEntries();
    const hintEl = document.getElementById('mab-session-hint');
    if (existing.some(e => e.bhajan_id === b.id)) {
      hintEl.innerHTML = `<div class="mab-hint mab-hint-error">${ICONS.xCircle} Already in this session</div>`;
    } else {
      const deities = b.deity ? b.deity.split(/[,/]/).map(d => d.trim()).filter(Boolean) : [];
      const sameCount = deities.length ? existing.filter(e =>
        e.bhajan_deity && deities.some(d =>
          e.bhajan_deity.split(/[,/]/).map(x => x.trim()).includes(d)
        )
      ).length : 0;
      const isGanesha = deities.some(d => d.toLowerCase() === 'ganesha');
      if (isGanesha && sameCount > 0) {
        hintEl.innerHTML = `<div class="mab-hint mab-hint-warn">${ICONS.warning} ${sameCount} Ganesha bhajan${sameCount > 1 ? 's' : ''} already in session — add only if intentional</div>`;
      } else if (sameCount > 0) {
        const label = escHtml(deities.join(', '));
        hintEl.innerHTML = `<div class="mab-hint mab-hint-info">${ICONS.info} ${sameCount} ${label} bhajan${sameCount > 1 ? 's' : ''} already in session</div>`;
      } else {
        hintEl.innerHTML = '';
      }
    }

    // Set pitch buttons labels (show Indian · Western · Scale)
    const scaleSuffix = b.scale ? ` · ${b.scale}` : '';
    const gpLabel = b.gents_pitch_indian
      ? `${b.gents_pitch_indian} · ${b.gents_pitch_western}${scaleSuffix}`
      : (b.gents_pitch ? b.gents_pitch.split('/')[0].trim() : '');
    const lpLabel = b.ladies_pitch_indian
      ? `${b.ladies_pitch_indian} · ${b.ladies_pitch_western}${scaleSuffix}`
      : (b.ladies_pitch ? b.ladies_pitch.split('/')[0].trim() : '');
    document.getElementById('btn-pitch-gents').textContent = gpLabel ? `G: ${gpLabel}` : 'Gents';
    document.getElementById('btn-pitch-ladies').textContent = lpLabel ? `L: ${lpLabel}` : 'Ladies';
    document.getElementById('btn-pitch-gents').style.display = b.gents_pitch ? '' : 'none';
    document.getElementById('btn-pitch-ladies').style.display = b.ladies_pitch ? '' : 'none';
    const hasAnySugg = !!(b.gents_pitch || b.ladies_pitch);
    document.getElementById('pitch-suggestions-wrap')?.classList.toggle('hidden', !hasAnySugg);
    document.getElementById('pitch-or-divider')?.classList.toggle('hidden', !hasAnySugg);

    this._mabUpdatePitchHint();
  }

  // Set all three pitch fields (combined, Indian, Western) from a combined string
  _setMabPitch(combined) {
    const p = pitchByCombined(combined);
    document.getElementById('mab-pitch').value         = p?.combined || combined || '';
    document.getElementById('mab-pitch-indian').value  = p?.indian   || combined.split(' / ')[0]?.trim() || '';
    document.getElementById('mab-pitch-western').value = p?.western  || combined.split(' / ')[1]?.trim() || '';
  }

  _setPitchSuggActive(which) {
    document.getElementById('btn-pitch-gents')?.classList.toggle('pitch-sugg-active', which === 'gents');
    document.getElementById('btn-pitch-ladies')?.classList.toggle('pitch-sugg-active', which === 'ladies');
  }

  _clearPitchSuggActive() {
    document.getElementById('btn-pitch-gents')?.classList.remove('pitch-sugg-active');
    document.getElementById('btn-pitch-ladies')?.classList.remove('pitch-sugg-active');
  }

  _mabAddSingerFromInput() {
    const inp = document.getElementById('mab-singer');
    const name = inp.value.trim();
    if (name && !this._mabSingers.includes(name)) {
      this._mabSingers.push(name);
      this._mabRenderSingerChips();
      this._mabUpdatePitchHint();
      this._mabUpdateSuggChips();
    }
    inp.value = '';
    inp.focus();
  }

  _mabRenderSingerChips() {
    const box = document.getElementById('mab-singers-box');
    const inp = document.getElementById('mab-singer');
    if (!box || !inp) return;
    box.querySelectorAll('.singer-chip-sm').forEach(c => c.remove());
    for (const name of this._mabSingers) {
      const chip = document.createElement('span');
      chip.className = 'singer-chip-sm';
      chip.innerHTML = `${escHtml(name)}<button type="button" class="chip-x" aria-label="Remove ${escHtml(name)}">×</button>`;
      chip.querySelector('.chip-x').addEventListener('click', () => {
        this._mabSingers = this._mabSingers.filter(n => n !== name);
        this._mabRenderSingerChips();
        this._mabUpdatePitchHint();
        this._mabUpdateSuggChips();
      });
      box.insertBefore(chip, inp);
    }
    inp.placeholder = this._mabSingers.length ? 'Add another…' : 'Or type a new name…';
  }

  _mabUpdateSuggChips() {
    const singerSel = document.getElementById('mab-singer-select');
    if (singerSel) {
      [...singerSel.options].forEach(opt => {
        if (opt.value) opt.disabled = this._mabSingers.includes(opt.value);
      });
    }
  }

  _mabUpdatePitchHint() {
    const singer = this._mabSingers[0] || null;
    const b = this._mabSelected;
    const hintEl   = document.getElementById('mab-pitch-hint');
    const combined = document.getElementById('mab-pitch').value;

    if (singer && b) {
      const prevPitch = this.sessions.singerBhajanPitch(singer, b.id);
      if (prevPitch) {
        this._setMabPitch(prevPitch);
        hintEl.textContent = `↺ ${singer} sang this at ${prevPitch} before`;
        return;
      }
      const usual = this.sessions.singerUsualPitch(singer);
      if (usual) {
        hintEl.innerHTML = `${ICONS.bulb} ${escHtml(singer)}'s usual pitch: ${escHtml(usual)}`;
        if (!combined) this._setMabPitch(usual);
        return;
      }
    }
    hintEl.textContent = '';
    if (!combined && b?.gents_pitch) { this._setMabPitch(b.gents_pitch); this._setPitchSuggActive('gents'); }
  }

  // A name still typed in the box counts, though it isn't a chip yet
  _mabTakeTypedSinger() {
    const typed = document.getElementById('mab-singer').value.trim();
    if (typed && !this._mabSingers.includes(typed)) this._mabSingers.push(typed);
  }

  // The new entry, from what the sheet holds
  _mabEntry(b) {
    const pitch = document.getElementById('mab-pitch').value.trim();
    const { pitch_indian, pitch_western } = splitPitchCombined(pitch);
    return {
      id: genId('e'),
      bhajan_id:    b.id,
      bhajan_title: b.title,
      bhajan_deity: b.deity,
      singers:       this._mabSingers.length ? [...this._mabSingers] : null,
      pitch:         pitch || null,
      pitch_indian:  pitch_indian || null,
      pitch_western: pitch_western || null,
      notes:         document.getElementById('mab-notes').value.trim() || null,
      addedAt:       Date.now(),
    };
  }

  // Add to a session in the history. Nothing is blocked there: it records what was
  // sung, and an old session may have no singers noted.
  _mabAddToSaved(id, b) {
    const session = this.sessions.get(id);
    if (!session) { this._closeModal('modal-add-bhajan'); this._toast('This session is no longer here', 'warn'); return; }
    this._mabTakeTypedSinger();
    const bhajans = this._insertWithSequencing(session.bhajans || [], this._mabEntry(b), b);
    // In edit mode, Done uploads; outside it there's no Done, so upload shortly
    this.sessions.save(withBhajans(session, bhajans), { local: this._detailEditMode });
    this._closeModal('modal-add-bhajan');
    this._renderSessionDetail(id);
    this._toast(`Added: ${b.title}`, 'success');
  }

  async _mabConfirmAdd() {
    const b = this._mabSelected;
    if (!b) return;
    if (this._mabSessionId) { this._mabAddToSaved(this._mabSessionId, b); return; }

    const allBhajans = this.liveState?.bhajans || [];
    // Strip Aarti for duplicate/sequencing checks; it gets re-appended after insertion
    const aartiEntry = allBhajans.find(_isAutoAarti);
    const existing = aartiEntry ? allBhajans.filter(e => !_isAutoAarti(e)) : allBhajans;

    // Hard block: same bhajan already in session
    if (existing.some(e => e.bhajan_id === b.id)) {
      this._toast(`"${b.title}" is already in this session`, 'error');
      return;
    }

    // Ganesha warning: confirm before adding a second+ Ganesha bhajan
    const deities = b.deity ? b.deity.split(/[,/]/).map(d => d.trim()) : [];
    if (deities.some(d => d.toLowerCase() === 'ganesha')) {
      const ganeshCount = existing.filter(e =>
        e.bhajan_deity && e.bhajan_deity.split(/[,/]/).map(x => x.trim()).some(d => d.toLowerCase() === 'ganesha')
      ).length;
      if (ganeshCount > 0 && !await this._confirm(
        'Another Ganesha bhajan?',
        `There ${ganeshCount === 1 ? 'is' : 'are'} already ${ganeshCount} Ganesha bhajan${ganeshCount > 1 ? 's' : ''} in this session.`,
        'Add Anyway'
      )) {
        return;
      }
      if (!this.liveState) return;
    }

    this._mabTakeTypedSinger();
    if (!this._mabSingers.length) {
      this._toast('Singer name is required', 'error');
      document.getElementById('mab-singer').focus();
      return;
    }

    const entry = this._mabEntry(b);

    // The list as it is now: others may have changed it while the question above was open
    const current  = (this.liveState.bhajans || []).filter(e => !_isAutoAarti(e));
    const inserted = this._insertWithSequencing(current, entry, b);
    // Re-append Aarti at the end so it always stays last during play mode —
    // unless the Aarati itself was just added on purpose (no second copy)
    const newBhajans = aartiEntry && b.id !== AARTI_ID ? [...inserted, aartiEntry] : inserted;

    const updated = { ...this.liveState, bhajans: newBhajans };
    this._applyLiveEdit(updated, { type: 'add-bhajan', entry });
    this._closeModal('modal-add-bhajan');
    this._renderSession();
    this._toast(`Added: ${b.title}`, 'success');
  }
}

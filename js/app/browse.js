// Browse: search, filters, the All / Listen / Watch lists, and Sung Bhajans.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { escHtml } from '../store.js?v=20261229.11';
import {
  SONG_TYPES, MEDIA_KINDS, AUDIO_KINDS, BROWSE_MODES, BROWSE_PAGE, VIDEO_SOURCES, BROWSE_NOUNS, ICONS,
} from './shared.js?v=20261229.11';

export class BrowsePart {
  _bindBrowse() {
    // Browse — debounce typing to avoid Levenshtein search on every keystroke;
    // 'search' covers the clear-X button which should respond immediately.
    const browseSearch = document.getElementById('browse-search');
    browseSearch?.addEventListener('input', () => {
      clearTimeout(this._browseSearchTimer);
      this._browseSearchTimer = setTimeout(() => this._applyBrowseFilters(), 220);
    });
    browseSearch?.addEventListener('search', () => this._applyBrowseFilters());
    document.getElementById('filter-deity')?.addEventListener('change', () => this._applyBrowseFilters());
    document.getElementById('filter-language')?.addEventListener('change', () => this._applyBrowseFilters());
    // filter-tempo and filter-level are hidden selects managed by chip buttons — no change listener needed
    // filter-sung is a hidden select managed by the filter modal — no change listener needed
    document.querySelectorAll('.browse-mode-btn').forEach(btn =>
      btn.addEventListener('click', () => this._setBrowseMode(btn.dataset.mode)));
    document.getElementById('browse-play-all')?.addEventListener('click', () => this._playBrowseQueue(0));

    // Sung bhajans back
    document.getElementById('btn-sung-back')?.addEventListener('click', () => { location.hash = '#dashboard'; });

    // Filter modal
    document.getElementById('btn-clear-filters')?.addEventListener('click', () => this._openFilterModal());
    document.getElementById('mfilter-close')?.addEventListener('click', () => this._closeFilterModal());
    document.getElementById('modal-filters')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-filters')) this._closeFilterModal();
    });
    document.getElementById('fmodal-clear')?.addEventListener('click', () => this._clearBrowseFilters());
    document.getElementById('fmodal-done')?.addEventListener('click', () => this._closeFilterModal());
    document.getElementById('filter-by-singer')?.addEventListener('change', () => {
      const val = document.getElementById('filter-by-singer').value;
      const sungEl = document.getElementById('filter-sung');
      if (sungEl) sungEl.value = val;
      this._syncFilterModalUI();
      this._applyBrowseFilters();
    });
  }

  // ─── Browse ───────────────────────────────────────────────────────────────

  _populateFilters() {
    const deityEl    = document.getElementById('filter-deity');
    const langEl     = document.getElementById('filter-language');
    const tempoEl    = document.getElementById('filter-tempo');
    const levelEl    = document.getElementById('filter-level');
    const tempoChips = document.getElementById('fmodal-tempo-chips');
    const levelChips = document.getElementById('fmodal-level-chips');
    const typeEl     = document.getElementById('filter-type');
    const typeChips  = document.getElementById('fmodal-type-chips');

    // Only offer types the catalog actually has
    const present = new Set(this.bhajans.bhajans.map(b => b.type || 'bhajan'));
    Object.entries(SONG_TYPES).filter(([k]) => present.has(k)).forEach(([key, label]) => {
      typeEl?.append(new Option(label, key));
      if (!typeChips) return;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'fmodal-chip-btn';
      btn.textContent = label; btn.dataset.type = key;
      btn.addEventListener('click', () => {
        typeEl.value = typeEl.value === key ? '' : key;
        this._syncFilterModalUI();
        this._applyBrowseFilters();
      });
      typeChips.append(btn);
    });

    const deities = this.bhajans.uniqueValues('deity');
    const langs   = this.bhajans.uniqueValues('language');
    const tempos  = ['Slow', 'Medium Slow', 'Medium', 'Medium Fast', 'Fast'];
    const levels  = ['Simple', 'Intermediate', 'Advanced'];

    deities.forEach(d => deityEl.append(new Option(d, d)));
    langs.forEach(l => langEl.append(new Option(l, l)));

    tempos.forEach(t => {
      tempoEl.append(new Option(t, t));
      if (tempoChips) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-chip-btn';
        btn.textContent = t;
        btn.addEventListener('click', () => {
          const val = tempoEl.value === t ? '' : t;
          tempoEl.value = val;
          document.querySelectorAll('#fmodal-tempo-chips .fmodal-chip-btn')
            .forEach(b => b.classList.toggle('active', b.textContent === val));
          this._applyBrowseFilters();
        });
        tempoChips.append(btn);
      }
    });

    levels.forEach(l => {
      levelEl.append(new Option(l, l));
      if (levelChips) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-chip-btn';
        btn.textContent = l;
        btn.addEventListener('click', () => {
          const val = levelEl.value === l ? '' : l;
          levelEl.value = val;
          document.querySelectorAll('#fmodal-level-chips .fmodal-chip-btn')
            .forEach(b => b.classList.toggle('active', b.textContent === val));
          this._applyBrowseFilters();
        });
        levelChips.append(btn);
      }
    });

    // Media: any number of kinds; a bhajan matches if it has any of them
    const mediaChips = document.getElementById('fmodal-media-chips');
    Object.entries(MEDIA_KINDS).forEach(([kind, { label }]) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'fmodal-chip-btn';
      btn.textContent = label; btn.dataset.kind = kind;
      btn.addEventListener('click', () => this._toggleMediaFilter(kind));
      mediaChips?.append(btn);
    });

    // Video (Watch mode): one source at a time
    const videoEl = document.getElementById('filter-video');
    const videoChips = document.getElementById('fmodal-video-chips');
    Object.entries(VIDEO_SOURCES).forEach(([src, { label }]) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'fmodal-chip-btn';
      btn.textContent = label; btn.dataset.src = src;
      btn.addEventListener('click', () => {
        videoEl.value = videoEl.value === src ? '' : src;
        this._syncFilterModalUI();
        this._applyBrowseFilters();
      });
      videoChips?.append(btn);
    });
  }

  _renderBrowse() {
    this._bhajanCounts = this.sessions.bhajanSungCounts();

    const mySingerName = this._userProfile?.singerName;
    const singers = this.sessions.topSingersFrom(200).map(s => s.name).sort();

    // Keep filter-sung hidden select populated (needed by _sungIdsForFilter for valid .value assignment)
    const sungEl = document.getElementById('filter-sung');
    if (sungEl) {
      const prev = sungEl.value;
      sungEl.innerHTML = `<option value="">All Bhajans</option>
        ${this.auth?.currentUser ? '<option value="favourites">⭐ My Favourites</option>' : ''}
        ${mySingerName ? `<option value="${escHtml(mySingerName)}">⭐ Sung by me</option>` : ''}
        <option value="sung">Sung Bhajans</option>
        ${singers.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('')}`;
      if (this._pendingBrowseFilter) {
        sungEl.value = this._pendingBrowseFilter;
        this._pendingBrowseFilter = null;
      } else if (prev) {
        sungEl.value = prev;
      }
    }

    // Populate by-singer select in the modal (only static option: All Singers)
    const bySingerEl = document.getElementById('filter-by-singer');
    if (bySingerEl) {
      const prevSinger = bySingerEl.value;
      while (bySingerEl.options.length > 1) bySingerEl.remove(1);
      singers.forEach(n => bySingerEl.append(new Option(n, n)));
      if (prevSinger) bySingerEl.value = prevSinger;
    }

    // Rebuild modal toggle row based on current auth / singer state
    const toggleRow = document.getElementById('fmodal-toggle-row');
    if (toggleRow) {
      toggleRow.innerHTML = '';
      if (this.auth?.currentUser) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-toggle-btn';
        btn.id = 'fmodal-toggle-favs'; btn.innerHTML = `${ICONS.star} My Favourites`;
        btn.addEventListener('click', () => {
          const sEl = document.getElementById('filter-sung');
          if (!sEl) return;
          sEl.value = sEl.value === 'favourites' ? '' : 'favourites';
          const bsEl = document.getElementById('filter-by-singer');
          if (bsEl) bsEl.value = '';
          this._syncFilterModalUI();
          this._applyBrowseFilters();
        });
        toggleRow.append(btn);
      }
      if (mySingerName) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-toggle-btn';
        btn.id = 'fmodal-toggle-sung'; btn.innerHTML = `${ICONS.star} Sung by Me`;
        btn.addEventListener('click', () => {
          const sEl = document.getElementById('filter-sung');
          if (!sEl) return;
          sEl.value = sEl.value === mySingerName ? '' : mySingerName;
          const bsEl = document.getElementById('filter-by-singer');
          if (bsEl) bsEl.value = '';
          this._syncFilterModalUI();
          this._applyBrowseFilters();
        });
        toggleRow.append(btn);
      }
      if (this.series) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-toggle-btn';
        btn.id = 'fmodal-toggle-allsung'; btn.innerHTML = `${ICONS.star} All Sung`;
        btn.addEventListener('click', () => {
          const sEl = document.getElementById('filter-sung');
          if (!sEl) return;
          sEl.value = sEl.value === 'sung' ? '' : 'sung';
          const bsEl = document.getElementById('filter-by-singer');
          if (bsEl) bsEl.value = '';
          this._syncFilterModalUI();
          this._applyBrowseFilters();
        });
        toggleRow.append(btn);
      }
      const showSection = document.getElementById('fmodal-section-show');
      if (showSection) showSection.classList.toggle('hidden', !toggleRow.children.length);
    }

    this._syncFilterModalUI();
    this._applyBrowseFilters();
  }

  _applyBrowseFilters() {
    const q        = document.getElementById('browse-search').value;
    const deity    = document.getElementById('filter-deity').value;
    const language = document.getElementById('filter-language').value;
    const tempo    = document.getElementById('filter-tempo').value;
    const level    = document.getElementById('filter-level').value;
    const sung     = document.getElementById('filter-sung')?.value || '';
    const type     = document.getElementById('filter-type')?.value || '';
    const mode     = this._browseMode || 'all';
    // Each mode applies only the media filters its sheet offers: Listen its
    // recording kinds, Watch its video source (every result has a video)
    const media    = this._mediaFilter().filter(k => mode === 'all' || (mode === 'listen' && AUDIO_KINDS.includes(k)));
    const video    = mode === 'watch' ? this._videoFilter() : '';
    this._syncBrowseModeUI();

    if (sung === 'favourites' && !this.auth?.currentUser) {
      this._browseFiltered = [];
      document.getElementById('browse-count-badge').textContent = '0';
      document.getElementById('browse-list').classList.remove('watch-grid');
      if (mode === 'listen') this._renderListenChips([], media);
      this._syncPlayAll();
      document.getElementById('browse-list').innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${ICONS.heartLg}</div>
          <p>Sign in to see your favourites</p>
          <button class="btn btn-primary btn-sm" id="browse-signin-btn">Sign in with Google</button>
        </div>`;
      document.getElementById('browse-signin-btn')?.addEventListener('click', () => this._handleSignIn());
      return;
    }

    this._browseFiltered = this.bhajans.search(q, { deity, language, tempo, level });
    if (type) this._browseFiltered = this._browseFiltered.filter(b => (b.type || 'bhajan') === type);
    // Listen lists what can be played, Watch what has a video
    if (mode === 'listen') this._browseFiltered = this._browseFiltered.filter(b => this._bhajanTracks(b).length);
    if (mode === 'watch') this._browseFiltered = this._browseFiltered.filter(b => this._hasMedia(b, 'video'));

    if (sung) {
      const sungIds = this._sungIdsForFilter(sung);
      this._browseFiltered = this._browseFiltered.filter(b => sungIds.has(b.id));
      // Sort by sung count (most first) when no text query
      if (!q) {
        const counts = this._bhajanCounts || {};
        this._browseFiltered.sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0));
      }
    }

    if (mode === 'listen') this._renderListenChips(this._browseFiltered, media);
    if (mode === 'watch') this._videoCounts = Object.fromEntries(Object.entries(VIDEO_SOURCES).map(([src, { test }]) =>
      [src, this._browseFiltered.filter(b => (b.videos || []).some(test)).length]));
    if (video) this._browseFiltered = this._browseFiltered.filter(b => (b.videos || []).some(VIDEO_SOURCES[video].test));
    if (media.length) this._browseFiltered = this._browseFiltered.filter(b => media.some(k => this._hasMedia(b, k)));

    this._browsePage = 0;
    const count = this._browseFiltered.length;
    this._syncPlayAll();
    document.getElementById('browse-count-badge').textContent = count;

    // Reflect active state on modal selects
    document.getElementById('filter-deity')?.classList.toggle('active', !!deity);
    document.getElementById('filter-language')?.classList.toggle('active', !!language);
    const mySingerName = this._userProfile?.singerName;
    const isSingerToggle = sung === 'favourites' || (mySingerName && sung === mySingerName);
    document.getElementById('filter-by-singer')?.classList.toggle('active', !!(sung && !isSingerToggle));

    // Update done button text with current result count
    const doneBtn = document.getElementById('fmodal-done');
    const noun = BROWSE_NOUNS[mode];
    if (doneBtn) doneBtn.textContent = count ? `Show ${count} ${count === 1 ? noun.one : noun.many}` : `Show ${noun.many}`;
    this._syncFilterSheetMode();

    // Update funnel/✕ button state
    const hasActiveFilter = !!(q || deity || language || tempo || level || sung || media.length || type || video);
    const clearBtn = document.getElementById('btn-clear-filters');
    if (clearBtn) {
      clearBtn.classList.toggle('active', hasActiveFilter);
      clearBtn.title = hasActiveFilter ? 'Filters active' : 'Open filters';
      clearBtn.setAttribute('aria-label', hasActiveFilter ? 'Filters active — open modal' : 'Open filters');
    }

    // Render read-only active filter chips in the strip
    this._renderActiveFilterChips({ q, deity, language, tempo, level, sung, media, type, video });

    this._renderBrowsePage();
  }

  _clearBrowseFilters() {
    document.getElementById('browse-search').value = '';
    ['filter-sung', 'filter-deity', 'filter-language', 'filter-tempo', 'filter-level', 'filter-media', 'filter-video', 'filter-type'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const bsEl = document.getElementById('filter-by-singer');
    if (bsEl) bsEl.value = '';
    this._syncFilterModalUI();
    this._applyBrowseFilters();
  }

  _renderActiveFilterChips({ q, deity, language, tempo, level, sung, media, type, video }) {
    const strip = document.getElementById('browse-filter-chips');
    if (!strip) return;
    strip.innerHTML = '';
    const wrap = strip.closest('.filter-bar-wrap');
    const mySingerName = this._userProfile?.singerName;
    const labels = [];
    if (sung === 'favourites') labels.push('⭐ My Favourites');
    else if (mySingerName && sung === mySingerName) labels.push('⭐ Sung by Me');
    else if (sung === 'sung') labels.push('All Sung Bhajans');
    else if (sung) labels.push(sung);
    if (deity) labels.push(deity);
    if (language) labels.push(language);
    if (tempo) labels.push(tempo);
    if (level) labels.push(level);
    if (type) labels.push(SONG_TYPES[type] || type);
    // Listen mode shows its recording kinds as chips of their own
    if (this._browseMode !== 'listen') media.forEach(k => labels.push(MEDIA_KINDS[k].label));
    if (video) labels.push(VIDEO_SOURCES[video].label);
    if (wrap) wrap.classList.toggle('hidden', labels.length === 0);
    if (labels.length === 0) return;
    const clearChip = document.createElement('button');
    clearChip.className = 'filter-clear-chip';
    clearChip.innerHTML = ICONS.xSm;
    clearChip.setAttribute('aria-label', 'Clear all filters');
    clearChip.addEventListener('click', e => { e.stopPropagation(); this._clearBrowseFilters(); });
    strip.append(clearChip);
    labels.forEach(label => {
      const chip = document.createElement('span');
      chip.className = 'filter-active-chip';
      chip.textContent = label;
      strip.append(chip);
    });
  }

  _syncFilterModalUI() {
    const sungVal = document.getElementById('filter-sung')?.value || '';
    const mySingerName = this._userProfile?.singerName;

    const favsBtn = document.getElementById('fmodal-toggle-favs');
    if (favsBtn) favsBtn.classList.toggle('active', sungVal === 'favourites');
    const sungBtn = document.getElementById('fmodal-toggle-sung');
    if (sungBtn) sungBtn.classList.toggle('active', !!(mySingerName && sungVal === mySingerName));
    const allSungBtn = document.getElementById('fmodal-toggle-allsung');
    if (allSungBtn) allSungBtn.classList.toggle('active', sungVal === 'sung');
    const media = this._mediaFilter();
    document.querySelectorAll('#fmodal-media-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', media.includes(b.dataset.kind)));

    const isSingerToggle = sungVal === 'favourites' || sungVal === 'sung' || (mySingerName && sungVal === mySingerName);
    const bySingerEl = document.getElementById('filter-by-singer');
    if (bySingerEl) {
      bySingerEl.value = isSingerToggle ? '' : sungVal;
      bySingerEl.classList.toggle('active', !isSingerToggle && !!sungVal);
    }

    const tempo = document.getElementById('filter-tempo')?.value || '';
    document.querySelectorAll('#fmodal-tempo-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', b.textContent === tempo));

    const level = document.getElementById('filter-level')?.value || '';
    document.querySelectorAll('#fmodal-level-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', b.textContent === level));

    const type = document.getElementById('filter-type')?.value || '';
    document.querySelectorAll('#fmodal-type-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', b.dataset.type === type));

    const video = this._videoFilter();
    document.querySelectorAll('#fmodal-video-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', b.dataset.src === video));
  }

  // Fit the filter sheet to the Browse mode: All filters by any media, Listen by
  // recording kind (with how many results have each, as on its chips), Watch by
  // whether the video is the bhajan's own or a chapter of a compilation
  _syncFilterSheetMode() {
    const mode = this._browseMode || 'all';
    const title = document.getElementById('mfilter-title');
    if (title) title.textContent = BROWSE_NOUNS[mode].title;
    document.getElementById('fmodal-section-media')?.classList.toggle('hidden', mode === 'watch');
    document.getElementById('fmodal-section-video')?.classList.toggle('hidden', mode !== 'watch');
    const label = document.getElementById('fmodal-media-label');
    if (label) label.textContent = mode === 'listen' ? 'Recording' : 'Media';
    const media = this._mediaFilter();
    const counts = this._listenCounts || {};
    document.querySelectorAll('#fmodal-media-chips .fmodal-chip-btn').forEach(b => {
      const k = b.dataset.kind;
      const listen = mode === 'listen';
      b.classList.toggle('hidden', listen && (k === 'video' || (!counts[k] && !media.includes(k))));
      b.textContent = MEDIA_KINDS[k].label;
      if (listen && k !== 'video') b.insertAdjacentHTML('beforeend', ` <span class="fmodal-chip-count">${counts[k] || 0}</span>`);
    });
    const vCounts = this._videoCounts || {};
    document.querySelectorAll('#fmodal-video-chips .fmodal-chip-btn').forEach(b => {
      b.textContent = VIDEO_SOURCES[b.dataset.src].label;
      b.insertAdjacentHTML('beforeend', ` <span class="fmodal-chip-count">${vCounts[b.dataset.src] || 0}</span>`);
    });
  }

  _openFilterModal() {
    this._syncFilterModalUI();
    this._openModal('modal-filters');
  }

  _closeFilterModal() {
    this._closeModal('modal-filters');
  }

  _sungIdsForFilter(value) {
    if (value === 'favourites') {
      return this.favourites.allIds;
    }
    const ids = new Set();
    if (value === 'sung') {
      for (const s of this.sessions.all())
        for (const e of (s.bhajans || []))
          if (e.bhajan_id) ids.add(e.bhajan_id);
    } else {
      // One singer
      for (const s of this.sessions.all())
        for (const e of (s.bhajans || []))
          if ((e.singers || (e.singer ? [e.singer] : [])).includes(value))
            if (e.bhajan_id) ids.add(e.bhajan_id);
    }
    return ids;
  }

  _renderBrowsePage(scrollToList = false) {
    const PAGE = BROWSE_PAGE;
    const results = this._browseFiltered;
    const totalPages = Math.max(1, Math.ceil(results.length / PAGE));
    const page  = Math.min(this._browsePage, totalPages - 1);
    const start = page * PAGE;
    const end   = Math.min(start + PAGE, results.length);

    this._renderBrowseList(results.slice(start, end));

    if (results.length > PAGE) {
      document.getElementById('browse-list').insertAdjacentHTML('beforeend', `
        <div class="browse-pagination">
          <button class="btn browse-pg-btn" id="browse-pg-prev" ${page === 0 ? 'disabled' : ''}>&#8249; Prev</button>
          <span class="browse-pg-info">${start + 1}–${end} of ${results.length}</span>
          <button class="btn browse-pg-btn" id="browse-pg-next" ${page >= totalPages - 1 ? 'disabled' : ''}>Next &#8250;</button>
        </div>`);

      document.getElementById('browse-pg-prev')?.addEventListener('click', () => {
        this._browsePage = Math.max(0, page - 1);
        this._renderBrowsePage(true);
      });
      document.getElementById('browse-pg-next')?.addEventListener('click', () => {
        this._browsePage = Math.min(totalPages - 1, page + 1);
        this._renderBrowsePage(true);
      });
    }

    if (scrollToList) {
      document.getElementById('browse-list').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  _renderBrowseList(bhajans) {
    const el = document.getElementById('browse-list');
    const mode = this._browseMode || 'all';
    el.classList.toggle('watch-grid', mode === 'watch' && bhajans.length > 0);
    // The Watch player (and its <iframe>) stays through a re-render that still
    // lists its bhajan, and when autoplay turns the page
    const keep = mode === 'watch' && (this._watchKeep || bhajans.some(b => b.id === this._watch?.id));
    const stage = keep ? this._watch?.stage : null;
    if (!stage) this._closeWatch();
    if (!bhajans.length) {
      const empty = { all: 'No bhajans match your search', listen: 'No recordings match your search', watch: 'No videos match your search' };
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${ICONS.searchLg}</div><p>${empty[mode]}</p></div>`;
      return;
    }
    const allIds = (this._browseFiltered || bhajans).map(b => b.id);
    const itemHTML = { all: b => this._bhajanItemHTML(b), listen: b => this._listenItemHTML(b), watch: (b, i) => this._watchCardHTML(b, i) }[mode];
    const html = bhajans.map(itemHTML).join('');
    if (stage) {
      [...el.children].forEach(c => { if (c !== stage) c.remove(); });
      el.insertAdjacentHTML('afterbegin', html);
    } else {
      el.innerHTML = html;
    }
    el.querySelectorAll('[data-id]').forEach(item => {
      if (item.classList.contains('listen-play')) return;
      const idx = allIds.indexOf(item.dataset.id);
      item.addEventListener('click', () => mode === 'watch'
        ? this._openWatch(item.dataset.id)
        : this._openBhajanModal(item.dataset.id, { bhajans: allIds, index: idx }));
    });
    el.querySelectorAll('.listen-add').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      this._togglePlaylist(btn.dataset.add);
    }));
    el.querySelectorAll('.listen-play').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      const mini = this._mini;
      if (mini?.queue[mini.index] === btn.dataset.id) mini.audio.paused ? mini.audio.play().catch(() => {}) : mini.audio.pause();
      else this._playBrowseQueue(allIds.indexOf(btn.dataset.id));
    }));
    if (stage) this._placeWatch();
    this._syncListenRows();
  }

  // ─── Browse modes: All / Listen / Watch ───────────────────────────────────
  // One catalog, three lenses: Listen lists what can be played (row ▶ plays it in
  // the mini-player, queued with the rest of the results), Watch shows video
  // thumbnails. The mode lives in the hash (#browse/listen), and the Browse nav
  // links follow it so the tab returns to the mode last used.

  _setBrowseMode(mode) {
    if (!BROWSE_MODES.includes(mode) || mode === this._browseMode) return;
    this._browseMode = mode;
    // Switching lenses isn't a navigation step, so Back still leaves Browse
    history.replaceState(null, '', mode === 'all' ? '#browse' : `#browse/${mode}`);
    this._applyBrowseFilters();
  }

  _syncBrowseModeUI() {
    const mode = this._browseMode || 'all';
    document.querySelectorAll('.browse-mode-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    document.getElementById('browse-listen-bar')?.classList.toggle('hidden', mode !== 'listen');
    const search = document.getElementById('browse-search');
    if (search) search.placeholder = BROWSE_NOUNS[mode].search;
    document.querySelectorAll('a[data-view="browse"]').forEach(a => {
      a.setAttribute('href', mode === 'all' ? '#browse' : `#browse/${mode}`);
    });
  }

  _syncPlayAll() {
    const btn = document.getElementById('browse-play-all');
    if (btn) btn.disabled = !this._browseFiltered?.length;
  }

  // Selected media kinds, kept comma-separated in the modal's hidden #filter-media
  _mediaFilter() {
    const v = document.getElementById('filter-media')?.value || '';
    return v.split(',').filter(k => MEDIA_KINDS[k]);
  }

  _videoFilter() {
    const v = document.getElementById('filter-video')?.value || '';
    return VIDEO_SOURCES[v] ? v : '';
  }

  _toggleMediaFilter(kind) {
    const el = document.getElementById('filter-media');
    if (!el) return;
    const media = this._mediaFilter();
    el.value = (media.includes(kind) ? media.filter(k => k !== kind) : [...media, kind]).join(',');
    this._syncFilterModalUI();
    this._applyBrowseFilters();
  }

  // Listen mode's kind chips, each with how many of the current results have it
  _renderListenChips(results, media) {
    const el = document.getElementById('browse-listen-chips');
    if (!el) return;
    const counts = Object.fromEntries(AUDIO_KINDS.map(k => [k, results.filter(b => this._hasMedia(b, k)).length]));
    this._listenCounts = counts;
    el.innerHTML = AUDIO_KINDS.filter(k => counts[k] || media.includes(k)).map(k => `
      <button type="button" class="listen-chip${k === 'golden' ? ' listen-chip-golden' : ''}" data-kind="${k}"
              aria-pressed="${media.includes(k)}">${escHtml(MEDIA_KINDS[k].label)}<span class="listen-chip-count">${counts[k]}</span></button>`).join('');
    el.querySelectorAll('.listen-chip').forEach(btn =>
      btn.addEventListener('click', () => this._toggleMediaFilter(btn.dataset.kind)));
  }

  // A bhajan's recordings; older/hand-added entries only have audio_url
  _bhajanTracks(b) {
    return b.audio_tracks?.length ? b.audio_tracks
      : b.audio_url ? [{ type: 'main', label: '', url: b.audio_url }] : [];
  }

  _hasMedia(b, kind) {
    if (kind === 'video') return (b.videos || []).length > 0;
    const types = MEDIA_KINDS[kind]?.types || [];
    return this._bhajanTracks(b).some(t => types.includes(t.type));
  }

  // The track Listen plays for a bhajan: the first of `kinds` it has (in
  // MEDIA_KINDS order), or of every audio kind when none are picked
  _pickTrack(b, kinds = []) {
    const tracks = this._bhajanTracks(b);
    const order = AUDIO_KINDS.filter(k => !kinds.length || kinds.includes(k));
    for (const kind of order) {
      for (const type of MEDIA_KINDS[kind].types) {
        const track = tracks.find(t => t.type === type);
        if (track) return { kind, track };
      }
    }
    return null;
  }

  // Small icons on All-mode rows: recordings, Swami's Voice, karaoke, video
  _mediaIconsHTML(b) {
    const icons = [
      this._bhajanTracks(b).length && [ICONS.headphones, 'Recordings'],
      this._hasMedia(b, 'golden') && [ICONS.star, "Swami's Voice", 'bhajan-media-golden'],
      this._hasMedia(b, 'karaoke') && [ICONS.mic, 'Karaoke'],
      this._hasMedia(b, 'video') && [ICONS.video, 'Video'],
    ].filter(Boolean);
    if (!icons.length) return '';
    return `<span class="bhajan-media" role="img" aria-label="Has ${icons.map(i => i[1]).join(', ')}">
      ${icons.map(([icon, title, cls]) => `<span class="bhajan-media-icon ${cls || ''}" title="${escHtml(title)}">${icon}</span>`).join('')}
    </span>`;
  }

  _listenItemHTML(b) {
    const firstDeity = b.deity ? b.deity.split(/[,/]/)[0].trim() : '';
    const kinds = AUDIO_KINDS.filter(k => this._hasMedia(b, k));
    return `<div class="bhajan-item listen-item" data-id="${escHtml(b.id)}">
      <button type="button" class="listen-play" data-id="${b.id}" aria-label="Play ${escHtml(b.title)}">
        <span class="listen-icon-play">${ICONS.play}</span><span class="listen-icon-pause">${ICONS.pause}</span>
      </button>
      <div class="listen-body" role="button" tabindex="0">
        <div class="bhajan-item-header">
          <div class="bhajan-item-title">${escHtml(b.title)}</div>
          ${b.deity ? `<span class="deity-pill deity-${this._deitySlug(firstDeity)}" style="flex-shrink:0">${escHtml(b.deity)}</span>` : ''}
        </div>
        <div class="listen-kinds">${kinds.map(k => `<span class="listen-kind${k === 'golden' ? ' listen-kind-golden' : ''}">${escHtml(MEDIA_KINDS[k].label)}</span>`).join('')}</div>
      </div>
      <button type="button" class="listen-add" data-add="${b.id}" aria-pressed="false" aria-label="Add ${escHtml(b.title)} to playlist">
        <span class="listen-icon-add">${ICONS.plus}</span><span class="listen-icon-added">${ICONS.check}</span>
      </button>
    </div>`;
  }

  _watchCardHTML(b, i) {
    const videos = this._videosOf(b);
    const firstDeity = b.deity ? b.deity.split(/[,/]/)[0].trim() : '';
    // `order` places the Watch player among the cards without moving it in the DOM
    return `<button type="button" class="watch-card" data-id="${b.id}" style="order:${i * 2}" aria-label="Watch ${escHtml(b.title)}">
      <span class="watch-thumb">
        ${videos[0] ? `<img src="https://i.ytimg.com/vi/${videos[0].id}/mqdefault.jpg" alt="" loading="lazy">` : ''}
        <span class="watch-play">${ICONS.play}</span>
        ${videos.length > 1 ? `<span class="watch-count">${videos.length} videos</span>` : ''}
      </span>
      <span class="watch-title">${escHtml(b.title)}</span>
      ${b.deity ? `<span class="deity-pill deity-${this._deitySlug(firstDeity)}">${escHtml(firstDeity)}</span>` : ''}
    </button>`;
  }

  _bhajanItemHTML(b) {
    const tempoClass = b.tempo
      ? 'bhajan-tag-tempo-' + (b.tempo.toLowerCase().includes('fast') ? 'fast' : b.tempo.toLowerCase().includes('slow') ? 'slow' : 'medium')
      : '';
    const levelClass = b.level ? 'bhajan-tag-level-' + b.level.toLowerCase() : '';
    const sungCount  = this._bhajanCounts?.[b.id] || 0;
    const isFav = !!(this.auth?.currentUser && this.favourites?.isFavourite(b.id));
    const firstDeity = b.deity ? b.deity.split(/[,/]/)[0].trim() : '';
    const deitySlug = this._deitySlug(firstDeity);
    const deityPill = b.deity
      ? `<span class="deity-pill deity-${deitySlug}" style="flex-shrink:0">${escHtml(b.deity)}</span>`
      : '';
    return `<div class="bhajan-item" data-id="${escHtml(b.id)}" role="button" tabindex="0">
      <div class="bhajan-item-header">
        <div class="bhajan-item-title">${escHtml(b.title)}${isFav ? `<span class="bhajan-fav-mark">${ICONS.heartSm}</span>` : ''}</div>
        ${deityPill}
      </div>
      <div class="bhajan-item-pitches">
        ${b.gents_pitch ? `<span class="pitch-badge pitch-gents" title="Gents pitch: ${escHtml(b.gents_pitch_indian||'')} / ${escHtml(b.gents_pitch_western||'')}"><span class="pitch-label">G</span> ${escHtml(b.gents_pitch_indian || b.gents_pitch.split('/')[0].trim())}<span class="pitch-western"> ${escHtml(b.gents_pitch_western || b.gents_pitch.split('/')[1]?.trim() || '')}</span>${b.scale ? `<span class="pitch-scale"> ${escHtml(b.scale)}</span>` : ''}</span>` : ''}
        ${b.ladies_pitch ? `<span class="pitch-badge pitch-ladies" title="Ladies pitch: ${escHtml(b.ladies_pitch_indian||'')} / ${escHtml(b.ladies_pitch_western||'')}"><span class="pitch-label">L</span> ${escHtml(b.ladies_pitch_indian || b.ladies_pitch.split('/')[0].trim())}<span class="pitch-western"> ${escHtml(b.ladies_pitch_western || b.ladies_pitch.split('/')[1]?.trim() || '')}</span>${b.scale ? `<span class="pitch-scale"> ${escHtml(b.scale)}</span>` : ''}</span>` : ''}
      </div>
      <div class="bhajan-item-tags">
        ${b.tempo ? `<span class="bhajan-tag ${tempoClass}">${escHtml(b.tempo)}</span>` : ''}
        ${b.level ? `<span class="bhajan-tag ${levelClass}">${escHtml(b.level)}</span>` : ''}
        ${sungCount ? `<span class="bhajan-tag bhajan-tag-sung">${sungCount}× sung</span>` : ''}
        ${this._mediaIconsHTML(b)}
      </div>
      ${b.raga || b.beat ? `<div class="bhajan-item-meta">${[b.raga ? b.raga.split('/')[0].replace(/^~\s*/, '').trim() : '', b.beat || ''].filter(Boolean).map(escHtml).join('<span aria-hidden="true"> · </span>')}</div>` : ''}
    </div>`;
  }

  // ─── Sung Bhajans ─────────────────────────────────────────────────────────

  _renderSung() {
    const titleEl = document.querySelector('#view-sung .page-title');
    if (titleEl) titleEl.textContent = 'Sung Bhajans';

    this._bhajanCounts = this.sessions.bhajanSungCounts();
    const counts = this._bhajanCounts;
    const sorted = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => this.bhajans.getById(id))
      .filter(Boolean);

    document.getElementById('sung-count-badge').textContent = sorted.length;
    const el = document.getElementById('sung-list');
    if (!sorted.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${ICONS.musicLg}</div><p>No bhajans sung yet. Start a session!</p></div>`;
      return;
    }
    el.innerHTML = sorted.map(b => this._bhajanItemHTML(b)).join('');
    el.querySelectorAll('.bhajan-item').forEach(item => {
      item.addEventListener('click', () => this._openBhajanModal(item.dataset.id));
    });
  }

  _deitySlug(deity) {
    if (!deity) return 'other';
    const d = deity.toLowerCase();
    if (d.includes('ganesha') || d.includes('ganesh') || d.includes('ganapati')) return 'ganesha';
    if (d.includes('shiva') || d.includes('siva') || d.includes('mahadeva')) return 'shiva';
    if (d.includes('vishnu') || d.includes('narayana') || d.includes('venkatesha')) return 'vishnu';
    if (d.includes('devi') || d.includes('durga') || d.includes('lakshmi') || d.includes('saraswati') || d.includes('parvati') || d.includes('shakti') || d.includes('amba')) return 'devi';
    if (d.includes('rama') || d.includes('ram')) return 'rama';
    if (d.includes('krishna') || d.includes('govinda') || d.includes('hari')) return 'krishna';
    if (d.includes('hanuman') || d.includes('anjaneya')) return 'hanuman';
    if (d.includes('subrahmanya') || d.includes('subramanya') || d.includes('murugan') || d.includes('kartikeya')) return 'murugan';
    if (d.includes('ayyappa') || d.includes('sastha')) return 'ayyappa';
    return 'other';
  }
}

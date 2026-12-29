// The bhajan detail sheet: lyrics, recordings, videos, sources.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { formatDate, escHtml } from '../store.js?v=20261229.10';
import { SONG_TYPES, TRACK_KINDS, LYRICS_SCRIPTS, ICONS } from './shared.js?v=20261229.10';

export class BhajanPart {
  _bindBhajanModal() {
    // Bhajan modal
    document.getElementById('mbhajan-close')?.addEventListener('click', () => this._closeBhajanModal());
    document.getElementById('modal-bhajan')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-bhajan')) this._closeBhajanModal();
    });
    document.getElementById('mbhajan-add-to-session')?.addEventListener('click', () => {
      const id = document.getElementById('mbhajan-add-to-session').dataset.bhajanId;
      this._closeBhajanModal();
      if (!this.liveState) {
        this._toast('No active session. Start a session first.', 'warn');
        return;
      }
      if (this.liveState.phase === 'playing') {
        this._toast('Session is playing — exit play mode to add bhajans.', 'warn');
        return;
      }
      const bhajan = this.bhajans.getById(id);
      if (bhajan) this._openAddBhajanModal(bhajan);
    });
    document.getElementById('mbhajan-share')?.addEventListener('click', () => this._shareBhajan());
    document.getElementById('mbhajan-sources')?.addEventListener('click', () => this._openBhajanSources());
    document.getElementById('sources-close')?.addEventListener('click', () => this._closeModal('modal-sources'));
    document.getElementById('modal-sources')?.addEventListener('click', e => {
      if (e.target.id === 'modal-sources') this._closeModal('modal-sources');
    });
    document.getElementById('mbhajan-fav')?.addEventListener('click', () => {
      const id = document.getElementById('mbhajan-add-to-session')?.dataset.bhajanId;
      if (id) this._toggleBhajanFavourite(id);
    });
    document.getElementById('mbhajan-prev')?.addEventListener('click', () => {
      const ctx = this._bhajanModalContext;
      if (!ctx || ctx.index <= 0) return;
      const newIdx = ctx.index - 1;
      this._openBhajanModal(ctx.bhajans[newIdx], { ...ctx, index: newIdx });
    });
    document.getElementById('mbhajan-next')?.addEventListener('click', () => {
      const ctx = this._bhajanModalContext;
      if (!ctx || ctx.index >= ctx.bhajans.length - 1) return;
      const newIdx = ctx.index + 1;
      this._openBhajanModal(ctx.bhajans[newIdx], { ...ctx, index: newIdx });
    });
  }

  // ─── Bhajan Modal ─────────────────────────────────────────────────────────

  // A session entry's bhajan title as the catalog has it now: entries keep a
  // copy of the title from when they were added, which goes stale on a retitle
  _entryTitle(e) {
    return this.bhajans.getById(e.bhajan_id)?.title || e.bhajan_title;
  }

  _openBhajanModal(id, context = null, { playVideo = null } = {}) {
    const b = this.bhajans.getById(id);
    if (!b) return;

    this._bhajanModalContext = context;
    this._bhajanModalId = id;
    // Show the permalink in the address bar, as a history entry of its own so
    // Back closes the modal. pushState / replaceState fire no hashchange, so
    // the view behind the modal isn't re-rendered; prev / next replace the entry.
    const hash = `#bhajan/${encodeURIComponent(id)}`;
    if (this._bhajanHashBase == null) {
      this._bhajanHashBase = this._viewHash() || '#dashboard';
      // Opened from a link: put the view it sits over behind it
      if (location.hash.startsWith('#bhajan/')) window.history.replaceState(null, '', this._bhajanHashBase);
      window.history.pushState({ bhajanBase: this._bhajanHashBase }, '', hash);
    } else {
      window.history.replaceState({ bhajanBase: this._bhajanHashBase }, '', hash);
    }
    // A playing <audio> keeps playing after innerHTML replaces it, so stop it
    // before rendering the next bhajan (prev/next) or it plays under the new one.
    this._stopBhajanAudio();

    const prevBtn = document.getElementById('mbhajan-prev');
    const nextBtn = document.getElementById('mbhajan-next');
    if (context && context.bhajans.length > 1) {
      prevBtn.classList.remove('invis');
      nextBtn.classList.remove('invis');
      prevBtn.disabled = context.index <= 0;
      nextBtn.disabled = context.index >= context.bhajans.length - 1;
    } else {
      prevBtn.classList.add('invis');
      nextBtn.classList.add('invis');
    }

    document.getElementById('mbhajan-title').textContent = b.title;
    document.getElementById('mbhajan-add-to-session').dataset.bhajanId = id;

    const alreadyInSession = !!(this.liveState && (this.liveState.bhajans || []).some(e => e.bhajan_id === id));
    const canAdd = !!(this.liveState && this.liveState.phase === 'setup') && !alreadyInSession;
    document.getElementById('mbhajan-add-to-session').style.display = canAdd ? '' : 'none';

    document.getElementById('mbhajan-sources').style.display = this._bhajanSources(b).length ? '' : 'none';

    // Pitch is what a singer needs first, so it leads; the rest is supporting detail.
    const pitchTile = (who, indian, western, combined) => {
      const main = indian || western || combined;
      if (!main) return '';
      const sub = [indian ? western : '', b.scale].filter(Boolean).join(' · ');
      return `
        <div class="bd-pitch pitch-${who.toLowerCase()}">
          <span class="bd-pitch-label">${who}</span>
          <span class="bd-pitch-main">${escHtml(main)}</span>
          ${sub ? `<span class="bd-pitch-sub">${escHtml(sub)}</span>` : ''}
        </div>`;
    };
    const pitchHTML = pitchTile('Gents', b.gents_pitch_indian, b.gents_pitch_western, b.gents_pitch)
                    + pitchTile('Ladies', b.ladies_pitch_indian, b.ladies_pitch_western, b.ladies_pitch);

    const typeLabel = b.type && b.type !== 'bhajan' ? SONG_TYPES[b.type] : '';
    const deityPills = (b.deity || '').split(',').map(d => d.trim()).filter(Boolean)
      .map(d => `<span class="deity-pill deity-${this._deitySlug(d)}">${escHtml(d)}</span>`).join('');
    // Beat and tempo matter to the accompanists as much as pitch does to the singer
    const tempoClass = b.tempo
      ? 'bhajan-tag-tempo-' + (b.tempo.toLowerCase().includes('fast') ? 'fast' : b.tempo.toLowerCase().includes('slow') ? 'slow' : 'medium')
      : '';
    const rhythmHTML = [
      b.beat ? `<span class="bhajan-tag">${escHtml(b.beat)}</span>` : '',
      b.tempo ? `<span class="bhajan-tag ${tempoClass}">${escHtml(b.tempo)}</span>` : '',
    ].join('');
    const facts = [
      ['Raga', b.raga], ['Level', b.level],
      ['Language', b.language],
      // Scale rides along with the pitch when there is one
      ['Scale', pitchHTML ? '' : b.scale],
      ['Tags', (b.tags || []).join(', ')],
    ].filter(([, v]) => v);

    const history = this.sessions.bhajanHistory(b.id);
    // Order: tags + pitch → lyrics/meaning → watch → listen → details → history
    const audio = this._audioTracksHTML(b);
    const video = this._videoHTML(b);

    document.getElementById('mbhajan-body').innerHTML = `
      ${deityPills || typeLabel || rhythmHTML ? `
        <div class="bd-tags">
          ${deityPills}
          ${typeLabel ? `<span class="bd-type-pill">${escHtml(typeLabel)}</span>` : ''}
          ${rhythmHTML}
        </div>` : ''}
      ${pitchHTML ? `<div class="bd-pitch-grid">${pitchHTML}</div>` : ''}
      ${b.lyrics || b.meaning ? `
        <section class="bd-text-card">
          ${b.lyrics ? this._lyricsHTML(b) : ''}
          ${b.meaning ? `
            <details class="bd-meaning">
              <summary>Meaning</summary>
              <div class="bhajan-meaning">${escHtml(b.meaning)}</div>
            </details>` : ''}
        </section>` : ''}
      ${video}
      ${audio}
      ${facts.length ? `
        <dl class="bd-facts">
          ${facts.map(([k, v]) => `
            <div class="bd-fact">
              <dt>${escHtml(k)}</dt>
              <dd>${escHtml(v)}</dd>
            </div>`).join('')}
        </dl>` : ''}
      ${!this.series ? '' : `<div class="bhajan-section-title">Session History${history.length ? ` (${history.length})` : ''}</div>
      ${history.length ? `
        <div class="bhajan-history">
          ${history.map(h => {
            const pitch = [h.pitch_indian, h.pitch_western].filter(Boolean).join(' · ');
            return `<div class="bhajan-history-item">
              <span class="bh-date">${escHtml(formatDate(h.date))}${h.sessionLabel ? ` — ${escHtml(h.sessionLabel)}` : ''}</span>
              <div class="bh-details">
                ${h.singer ? `<span class="bh-singer">${ICONS.person} ${escHtml(h.singer)}</span>` : ''}
                ${pitch    ? `<span class="bh-pitch">${escHtml(pitch)}</span>` : ''}
              </div>
            </div>`;
          }).join('')}
        </div>` :
        `<p class="text-muted text-small">Not recorded in any session yet</p>`}`}
    `;

    this._bindLyricsScript(document.getElementById('mbhajan-body'));
    this._bindAudioPlayers(document.getElementById('mbhajan-body'), b);
    this._bindVideoPlayer(document.getElementById('mbhajan-body'));
    this._updateFavButton(id);
    this._openModal('modal-bhajan');
    // From Watch: carry on with its video straight away (still inside the tap,
    // so autoplay is allowed). `playVideo` is { index, at }.
    const videoEl = playVideo && document.querySelector('#mbhajan-body .bd-video');
    if (videoEl) {
      videoEl._play(playVideo.index ?? 0, playVideo.at);
      videoEl.scrollIntoView({ block: 'nearest' });
    }
  }

  // fromHistory: Back already left the modal's history entry
  _closeBhajanModal({ fromHistory = false } = {}) {
    this._closeModal('modal-sources');
    this._bhajanModalContext = null;
    this._bhajanModalId = null;
    if (this._bhajanHashBase != null) {
      // Leave the modal's entry the way Back does, onto the view behind it
      if (!fromHistory && location.hash.startsWith('#bhajan/')) {
        this._bhajanSkipRoute = this._bhajanHashBase;
        history.back();
      }
      this._bhajanHashBase = null;
    }
    this._closeModal('modal-bhajan');
    this._stopBhajanAudio();
  }

  // Share the open bhajan's permalink: the share sheet where there is one,
  // otherwise copy it.
  async _shareBhajan() {
    const b = this.bhajans.getById(this._bhajanModalId);
    if (!b) return;
    const url = `${location.origin}${location.pathname}#bhajan/${encodeURIComponent(b.id)}`;
    if (navigator.share) {
      try { await navigator.share({ title: b.title, url }); } catch {}
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      this._toast('Link copied', 'success');
    } catch {
      this._toast('Could not copy the link', 'error');
    }
  }

  // Every page the bhajan's details, recordings and videos come from, grouped
  // by site: the catalog page, each Media Centre post, each YouTube video.
  _bhajanSources(b) {
    const SITES = {
      'sairhythms.sathyasai.org': 'Sai Rhythms',
      'www.sssmediacentre.org': 'Sri Sathya Sai Media Centre',
      'youtu.be': 'YouTube', 'www.youtube.com': 'YouTube',
    };
    const site = url => { try { const h = new URL(url).hostname; return SITES[h] || h; } catch { return ''; } };
    const seen = new Set();
    const out = [];
    const add = (url, name) => {
      if (!/^https?:\/\//.test(url || '') || seen.has(url)) return;
      seen.add(url);
      out.push({ site: site(url), name, url });
    };
    add(b.source_url, 'Song page');
    this._bhajanTracks(b).forEach(t => add(t.source, [TRACK_KINDS[t.type] || 'Recording', t.label].filter(Boolean).join(' · ')));
    (b.videos || []).filter(v => /^[\w-]{11}$/.test(v.id)).forEach(v =>
      add(`https://www.youtube.com/watch?v=${v.id}${v.start != null ? `&t=${Math.floor(v.start)}s` : ''}`, this._videoLabel(v)));
    return out;
  }

  _openBhajanSources() {
    const b = this.bhajans.getById(this._bhajanModalId);
    const sources = b ? this._bhajanSources(b) : [];
    if (!sources.length) return;
    if (sources.length === 1) { window.open(sources[0].url, '_blank', 'noopener'); return; }
    const groups = {};
    sources.forEach(s => (groups[s.site] ||= []).push(s));
    document.getElementById('sources-count').textContent = sources.length;
    document.getElementById('sources-list').innerHTML = Object.entries(groups).map(([site, list]) => `
      <section class="sources-group">
        <h4 class="sources-site">${escHtml(site)}</h4>
        ${list.map(s => `
          <a class="sources-link" href="${escHtml(s.url)}" target="_blank" rel="noopener">
            <span>${escHtml(s.name)}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          </a>`).join('')}
      </section>`).join('');
    this._openModal('modal-sources');
  }

  _stopBhajanAudio() {
    this._bdLinkAbort?.abort();
    document.querySelectorAll('#modal-bhajan audio').forEach(a => {
      a.pause();
      a.removeAttribute('src');
      a.load();
    });
    document.querySelectorAll('#modal-bhajan .bd-video').forEach(el => el._reset?.());
  }

  // Videos of the bhajan on the Sri Sathya Sai Bhajans YouTube channel
  // (scripts/fetch-youtube.py). Shows the thumbnail only; the YouTube embed is
  // loaded on tap, so opening a bhajan never pulls in YouTube. A video with
  // start / end is a compilation, played from this bhajan's chapter only.
  _videosOf(b) {
    return (b?.videos || []).filter(v => /^[\w-]{11}$/.test(v.id));
  }

  // The youtube-nocookie embed, from `at` (else the chapter's start) to the
  // chapter's end. `api` lets the page follow it over postMessage (Watch's autoplay).
  _videoEmbedSrc(v, { at = v.start, api = false } = {}) {
    const range = at != null ? `&start=${Math.floor(at)}${v.end ? `&end=${Math.ceil(v.end)}` : ''}` : '';
    const js = api ? `&enablejsapi=1&origin=${encodeURIComponent(location.origin)}` : '';
    return `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&rel=0&playsinline=1${range}${js}`;
  }

  _videoHTML(b) {
    const videos = this._videosOf(b);
    if (!videos.length) return '';
    return `
      <section class="bd-video" data-videos="${escHtml(JSON.stringify(videos))}">
        <div class="bd-player-head">
          <span class="bd-player-title">${ICONS.video}Watch</span>
          ${videos.length > 1 ? `
            <div class="bd-track-slot"><div class="bd-track-picker">
              <select class="bd-track-select bd-video-select" aria-label="Video">
                ${videos.map((v, i) => `<option value="${i}">${escHtml(this._videoLabel(v))}</option>`).join('')}
              </select>
            </div></div>` : `<span class="bd-track-name">${escHtml(this._videoLabel(videos[0]))}</span>`}
        </div>
        <div class="bd-video-frame"></div>
      </section>`;
  }

  _videoLabel(v) {
    return v.start != null ? `${v.title} · ${this._clock(v.start)}` : v.title;
  }

  // "2685 - Sai Bhajanamrutam Vol - 15 | Sri Sathya Sai Bhajans" → "Sai Bhajanamrutam Vol - 15 · 0:00"
  _videoShortLabel(v) {
    const name = v.title.replace(/^\d+\s*-\s*/, '').split(' | ')[0];
    return v.start != null ? `${name} · ${this._clock(v.start)}` : name;
  }

  _clock(t) {
    const s = Math.floor(t);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }

  _bindVideoPlayer(root) {
    const el = root.querySelector('.bd-video');
    if (!el) return;
    const videos = JSON.parse(el.dataset.videos);
    const frame = el.querySelector('.bd-video-frame');
    const select = el.querySelector('.bd-video-select');
    let idx = 0;
    const poster = () => {
      const v = videos[idx];
      frame.innerHTML = `
        <button type="button" class="bd-video-poster" aria-label="Play video: ${escHtml(v.title)}">
          <img src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="" loading="lazy">
          <span class="bd-video-play"><svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><polygon points="8 5 19 12 8 19 8 5" fill="currentColor"/></svg></span>
          ${v.start != null ? `<span class="bd-video-at">${this._clock(v.start)}${v.end ? `–${this._clock(v.end)}` : ''}</span>` : ''}
        </button>`;
      frame.querySelector('button').addEventListener('click', () => play());
    };
    const play = at => {
      // One thing at a time: recordings (here and in the mini-player) and Watch's player stop
      document.querySelectorAll('audio').forEach(a => a.pause());
      this._closeWatch();
      const v = videos[idx];
      frame.innerHTML = `<iframe src="${this._videoEmbedSrc(v, { at: at ?? v.start })}"
        title="${escHtml(v.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    };
    el._reset = poster;
    // Watch's "Lyrics" hands its video over: this one, from where it had got to
    el._play = (i, at) => { idx = i; if (select) select.value = i; play(at); };
    select?.addEventListener('change', () => { idx = +select.value; poster(); });
    // And the video goes back to its thumbnail when a recording starts
    root.querySelectorAll('.bd-player audio').forEach(a => a.addEventListener('play', () => {
      if (frame.querySelector('iframe')) poster();
    }));
    poster();
  }

  // Lyrics in Roman letters, plus the native script (lyrics_native, from
  // scripts/transliterate-lyrics.py) behind a Roman / native switch. The last
  // pick is remembered across bhajans.
  _lyricsHTML(b) {
    const native = b.lyrics_native && LYRICS_SCRIPTS[b.lyrics_script];
    if (!native) return `
      <div class="bd-card-label">Lyrics</div>
      <div class="bhajan-lyrics">${escHtml(b.lyrics)}</div>`;
    const pick = this._lyricsScriptPick();
    return `
      <div class="bd-lyrics-head">
        <div class="bd-card-label">Lyrics</div>
        ${this._lyricsScriptSwitchHTML(b, native, pick)}
      </div>
      <div class="bhajan-lyrics lyrics-pane" data-script="roman"${pick === 'roman' ? '' : ' hidden'}>${escHtml(b.lyrics)}</div>
      <div class="bhajan-lyrics bhajan-lyrics-native lyrics-pane" data-script="native" lang="${native.lang}"${pick === 'native' ? '' : ' hidden'}>${escHtml(b.lyrics_native)}</div>`;
  }

  // Lyrics on the now-playing card in a live session, with the same switch.
  _playingLyricsHTML(b) {
    const native = b?.lyrics_native && LYRICS_SCRIPTS[b.lyrics_script];
    if (!b?.lyrics) return '';
    if (!native) return `<div class="playing-lyrics"><div class="playing-entry-lyrics">${escHtml(b.lyrics)}</div></div>`;
    const pick = this._lyricsScriptPick();
    return `
      <div class="playing-lyrics">
        <div class="playing-lyrics-head">${this._lyricsScriptSwitchHTML(b, native, pick)}</div>
        <div class="playing-entry-lyrics lyrics-pane" data-script="roman"${pick === 'roman' ? '' : ' hidden'}>${escHtml(b.lyrics)}</div>
        <div class="playing-entry-lyrics bhajan-lyrics-native lyrics-pane" data-script="native" lang="${native.lang}"${pick === 'native' ? '' : ' hidden'}>${escHtml(b.lyrics_native)}</div>
      </div>`;
  }

  _lyricsScriptPick() {
    try { return localStorage.getItem('mm-lyrics-script') === 'native' ? 'native' : 'roman'; } catch { return 'roman'; }
  }

  _lyricsScriptSwitchHTML(b, native, pick) {
    return `
        <div class="bd-script" role="group" aria-label="Lyrics script">
          <button type="button" class="bd-script-btn" data-script="roman" aria-pressed="${pick === 'roman'}">Roman</button>
          <button type="button" class="bd-script-btn" data-script="native" lang="${native.lang}"
                  aria-pressed="${pick === 'native'}" title="${escHtml(b.lyrics_script)}">${native.label}</button>
        </div>`;
  }

  _bindLyricsScript(root) {
    root?.querySelectorAll('.bd-script-btn').forEach(btn => btn.addEventListener('click', () => {
      const pick = btn.dataset.script;
      root.querySelectorAll('.bd-script-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.script === pick)));
      root.querySelectorAll('.lyrics-pane').forEach(el => { el.hidden = el.dataset.script !== pick; });
      try { localStorage.setItem('mm-lyrics-script', pick); } catch {}
    }));
  }

  // Every recording on the bhajan in one player: Sai Rhythms' audio rows, plus the
  // Media Centre's Prasanthi Mandir recordings and Bhajan Tutor lessons
  // (scripts/fetch-mediacentre.py). Regular recordings sit behind a track picker
  // (main selected first); Swami's own voice and the Mandir recordings get a
  // quick-pick switch beside them rather than dropdown entries, ordered Swami's
  // Voice, Prasanthi, Sai Rhythms; the player starts on the first one present.
  // Older/hand-added entries only have audio_url.
  _audioTracksHTML(b) {
    const tracks = this._bhajanTracks(b);
    if (!tracks.length) return '';
    const KIND = {
      main: 'Main recording', golden: 'Recording', instrumental: 'Instrumental',
      tutorial: 'Tutorial', karaoke: 'Karaoke', mandir: 'Prasanthi Mandir', album: 'Album',
    };
    const ORDER = ['main', 'album', 'karaoke', 'tutorial', 'instrumental'];
    const rank = t => { const i = ORDER.indexOf(t.type); return i < 0 ? ORDER.length : i; };
    // Uncaptioned tracks of the same kind are numbered, e.g. two recordings → "Main recording 2"
    const named = list => {
      const perKind = {}, seen = {};
      list.forEach(t => { perKind[t.type] = (perKind[t.type] || 0) + 1; });
      return list.map(t => {
        seen[t.type] = (seen[t.type] || 0) + 1;
        const kind = KIND[t.type] || 'Audio';
        return { url: t.url, kind, label: t.label || '',
                 name: t.label || (perKind[t.type] > 1 ? `${kind} ${seen[t.type]}` : kind) };
      });
    };
    const regular = named(tracks.filter(t => t.type !== 'golden' && t.type !== 'mandir')
      .map((t, i) => ({ t, i })).sort((x, y) => rank(x.t) - rank(y.t) || x.i - y.i).map(x => x.t));
    const mandir = named(tracks.filter(t => t.type === 'mandir'));
    const golden = named(tracks.filter(t => t.type === 'golden'));
    // Sources in switch order: Swami's Voice, then Prasanthi Mandir, then the rest;
    // the player starts on the first one the bhajan has
    const sets = { golden, mandir, regular };
    const present = Object.keys(sets).filter(k => sets[k].length);
    const start = present[0];

    const icon = (d, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const SOURCES = {
      regular: `${ICONS.music}Sai Rhythms`,
      mandir: `${ICONS.temple}Prasanthi`,
      golden: `${ICONS.star}Swami's Voice`,
    };
    const header = present.length > 1
      ? `<div class="bd-source" role="group" aria-label="Recording source">
          ${present.map(k => `<button type="button" class="bd-source-btn${k === 'golden' ? ' bd-source-golden' : ''}" data-set="${k}"
                  aria-pressed="${start === k}">${SOURCES[k]}</button>`).join('')}
        </div>`
      : `<span class="bd-player-title">${start === 'golden' ? `${ICONS.star}Swami's Voice`
          : start === 'mandir' ? `${ICONS.temple}Prasanthi Mandir` : `${ICONS.music}Listen`}</span>`;
    return `
      <section class="bd-player${start === 'golden' ? ' bd-player-golden' : ''}${present.length > 1 ? ' has-source' : ''}"
               data-sets="${escHtml(JSON.stringify(sets))}" data-set="${start}">
        <div class="bd-player-head">
          ${header}
          <div class="bd-track-slot"></div>
        </div>
        <div class="bd-seek-row">
          <input type="range" class="bd-seek" min="0" max="100" step="1" value="0" aria-label="Seek">
          <div class="bd-times"><span class="bd-time-cur">0:00</span><span class="bd-time-dur">–:––</span></div>
        </div>
        <div class="bd-controls">
          <span class="bd-controls-side"></span>
          <div class="bd-controls-main">
            <button type="button" class="bd-skip" data-skip="-10" aria-label="Back 10 seconds">
              ${icon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/>', 26)}<span>10</span>
            </button>
            <button type="button" class="bd-play" aria-label="Play">
              <span class="bd-icon-play">${icon('<polygon points="7 4 20 12 7 20 7 4" fill="currentColor"/>', 24)}</span>
              <span class="bd-icon-pause">${icon('<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/>', 24)}</span>
            </button>
            <button type="button" class="bd-skip" data-skip="10" aria-label="Forward 10 seconds">
              ${icon('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><polyline points="21 3 21 8 16 8"/>', 26)}<span>10</span>
            </button>
          </div>
          <span class="bd-controls-side bd-controls-end">
            <button type="button" class="bd-speed" aria-label="Playback speed 1×">1×</button>
          </span>
        </div>
        <div class="bd-player-error" hidden>Couldn't load this recording.</div>
        <audio preload="none" src="${escHtml(sets[start][0].url)}"></audio>
      </section>`;
  }

  _bindAudioPlayers(root, bhajan) {
    const players = [...root.querySelectorAll('.bd-player')];
    const fmt = s => {
      if (!isFinite(s)) return '–:––';
      s = Math.max(0, Math.floor(s));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    // Slower first — learners mostly want to slow down; then back up past normal
    const SPEEDS = [1, 0.9, 0.75, 1.25];
    // While the mini-player has one of this bhajan's recordings loaded, the
    // player here drives the mini-player's <audio> (same position, play state
    // and seek) instead of starting its own; its listeners go on close.
    const mini = this._mini;
    const miniUrl = mini?.queue.length && mini.bhajan?.id === bhajan.id ? mini.pick.track.url : null;
    this._bdLinkAbort?.abort();
    const linkAbort = this._bdLinkAbort = new AbortController();

    players.forEach(el => {
      const sets = JSON.parse(el.dataset.sets);
      const trackIdx = { regular: 0, mandir: 0, golden: 0 }; // remembered per source
      let set = el.dataset.set;
      const current = () => sets[set][trackIdx[set]];
      const local = el.querySelector('audio');
      let audio = local;
      const linked = () => audio !== local;
      // Handlers follow whichever <audio> the player is on
      const on = (type, fn) => {
        local.addEventListener(type, e => { if (!linked()) fn(e); });
        mini?.audio.addEventListener(type, e => { if (linked()) fn(e); }, { signal: linkAbort.signal });
      };
      const seek = el.querySelector('.bd-seek');
      const cur = el.querySelector('.bd-time-cur');
      const dur = el.querySelector('.bd-time-dur');
      const playBtn = el.querySelector('.bd-play');
      const speedBtn = el.querySelector('.bd-speed');
      const slot = el.querySelector('.bd-track-slot');
      const errEl = el.querySelector('.bd-player-error');
      let dragging = false;
      let pendingFrac = null; // seek requested before the duration was known
      let speedIdx = 0;

      const paint = t => {
        const max = +seek.max || 1;
        seek.style.setProperty('--pct', `${Math.min(100, (t / max) * 100)}%`);
        cur.textContent = fmt(t);
        seek.setAttribute('aria-valuetext', isFinite(audio.duration) ? `${fmt(t)} of ${fmt(audio.duration)}` : fmt(t));
      };
      const reset = () => {
        seek.max = 100; seek.value = 0; paint(0);
        dur.textContent = '–:––';
        errEl.hidden = true;
        el.classList.remove('is-loading');
      };
      const play = () => {
        // One recording at a time across the whole modal
        players.forEach(p => { if (p !== el) p.querySelector('audio').pause(); });
        audio.play().catch(() => {});
      };

      playBtn.addEventListener('click', () => audio.paused ? play() : audio.pause());
      el.querySelectorAll('.bd-skip').forEach(btn => btn.addEventListener('click', () => {
        if (!isFinite(audio.duration)) return;
        audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + +btn.dataset.skip));
      }));
      const showSpeed = () => {
        speedBtn.textContent = `${SPEEDS[speedIdx]}×`;
        speedBtn.setAttribute('aria-label', `Playback speed ${SPEEDS[speedIdx]}×`);
        speedBtn.classList.toggle('is-active', SPEEDS[speedIdx] !== 1);
      };
      speedBtn.addEventListener('click', () => {
        speedIdx = (speedIdx + 1) % SPEEDS.length;
        audio.playbackRate = SPEEDS[speedIdx];
        showSpeed();
      });

      seek.addEventListener('input', () => { dragging = true; paint(+seek.value); });
      seek.addEventListener('change', () => {
        dragging = false;
        if (isFinite(audio.duration)) {
          audio.currentTime = +seek.value;
        } else if (!linked()) {
          pendingFrac = +seek.value / (+seek.max || 100);
          audio.preload = 'metadata';
          audio.load();
        }
      });

      // Picker for the current source: a dropdown when it has several tracks,
      // the caption when it has one labelled track, nothing otherwise.
      const renderPicker = () => {
        const items = sets[set];
        if (items.length < 2) {
          slot.innerHTML = items[0].label ? `<span class="bd-track-name">${escHtml(items[0].label)}</span>` : '';
          return;
        }
        const kinds = [...new Set(items.map(t => t.kind))];
        const option = (t, i) => `<option value="${i}"${i === trackIdx[set] ? ' selected' : ''}>${escHtml(t.name)}</option>`;
        slot.innerHTML = `
          <label class="bd-track-picker">
            <span class="sr-only">Choose recording</span>
            <select class="bd-track-select">
              ${kinds.length < 2 ? items.map(option).join('') : kinds.map(k => `
                <optgroup label="${escHtml(k)}">
                  ${items.map((t, i) => t.kind === k ? option(t, i) : '').join('')}
                </optgroup>`).join('')}
            </select>
          </label>`;
        slot.querySelector('select').addEventListener('change', e => {
          trackIdx[set] = +e.target.value;
          load();
        });
      };
      // Back to this player's own <audio> (the mini-player stays where it is)
      const unlink = () => {
        audio = local;
        el.classList.remove('is-playing', 'is-loading');
        playBtn.setAttribute('aria-label', 'Play');
        speedIdx = 0;
        showSpeed();
      };
      const load = () => {
        const wasPlaying = !audio.paused;
        audio.pause();
        if (linked()) unlink();
        audio.src = current().url;
        reset();
        if (wasPlaying) play();
      };
      renderPicker();

      el.querySelectorAll('.bd-source-btn').forEach(btn => btn.addEventListener('click', () => {
        if (btn.dataset.set === set) return;
        set = el.dataset.set = btn.dataset.set;
        el.classList.toggle('bd-player-golden', set === 'golden');
        el.querySelectorAll('.bd-source-btn').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        renderPicker();
        load();
      }));

      on('loadedmetadata', () => {
        seek.max = Math.floor(audio.duration) || 100;
        dur.textContent = fmt(audio.duration);
        audio.playbackRate = SPEEDS[speedIdx];
        if (pendingFrac != null) { audio.currentTime = pendingFrac * audio.duration; pendingFrac = null; }
        paint(audio.currentTime);
      });
      on('timeupdate', () => {
        if (dragging) return;
        seek.value = audio.currentTime;
        paint(audio.currentTime);
      });
      on('play', () => {
        el.classList.add('is-playing');
        playBtn.setAttribute('aria-label', 'Pause');
        if (!linked() && 'mediaSession' in navigator && window.MediaMetadata) {
          navigator.mediaSession.metadata = new MediaMetadata({ title: bhajan.title, artist: set === 'golden' ? `Swami's Voice — ${current().name}`
            : set === 'mandir' ? `Prasanthi Mandir — ${current().name}` : current().name });
        }
      });
      on('pause', () => {
        el.classList.remove('is-playing', 'is-loading');
        playBtn.setAttribute('aria-label', 'Play');
      });
      on('ended', () => { seek.value = 0; paint(0); });
      on('waiting', () => el.classList.add('is-loading'));
      on('playing', () => el.classList.remove('is-loading'));
      on('canplay', () => el.classList.remove('is-loading'));
      local.addEventListener('error', () => {
        if (!audio.getAttribute('src')) return; // _stopBhajanAudio() clears src on close
        el.classList.remove('is-playing', 'is-loading');
        errEl.hidden = false;
      });

      // Pick up the mini-player's track, if it's one of these
      const found = miniUrl && Object.entries(sets).flatMap(([k, list]) => list.map((t, i) => ({ k, i, url: t.url })))
        .find(t => t.url === miniUrl);
      if (!found) return;
      if (found.k !== set) {
        set = el.dataset.set = found.k;
        el.classList.toggle('bd-player-golden', set === 'golden');
        el.querySelectorAll('.bd-source-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.set === set)));
      }
      trackIdx[set] = found.i;
      renderPicker();
      audio = mini.audio;
      if (isFinite(audio.duration)) {
        seek.max = Math.floor(audio.duration) || 100;
        dur.textContent = fmt(audio.duration);
      }
      seek.value = audio.currentTime;
      paint(audio.currentTime);
      speedIdx = Math.max(0, SPEEDS.indexOf(audio.playbackRate));
      showSpeed();
      el.classList.toggle('is-playing', !audio.paused);
      el.classList.toggle('is-loading', !audio.paused && mini.el.classList.contains('is-loading'));
      playBtn.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
      // The mini-player moving on (next track, closed) leaves this player behind
      const leave = () => {
        if (!linked() || mini.audio.getAttribute('src') === current().url) return;
        unlink();
        local.src = current().url;
        reset();
      };
      mini.audio.addEventListener('loadstart', leave, { signal: linkAbort.signal });
      mini.audio.addEventListener('emptied', leave, { signal: linkAbort.signal });
    });
  }
}

// Playing media outside the bhajan sheet: the inline Watch player, the mini-player and the playlist.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { escHtml } from '../store.js?v=20261229.13';
import { MEDIA_KINDS, AUDIO_KINDS, BROWSE_PAGE, ICONS } from './shared.js?v=20261229.13';

export class PlayerPart {
  // ─── Watch: inline player ─────────────────────────────────────────────────
  // A tapped Watch card turns into a player in its place: a full-width row of
  // the grid, with the bhajan's other videos as chips, Lyrics (the detail sheet,
  // carrying on from the same moment) and an Autoplay switch that plays through
  // the results after a short "Up next" countdown. One <iframe> serves the whole
  // run: CSS `order` moves it from card to card (moving it in the DOM would
  // reload it), and the next video is loaded into it over the embed's
  // postMessage API, so autoplay needs no new tap (iOS only lets a tapped player
  // start). The page follows the player the same way — no YouTube script.

  _openWatch(id, vIdx = 0) {
    const b = this.bhajans.getById(id);
    const videos = this._videosOf(b);
    if (!videos.length) return;
    let w = this._watch;
    if (!w) {
      const stage = document.createElement('div');
      stage.className = 'watch-stage';
      stage.setAttribute('role', 'region');
      stage.innerHTML = `
        <div class="watch-stage-frame">
          <iframe allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen
            referrerpolicy="strict-origin-when-cross-origin"></iframe>
          <div class="watch-next" role="status" hidden></div>
        </div>
        <div class="watch-stage-info"></div>`;
      document.getElementById('browse-list').appendChild(stage);
      w = this._watch = { stage, frame: stage.querySelector('iframe'), ready: false };
      w.frame.addEventListener('load', () => {
        w.ready = false;
        this._watchSend({ event: 'listening' });
        ['onStateChange', 'onError'].forEach(ev => this._watchCmd('addEventListener', [ev]));
      });
      stage.addEventListener('click', e => this._onWatchClick(e));
      stage.addEventListener('keydown', e => { if (e.key === 'Escape') this._closeWatch(true); });
    }
    const moved = w.id !== id;
    const v = videos[vIdx];
    this._watchCancelNext();
    Object.assign(w, { id, vIdx, started: false, time: v.start ?? 0 });
    // One thing at a time: recordings stop while a video plays
    document.querySelectorAll('audio').forEach(a => a.pause());
    if (w.ready) {
      this._watchCmd('loadVideoById', [{ videoId: v.id, startSeconds: Math.floor(v.start ?? 0),
        ...(v.end ? { endSeconds: Math.ceil(v.end) } : {}) }]);
    } else {
      w.frame.src = this._videoEmbedSrc(v, { api: true });
    }
    w.frame.title = v.title;
    w.stage.setAttribute('aria-label', `Playing: ${b.title}`);
    this._renderWatchInfo(b, videos);
    this._placeWatch();
    if (moved) {
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      w.stage.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    }
  }

  // In the playing bhajan's card's place
  _placeWatch() {
    const w = this._watch;
    document.querySelectorAll('#browse-list .watch-card').forEach(c => {
      const open = c.dataset.id === w.id;
      c.classList.toggle('is-open', open);
      if (open) w.stage.style.order = parseInt(c.style.order, 10) + 1;
    });
  }

  _renderWatchInfo(b, videos) {
    const w = this._watch;
    const firstDeity = b.deity ? b.deity.split(/[,/]/)[0].trim() : '';
    w.stage.querySelector('.watch-stage-info').innerHTML = `
      <div class="watch-stage-head">
        <div class="watch-stage-titles">
          <span class="watch-stage-title">${escHtml(b.title)}</span>
          ${firstDeity ? `<span class="deity-pill deity-${this._deitySlug(firstDeity)}">${escHtml(firstDeity)}</span>` : ''}
        </div>
        <button type="button" class="watch-stage-close" data-act="close" aria-label="Close video">${ICONS.x}</button>
      </div>
      ${videos.length > 1 ? `
        <div class="watch-chips" role="group" aria-label="Videos">
          ${videos.map((v, i) => `<button type="button" class="watch-chip" data-video="${i}" aria-pressed="${i === w.vIdx}"
            title="${escHtml(this._videoLabel(v))}">${escHtml(this._videoShortLabel(v))}</button>`).join('')}
        </div>` : `<div class="watch-stage-video" title="${escHtml(this._videoLabel(videos[0]))}">${escHtml(this._videoShortLabel(videos[0]))}</div>`}
      <div class="watch-stage-actions">
        <button type="button" class="btn btn-sm watch-lyrics" data-act="lyrics">Lyrics &amp; details</button>
        <button type="button" class="watch-autoplay" data-act="autoplay" role="switch" aria-checked="${this._watchAutoplay()}">
          <span class="watch-switch" aria-hidden="true"></span>Autoplay
        </button>
      </div>`;
  }

  _onWatchClick(e) {
    const btn = e.target.closest('button');
    const w = this._watch;
    if (!btn || !w) return;
    if (btn.dataset.video != null) {
      if (+btn.dataset.video !== w.vIdx) this._openWatch(w.id, +btn.dataset.video);
      return;
    }
    switch (btn.dataset.act) {
      case 'close':       this._closeWatch(true); break;
      case 'lyrics':      this._watchToSheet(); break;
      case 'next-play':   this._watchNext(); break;
      case 'next-cancel': this._watchCancelNext(); break;
      case 'autoplay': {
        const on = !this._watchAutoplay();
        localStorage.setItem('mm-watch-autoplay', on ? '1' : '0');
        btn.setAttribute('aria-checked', String(on));
        // An "Up next" on screen starts (or stops) counting down
        if (!w.stage.querySelector('.watch-next').hidden) this._watchShowNext();
        break;
      }
    }
  }

  _watchAutoplay() {
    return localStorage.getItem('mm-watch-autoplay') !== '0';
  }

  _watchSend(msg) {
    this._watch?.frame.contentWindow?.postMessage(JSON.stringify({ ...msg, id: 1, channel: 'widget' }),
      'https://www.youtube-nocookie.com');
  }

  _watchCmd(func, args = []) {
    this._watchSend({ event: 'command', func, args });
  }

  // The embed's events: onReady, onStateChange (1 playing, 0 ended), onError,
  // and infoDelivery with the current time
  _onWatchMessage(e) {
    const w = this._watch;
    if (!w || e.source !== w.frame.contentWindow) return;
    let d;
    try { d = JSON.parse(e.data); } catch { return; }
    if (d.event === 'onReady') {
      w.ready = true;
    } else if (d.event === 'infoDelivery' && typeof d.info?.currentTime === 'number') {
      w.time = d.info.currentTime;
    } else if (d.event === 'onStateChange' && d.info === 1) {
      w.started = true;
      this._watchCancelNext();
      document.querySelectorAll('audio').forEach(a => a.pause());
    } else if (d.event === 'onStateChange' && d.info === 0 && w.started) {
      // (a video being loaded passes through "ended" before it plays: not counted)
      w.started = false;
      this._watchShowNext();
    } else if (d.event === 'onError') {
      this._toast("This video can't be played here", 'warn');
      if (this._watchAutoplay()) this._watchShowNext();
    }
  }

  _watchNextId() {
    const ids = (this._browseFiltered || []).map(b => b.id);
    const i = ids.indexOf(this._watch?.id);
    return i >= 0 ? ids[i + 1] ?? null : null;
  }

  // "Up next" over the ended video: with Autoplay on it counts down and plays
  // the next result; off, it waits for Play now. Nothing after the last one.
  _watchShowNext() {
    const w = this._watch;
    this._watchCancelNext();
    const nb = this.bhajans.getById(this._watchNextId());
    const nv = this._videosOf(nb)[0];
    if (!w || !nv) return;
    const auto = this._watchAutoplay();
    const box = w.stage.querySelector('.watch-next');
    box.innerHTML = `
      <img class="watch-next-thumb" src="https://i.ytimg.com/vi/${nv.id}/mqdefault.jpg" alt="">
      <div class="watch-next-text">
        <span class="watch-next-eyebrow">${auto ? 'Up next in <span class="watch-next-count">5</span>' : 'Up next'}</span>
        <span class="watch-next-title">${escHtml(nb.title)}</span>
        <div class="watch-next-actions">
          <button type="button" class="btn btn-sm watch-next-cancel" data-act="next-cancel">Cancel</button>
          <button type="button" class="btn btn-sm btn-primary watch-next-play" data-act="next-play">${ICONS.play}Play now</button>
        </div>
      </div>
      ${auto ? '<span class="watch-next-bar"></span>' : ''}`;
    box.hidden = false;
    if (!auto) return;
    let n = 5;
    const count = box.querySelector('.watch-next-count');
    w.timer = setInterval(() => {
      if (--n <= 0) this._watchNext();
      else count.textContent = n;
    }, 1000);
  }

  _watchCancelNext() {
    const w = this._watch;
    if (!w) return;
    clearInterval(w.timer);
    const box = w.stage.querySelector('.watch-next');
    box.hidden = true;
    box.innerHTML = '';
  }

  // Play the next result, turning the page under the player if it's on the next one
  _watchNext() {
    const nextId = this._watchNextId();
    if (!nextId) return this._watchCancelNext();
    const page = Math.floor(this._browseFiltered.findIndex(b => b.id === nextId) / BROWSE_PAGE);
    if (page !== this._browsePage) {
      this._browsePage = page;
      this._watchKeep = true;
      this._renderBrowsePage();
      this._watchKeep = false;
    }
    this._openWatch(nextId);
  }

  // Lyrics & details: the detail sheet takes the video over from where it had got to
  _watchToSheet() {
    const { id, vIdx, time, started } = this._watch;
    const ids = (this._browseFiltered || []).map(b => b.id);
    this._closeWatch();
    this._openBhajanModal(id, { bhajans: ids, index: ids.indexOf(id) },
      { playVideo: { index: vIdx, at: started ? time : undefined } });
  }

  _closeWatch(refocus = false) {
    const w = this._watch;
    if (!w) return;
    clearInterval(w.timer);
    this._watch = null;
    w.stage.remove();
    const cards = document.querySelectorAll('#browse-list .watch-card.is-open');
    cards.forEach(c => c.classList.remove('is-open'));
    if (refocus) cards[0]?.focus({ preventScroll: true });
  }

  // ─── Mini-player ──────────────────────────────────────────────────────────
  // Listen mode's player, docked above the bottom nav so playback carries on
  // while browsing or moving around the app. It plays a queue (the results it
  // was started from), using the Listen chips' kinds to pick each bhajan's
  // track, and moves on when a track ends.

  _initMiniPlayer() {
    const el = document.getElementById('mini-player');
    if (!el) return;
    const audio = el.querySelector('audio');
    this._mini = { el, audio, queue: [], index: 0, kinds: [], errors: 0 };
    const playBtn = document.getElementById('mini-play');
    const bar = el.querySelector('.mini-progress-bar');

    playBtn.addEventListener('click', () => audio.paused ? audio.play().catch(() => {}) : audio.pause());
    document.getElementById('mini-prev').addEventListener('click', () => this._miniStep(-1));
    document.getElementById('mini-next').addEventListener('click', () => this._miniStep(1));
    document.getElementById('mini-close').addEventListener('click', () => this._closeMiniPlayer());
    document.getElementById('mini-info').addEventListener('click', () => {
      const id = this._mini.queue[this._mini.index];
      if (id) this._openBhajanModal(id);
    });

    const sync = () => {
      el.classList.toggle('is-playing', !audio.paused);
      playBtn.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
      this._syncListenRows();
    };
    audio.addEventListener('play', () => { sync(); this._miniMediaSession(); });
    audio.addEventListener('pause', () => { sync(); el.classList.remove('is-loading'); });
    audio.addEventListener('waiting', () => el.classList.add('is-loading'));
    audio.addEventListener('playing', () => { el.classList.remove('is-loading'); this._mini.errors = 0; });
    // Seek bar: the progress line, with a taller invisible strip over it to tap
    // or drag (pointer events, as iOS doesn't jump a range input to a tap) and
    // arrow keys for 5 s steps. While seeking, the time shows in place of the subtitle.
    const seek = document.getElementById('mini-seek');
    const time = el.querySelector('.mini-time');
    const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const duration = () => (isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0);
    let seeking = false;
    const showTime = t => {
      const d = duration();
      bar.style.width = `${d ? Math.min(100, (t / d) * 100) : 0}%`;
      time.textContent = d ? `${fmt(t)} / ${fmt(d)}` : '';
      seek.setAttribute('aria-valuemax', String(Math.floor(d)));
      seek.setAttribute('aria-valuenow', String(Math.floor(t)));
      seek.setAttribute('aria-valuetext', d ? `${fmt(t)} of ${fmt(d)}` : 'Loading');
      seek.setAttribute('aria-disabled', String(!d));
    };
    const timeAt = e => {
      const r = seek.getBoundingClientRect();
      return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * duration();
    };
    const stopSeeking = () => { seeking = false; el.classList.remove('is-seeking'); };
    seek.addEventListener('pointerdown', e => {
      if (!duration()) return;
      seeking = true;
      el.classList.add('is-seeking');
      seek.setPointerCapture(e.pointerId);
      showTime(timeAt(e));
    });
    seek.addEventListener('pointermove', e => { if (seeking) showTime(timeAt(e)); });
    seek.addEventListener('pointerup', e => {
      if (!seeking) return;
      stopSeeking();
      audio.currentTime = timeAt(e);
      showTime(audio.currentTime);
    });
    seek.addEventListener('pointercancel', () => { stopSeeking(); showTime(audio.currentTime); });
    seek.addEventListener('keydown', e => {
      const d = duration();
      const steps = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -30, PageUp: 30 };
      const t = e.key in steps ? audio.currentTime + steps[e.key] : e.key === 'Home' ? 0 : e.key === 'End' ? d : null;
      if (!d || t === null) return;
      e.preventDefault();
      audio.currentTime = Math.min(d, Math.max(0, t));
      showTime(audio.currentTime);
    });
    audio.addEventListener('timeupdate', () => { if (!seeking) showTime(audio.currentTime); });
    audio.addEventListener('durationchange', () => { if (!seeking) showTime(audio.currentTime); });
    audio.addEventListener('ended', () => this._miniStep(1));
    audio.addEventListener('error', () => {
      if (!audio.getAttribute('src')) return; // _closeMiniPlayer() clears src
      el.classList.remove('is-loading');
      // A few failures in a row is the connection, not the recordings: stop there
      if (++this._mini.errors >= 3) {
        this._toast("Recordings aren't loading — check your connection", 'error');
        return;
      }
      this._toast("Couldn't load this recording — skipping");
      this._miniStep(1);
    });

    // One thing plays at a time, app-wide: whichever player starts pauses the
    // others, and the mini-player sends a playing bhajan video back to its thumbnail
    document.addEventListener('play', e => {
      document.querySelectorAll('audio').forEach(a => { if (a !== e.target) a.pause(); });
      this._closeWatch();
      if (e.target === audio) {
        document.querySelectorAll('#modal-bhajan .bd-video').forEach(v => { if (v.querySelector('iframe')) v._reset?.(); });
      } else if ('mediaSession' in navigator) {
        // The detail player has no queue, so the lock-screen skip buttons go
        ['nexttrack', 'previoustrack'].forEach(a => { try { navigator.mediaSession.setActionHandler(a, null); } catch {} });
      }
    }, true);
  }

  _playBrowseQueue(index) {
    this._playQueue((this._browseFiltered || []).map(b => b.id), index);
  }

  // Play `queue` (bhajan ids) from `index`, picking tracks by the Listen kinds.
  // `fromPlaylist` keeps the queue following edits to the playlist.
  _playQueue(queue, index, fromPlaylist = false) {
    if (!this._mini || !queue.length) return;
    const kinds = this._mediaFilter().filter(k => AUDIO_KINDS.includes(k));
    Object.assign(this._mini, { queue: [...queue], kinds, errors: 0, fromPlaylist });
    this._miniLoad(Math.max(0, index));
  }

  // ─── Playlist ─────────────────────────────────────────────────────────────
  // One queue built from Listen rows (+). Signed out, it's temporary: kept in
  // sessionStorage, so it lasts while the app is open. Signed in, it's saved to
  // the account (PlaylistStore) and follows the user across devices; a
  // temporary playlist built before signing in is added onto the saved one.
  // The sheet reorders, removes and plays; edits carry into the mini-player
  // when it's playing the playlist.

  _initPlaylist() {
    document.getElementById('browse-playlist-btn')?.addEventListener('click', () => this._openPlaylist());
    document.getElementById('playlist-close')?.addEventListener('click', () => this._closeModal('modal-playlist'));
    document.getElementById('modal-playlist')?.addEventListener('click', e => {
      if (e.target.id === 'modal-playlist') this._closeModal('modal-playlist');
    });
    document.getElementById('playlist-play')?.addEventListener('click', () => {
      this._closeModal('modal-playlist');
      this._playQueue(this._playlist, 0, true);
    });
    document.getElementById('playlist-clear')?.addEventListener('click', async () => {
      if (!this._playlist.length) return;
      if (!await this._confirm('Clear playlist?', `Remove all ${this._playlist.length} bhajans from the playlist?`, 'Clear', { danger: true })) return;
      this._setPlaylist([]);
    });
    document.getElementById('playlist-signin')?.addEventListener('click', () => this._handleSignIn());
    document.getElementById('playlist-list')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const i = Number(btn.closest('[data-index]').dataset.index);
      const list = [...this._playlist];
      if (btn.dataset.act === 'play') {
        this._closeModal('modal-playlist');
        this._playQueue(list, i, true);
        return;
      }
      if (btn.dataset.act === 'remove') list.splice(i, 1);
      const j = btn.dataset.act === 'up' ? i - 1 : btn.dataset.act === 'down' ? i + 1 : -1;
      if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
      this._setPlaylist(list);
      // Keep focus on the moved row's same button for keyboard reordering
      const at = btn.dataset.act === 'remove' ? Math.min(i, list.length - 1) : j;
      document.querySelector(`#playlist-list [data-index="${at}"] [data-act="${btn.dataset.act}"]`)?.focus();
    });
    this._syncPlaylistUI();
  }

  _togglePlaylist(id) {
    const has = this._playlist.includes(id);
    this._setPlaylist(has ? this._playlist.filter(x => x !== id) : [...this._playlist, id]);
    if (!has) this._toast('Added to playlist');
  }

  async _loadAccountPlaylist(uid) {
    try {
      const saved = await this.playlistStore.load(uid, items => {
        // Another device's edit (our own writes echo back unchanged)
        if (items.join() !== this._playlist.join()) this._setPlaylist(items, { remote: true });
      });
      // Only a temporary playlist is added on; a copy cached from an account
      // (this tab, before a reload) is stale next to the saved one
      const temp = sessionStorage.getItem('mm-playlist-owner') ? [] : this._playlist;
      const merged = [...saved, ...temp.filter(id => !saved.includes(id))];
      this._setPlaylist(merged, { remote: merged.length === saved.length });
    } catch (e) {
      console.warn('Playlist load failed:', e);
    }
  }

  // `remote`: the list came from the account, so don't write it back
  _setPlaylist(list, { remote = false } = {}) {
    this._playlist = list;
    try {
      sessionStorage.setItem('mm-playlist', JSON.stringify(list));
      sessionStorage.setItem('mm-playlist-owner', this.playlistStore.uid || '');
    } catch {}
    if (!remote && this.playlistStore.loaded) {
      this.playlistStore.save(list).catch(e => {
        console.warn('Playlist save failed:', e);
        this._toast("Couldn't save the playlist to your account", 'error');
      });
    }
    // A playing playlist follows the edit: same bhajan carries on, and if it
    // was removed, the next one up plays after it
    const m = this._mini;
    if (m?.fromPlaylist && m.queue.length) {
      const cur = m.queue[m.index];
      const at = list.indexOf(cur);
      if (at >= 0) Object.assign(m, { queue: [...list], index: at });
      else {
        const before = m.queue.slice(0, m.index).filter(id => list.includes(id)).length;
        Object.assign(m, { queue: [...list.slice(0, before), cur, ...list.slice(before)], index: before });
      }
      this._renderMiniPlayer();
    }
    this._syncPlaylistUI();
  }

  _openPlaylist() {
    this._renderPlaylist();
    this._openModal('modal-playlist');
  }

  _renderPlaylist() {
    const el = document.getElementById('playlist-list');
    if (!el) return;
    const list = this._playlist;
    const kinds = this._mediaFilter().filter(k => AUDIO_KINDS.includes(k));
    const m = this._mini;
    const curId = m?.fromPlaylist && m.queue.length ? m.queue[m.index] : null;
    el.innerHTML = list.length ? list.map((id, i) => {
      const b = this.bhajans.getById(id);
      if (!b) return '';
      const pick = this._pickTrack(b, kinds);
      const sub = pick ? [MEDIA_KINDS[pick.kind].label, pick.track.label].filter(Boolean).join(' · ') : 'No recording of the picked kinds — skipped';
      return `<li class="playlist-row${id === curId ? ' is-current' : ''}${pick ? '' : ' is-unplayable'}" data-index="${i}">
        <button type="button" class="playlist-main" data-act="play" aria-label="Play from ${escHtml(b.title)}">
          <span class="playlist-num">${i + 1}</span>
          <span class="playlist-text"><span class="playlist-name">${escHtml(b.title)}</span><span class="playlist-sub">${escHtml(sub)}</span></span>
        </button>
        <button type="button" class="playlist-btn" data-act="up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${ICONS.arrowUp}</button>
        <button type="button" class="playlist-btn" data-act="down" aria-label="Move down" ${i === list.length - 1 ? 'disabled' : ''}>${ICONS.arrowDown}</button>
        <button type="button" class="playlist-btn playlist-remove" data-act="remove" aria-label="Remove ${escHtml(b.title)}">${ICONS.xSm}</button>
      </li>`;
    }).join('') : `<li class="playlist-empty">Tap <span class="playlist-empty-plus">${ICONS.plus}</span> on a recording in Listen to add it here.</li>`;
    document.getElementById('playlist-title-count').textContent = list.length ? `· ${list.length}` : '';
    const play = document.getElementById('playlist-play');
    if (play) { play.disabled = !list.length; play.textContent = list.length ? `Play ${list.length}` : 'Play'; }
    const clear = document.getElementById('playlist-clear');
    if (clear) clear.disabled = !list.length;
    const saved = this.playlistStore.loaded;
    document.getElementById('playlist-hint-saved')?.classList.toggle('hidden', !saved);
    document.getElementById('playlist-hint-temp')?.classList.toggle('hidden', saved);
  }

  // Bar button + count, the rows' + / ✓, and the open sheet
  _syncPlaylistUI() {
    const n = this._playlist?.length || 0;
    document.getElementById('browse-playlist-btn')?.classList.toggle('hidden', !n);
    const count = document.getElementById('browse-playlist-count');
    if (count && count.textContent !== String(n)) {
      count.textContent = n;
      count.classList.remove('bump'); void count.offsetWidth; count.classList.add('bump');
    }
    const ids = new Set(this._playlist || []);
    document.querySelectorAll('#browse-list .listen-add').forEach(btn => {
      const on = ids.has(btn.dataset.add);
      btn.setAttribute('aria-pressed', String(on));
      const title = btn.closest('.listen-item')?.querySelector('.bhajan-item-title')?.textContent || '';
      btn.setAttribute('aria-label', `${on ? 'Remove' : 'Add'} ${title} ${on ? 'from' : 'to'} playlist`);
    });
    if (!document.getElementById('modal-playlist')?.classList.contains('hidden')) this._renderPlaylist();
  }

  // Load the queue's track at `index`, passing over (in `dir`) any bhajan
  // without one. Returns false when the queue runs out.
  _miniLoad(index, dir = 1) {
    const m = this._mini;
    for (; index >= 0 && index < m.queue.length; index += dir) {
      const b = this.bhajans.getById(m.queue[index]);
      const pick = b && this._pickTrack(b, m.kinds);
      if (!pick) continue;
      Object.assign(m, { index, bhajan: b, pick });
      m.audio.src = pick.track.url;
      this._renderMiniPlayer();
      m.audio.play().catch(() => {});
      return true;
    }
    return false;
  }

  _miniStep(dir) {
    const m = this._mini;
    if (!m?.queue.length) return;
    // Back restarts the track unless it has only just begun, as players do
    if (dir < 0 && m.audio.currentTime > 3) { m.audio.currentTime = 0; return; }
    if (!this._miniLoad(m.index + dir, dir)) {
      // Back at the start of the queue restarts this track; past the end, it
      // stays on the last one, stopped at its start
      if (dir > 0) m.audio.pause();
      m.audio.currentTime = 0;
    }
  }

  _renderMiniPlayer() {
    const { el, bhajan, pick, queue, index } = this._mini;
    el.hidden = false;
    document.body.classList.add('has-mini-player');
    el.classList.toggle('mini-golden', pick.kind === 'golden');
    el.querySelector('.mini-title').textContent = bhajan.title;
    document.getElementById('mini-info').setAttribute('aria-label', `Open ${bhajan.title}`);
    el.querySelector('.mini-sub').textContent = [
      MEDIA_KINDS[pick.kind].label, pick.track.label,
      queue.length > 1 ? `${this._mini.fromPlaylist ? 'Playlist ' : ''}${index + 1} of ${queue.length}` : '',
    ].filter(Boolean).join(' · ');
    el.querySelector('.mini-progress-bar').style.width = '0%';
    document.getElementById('mini-next').disabled = index >= queue.length - 1;
    this._syncListenRows();
  }

  _closeMiniPlayer() {
    const m = this._mini;
    if (!m) return;
    m.audio.pause();
    m.audio.removeAttribute('src');
    m.audio.load();
    m.queue = [];
    m.el.hidden = true;
    m.el.classList.remove('is-playing', 'is-loading');
    document.body.classList.remove('has-mini-player');
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    this._syncListenRows();
  }

  _miniMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const { bhajan, pick, audio } = this._mini;
    if (window.MediaMetadata) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: bhajan.title,
        artist: [MEDIA_KINDS[pick.kind].label, pick.track.label].filter(Boolean).join(' — '),
        album: 'Melody Miracle',
      });
    }
    const handlers = {
      play: () => audio.play().catch(() => {}),
      pause: () => audio.pause(),
      nexttrack: () => this._miniStep(1),
      previoustrack: () => this._miniStep(-1),
    };
    Object.entries(handlers).forEach(([a, fn]) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch {} });
  }

  // Mark the Listen row that's loaded in the mini-player, and whether it's playing
  _syncListenRows() {
    const m = this._mini;
    const id = m?.queue.length ? m.queue[m.index] : null;
    const playing = !!(id && !m.audio.paused);
    document.querySelectorAll('#browse-list .listen-item').forEach(row => {
      const cur = row.dataset.id === id;
      row.classList.toggle('is-current', cur);
      row.classList.toggle('is-playing', cur && playing);
      const title = row.querySelector('.bhajan-item-title')?.textContent || '';
      row.querySelector('.listen-play')?.setAttribute('aria-label', `${cur && playing ? 'Pause' : 'Play'} ${title}`);
    });
    this._syncPlaylistUI();
  }
}

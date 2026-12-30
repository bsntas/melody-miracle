// The app: startup, routing, dialogs and toasts. Everything else is in js/app/, by area.

import { BhajanStore } from './store.js?v=20261230.4';
import { GitHubStore } from './github-store.js?v=20261230.4';
import { FavouritesStore, PlaylistStore } from './favourites.js?v=20261230.4';
import { BROWSE_MODES, _isAutoAarti, entrySingers, splitPitchCombined } from './app/shared.js?v=20261230.4';
import { SeriesPart } from './app/series.js?v=20261230.4';
import { SettingsPart } from './app/settings.js?v=20261230.4';
import { AccountPart } from './app/account.js?v=20261230.4';
import { DashboardPart } from './app/dashboard.js?v=20261230.4';
import { BrowsePart } from './app/browse.js?v=20261230.4';
import { PlayerPart } from './app/player.js?v=20261230.4';
import { BhajanPart } from './app/bhajan.js?v=20261230.4';
import { BhajanFormPart } from './app/bhajan-form.js?v=20261230.4';
import { AddBhajanPart } from './app/add-bhajan.js?v=20261230.4';
import { LiveSessionPart } from './app/live-session.js?v=20261230.4';
import { SessionHomePart } from './app/session-home.js?v=20261230.4';
import { EntryPart } from './app/entry.js?v=20261230.4';
import { HistoryPart } from './app/history.js?v=20261230.4';
import { FundsPart } from './app/funds.js?v=20261230.4';
import { FundsDuesPart } from './app/funds-dues.js?v=20261230.4';
import { FundsFormsPart } from './app/funds-forms.js?v=20261230.4';
import { ReorderPart } from './app/reorder.js?v=20261230.4';
import { InstallPart } from './app/install.js?v=20261230.4';

// What's open to someone who isn't in a series: signed out, or not added to one yet
const GUEST_VIEWS = ['browse', 'series'];
const VIEWS = ['dashboard', 'browse', 'session', 'history', 'singers', 'sung', 'singer', 'session-detail', 'funds', 'series'];

// Part of a link; one that was cut short or mistyped isn't valid encoding
const decode = part => { try { return decodeURIComponent(part); } catch { return part; } };

class App {
  // Whichever session store is in use reads bhajan titles from the catalog
  get sessions() { return this._sessionStore; }
  set sessions(store) {
    this._sessionStore = store;
    if (store) store.titleOf = id => this.bhajans?.getById(id)?.title;
  }

  constructor() {
    this._editBhajanId = null;
    this._sfIsBackdated = false;
    this._detailEditMode = false;
    this._liveEditMode = false;
    this.bhajans   = new BhajanStore();
    this.sessions  = null;       // the open series' SessionStore, or GitHubStore with a PAT (_openSeries)
    this.series    = null;       // { id, name, createdBy } of the open series; null on the gate and for guests
    this._mySeries = [];         // every series this user belongs to
    this._dir      = null;       // SeriesDirectory for the signed-in user (its .user is null when signed out)
    this._guest    = false;      // open without a series: only GUEST_VIEWS (_openGuest)
    this._allSeries = null;      // [{ id, name, requested }], the public list of series
    this._listFailed = false;    // the list was refused
    this._roles     = null;      // { admins, editors, sync, cashier } of the open series, once known
    this._requests  = [];        // people asking to join the open series
    this.live           = null;  // LiveSession instance when active
    this.liveState      = null;  // current live session state (host or observer)
    this._liveObservers = [];    // observer details list kept by host

    this._toastTimer      = null;
    this._browseSearchTimer = null;
    this._browseFiltered  = [];
    this._browsePage      = 0;
    this._mabSelected  = null; // bhajan selected in Add Bhajan modal
    this._mabStep      = 1;
    this._mabSingers   = [];   // currently-selected singers for the entry being added
    this._mabSuggestions = []; // full singer list for the select dropdown
    this._bhajanModalContext = null;

    this._wakeLock = null;          // Screen Wake Lock (play mode, host only)
    this._wakeLockVis = null;       // visibilitychange handler for wake lock re-acquisition
    this._installDeferredPrompt = null; // beforeinstallprompt event, captured for later use

    // Dashboard period filter
    this._dashPeriod = 'all';

    this.auth        = null;
    this._userProfile = null;  // { singerName, displayName, email, photoURL }
    this.favourites  = new FavouritesStore();
    this.playlistStore = new PlaylistStore();
    // Listen playlist; sessionStorage holds this tab's copy (see _setPlaylist)
    this._playlist = [];
    try {
      const saved = JSON.parse(sessionStorage.getItem('mm-playlist') || '[]');
      if (Array.isArray(saved)) this._playlist = saved.filter(id => typeof id === 'string');
    } catch {}

    // Funds
    this._fundsData    = null;   // { cashier, rate, startWeek, households[], payments[] } from Firebase
    this._fundsPending = [];     // pending submissions from Firebase
    this._fundsMonth   = null;   // YYYY-MM filter (null = current month)
    this._fundsLive    = null;   // FundsLive instance
    this._fundsLoaded  = false;
    this._bgSessions    = [];    // backgrounded sessions: [{roomCode, label, series, date}]
    this._fundsTab     = 'weekly';  // 'weekly' | 'transactions'
    this._fundsPicker  = null;   // { prefix, editId, selected:Set<weekKey> } for the open pay/submit modal

    this._init();
  }

  // Nothing opens until we know who this is and which series they're in:
  // _onAuthStateChange() → _openSeries(), or _openGuest() for anyone without
  // one → _start()
  _init() {
    this._initTheme();
    this._bindGate();
    this._initAuth();
  }

  async _start() {
    let bhajansOk = true;
    let pat;
    try {
      try {
        await this.bhajans.load();
      } catch (e) {
        bhajansOk = false;
      }

      // Upgrade to GitHub-backed store if a PAT is saved
      // Only the app admin keeps a token on the device; everyone else gets it by
      // role (_syncByRole), so drop one left from before roles
      if (this.series && !this.auth.isAdmin() && GitHubStore.getPat()) GitHubStore.clearPat();
      pat = this.series && GitHubStore.getPat();
      if (pat) {
        this._useGitHub(pat);
        document.getElementById('loading-text').textContent = 'Syncing sessions…';
        try { await this.sessions.load(); } catch (e) { console.warn('GitHub sync failed on startup:', e); }
      } else {
        // No PAT: load the series' public file in the background — never block app startup
        const store = this.sessions;
        store.load().then(changed => {
          if (changed && this.sessions === store) this._route();
        });
      }

      this._migratePitchFields();
      this._migrateSingersFields();
      this._populateFilters();
      this._bindGlobal();
      this._bindSettings();
      this._bindFunds();
      this._bindSeriesPage();
      this._initKeyboardAdjust();
    } catch (e) {
      console.error('App init error:', e);
    } finally {
      this._hideLoading();
    }
    this._updateSyncIndicator(pat ? this.sessions.syncStatus : 'local');
    if (!bhajansOk) this._toast('Bhajan catalog failed to load — browse & search unavailable', 'error');
    this._renderSeriesName();
    this._route();
    window.addEventListener('hashchange', e => {
      this._route();
      // Leaving a past session without tapping Done still uploads its edits
      if (e.oldURL?.includes('#session-detail/')) this.sessions.syncPending?.('Save session to GitHub');
    });
    this._initInstallPrompt();
    this._cleanupExpiredBgSessions();
    this._updateBgBadge();
    if (bhajansOk) this._initBhajanRefresh();
    this._uploadBhajans();
    window.addEventListener('online', () => this._uploadBhajans());
  }

  _useGitHub(pat) {
    const store = new GitHubStore(pat, this.series);
    store.onSyncChange = (status, msg) => this._onSyncChange(status, msg);
    this.sessions = store;
  }

  // Pull bhajan edits from the data repository while the app is open: once after
  // startup, then whenever the app comes back to the foreground (throttled, to stay
  // well inside GitHub's API rate limit).
  _initBhajanRefresh() {
    let last = 0;
    const refresh = async () => {
      if (!navigator.onLine || Date.now() - last < 2 * 60 * 1000) return;
      last = Date.now();
      const changed = await this.bhajans.refreshFromRepo(GitHubStore.getPat());
      if (!changed) return;
      const view = (this._viewHash().slice(1) || 'dashboard').split('/')[0];
      if (view === 'browse') this._renderBrowse();
    };
    refresh();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      this._uploadBhajans();
      refresh();
    });
  }

  // Backfill pitch_indian / pitch_western on any session entries that pre-date this feature
  _migratePitchFields() {
    for (const s of this.sessions.all()) {
      const bhajans = s.bhajans || [];
      if (!bhajans.some(e => e.pitch && !e.pitch_indian)) continue;
      this.sessions.save({
        ...s,
        bhajans: bhajans.map(e => {
          if (e.pitch && !e.pitch_indian) {
            const { pitch_indian, pitch_western } = splitPitchCombined(e.pitch);
            return { ...e, pitch_indian, pitch_western };
          }
          return e;
        }),
      }, { migration: true });
    }
  }

  // Migrate from e.singer (single string) to e.singers (array of strings)
  _migrateSingersFields() {
    for (const s of this.sessions.all()) {
      const bhajans = s.bhajans || [];
      if (!bhajans.some(e => ('singer' in e))) continue;
      this.sessions.save({
        ...s,
        bhajans: bhajans.map(e => {
          if ('singer' in e) {
            const singers = entrySingers(e);
            const newEntry = { ...e, singers };
            delete newEntry.singer;
            return newEntry;
          }
          return e;
        }),
      }, { migration: true });
    }
  }

  _hideLoading() {
    document.getElementById('loading-screen').style.display = 'none';
    document.getElementById('app').classList.remove('hidden');
  }

  // ─── Routing ──────────────────────────────────────────────────────────────

  _route() {
    // #bhajan/<id> is a bhajan's permalink: the detail modal over the view it
    // was opened from (Browse when the link was opened directly). The modal has
    // its own history entry, so Back closes it like any other page.
    const modalOpen = !document.getElementById('modal-bhajan').classList.contains('hidden');
    if (this._bhajanSkipRoute != null) {
      // The modal's ✕ went back: the view behind it is already on screen
      const skip = location.hash === this._bhajanSkipRoute;
      this._bhajanSkipRoute = null;
      if (skip) return;
    }
    if (modalOpen && !location.hash.startsWith('#bhajan/')) {
      const toBase = location.hash === this._bhajanHashBase;
      this._closeBhajanModal({ fromHistory: true });
      if (toBase) return;
    }
    let pendingBhajan = null;
    if (location.hash.startsWith('#bhajan/')) {
      const id = decode(location.hash.slice('#bhajan/'.length));
      // Forward (or a reload) onto the modal's entry: it remembers the view behind
      if (this._bhajanHashBase == null && history.state?.bhajanBase) this._bhajanHashBase = history.state.bhajanBase;
      if (!this.bhajans.getById(id)) {
        history.replaceState(null, '', this._bhajanHashBase || '#browse');
        this._bhajanHashBase = null;
        if (this.bhajans.bhajans.length) this._toast('Bhajan not found', 'warn');
      } else if (!modalOpen || this._bhajanModalId !== id) {
        pendingBhajan = id;
      }
    } else {
      this._bhajanHashBase = null;
    }
    let hash = this._viewHash().slice(1) || 'dashboard';
    if (!this.series && !GUEST_VIEWS.includes(hash.split('/')[0])) {
      // Series pages need a series. Signing in from here goes on to the page asked for
      if (!this._dir.user) this._wantedHash = `#${hash}`;
      hash = this._dir.user && !pendingBhajan ? 'series' : 'browse';
      if (!pendingBhajan) history.replaceState(null, '', `#${hash}`);
      else this._bhajanHashBase = `#${hash}`;
    }
    let [view, param] = hash.split('/');
    if (!VIEWS.includes(view)) {
      // Mistyped, or from another version of the app
      view = 'dashboard';
      if (!pendingBhajan) history.replaceState(null, '', '#dashboard');
    }
    VIEWS.forEach(v => document.getElementById(`view-${v}`)?.classList.remove('active'));

    const viewEl = document.getElementById(`view-${view}`);
    if (viewEl) viewEl.classList.add('active');

    document.querySelectorAll('[data-view]').forEach(el => {
      el.classList.toggle('active', el.dataset.view === view);
    });

    if (view !== 'series') this._closeSeriesPage();

    if (view !== 'browse') this._closeWatch();

    // Stop the Open Sessions auto-refresh when leaving the session home.
    if (view !== 'session') clearInterval(this._openSessionsInterval);


    this._updateLiveRibbon();

    switch (view) {
      case 'dashboard':     this._renderDashboard(); break;
      case 'browse':
        this._browseMode = BROWSE_MODES.includes(param) ? param : 'all';
        this._renderBrowse();
        break;
      case 'session':       this._renderSession(); break;
      case 'history':       this._renderHistory(); break;
      case 'singers':       this._renderSingers(); break;
      case 'sung':          this._renderSung(); break;
      case 'singer':        if (param) this._renderSinger(decode(param)); break;
      case 'session-detail': if (param) this._renderSessionDetail(decode(param)); break;
      case 'funds':
        if (!this._fundsLoaded) this._loadFunds();
        else this._renderFunds();
        break;
      case 'series':        this._openSeriesPage(); break;
    }

    if (pendingBhajan) this._openBhajanModal(pendingBhajan);
  }

  // The hash of the view on screen — behind the bhajan modal when the URL is
  // a bhajan permalink.
  _viewHash() {
    if (!location.hash.startsWith('#bhajan/')) return location.hash;
    return this._bhajanHashBase || '#browse';
  }

  // ─── Toast ────────────────────────────────────────────────────────────────

  // `action` ({ label, run }) adds a button, and more time to use it
  _toast(msg, type = '', action = null) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    if (action) {
      const btn = document.createElement('button');
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.onclick = () => { this._hideToast(); action.run(); };
      t.append(btn);
    }
    t.className = `toast show ${type ? 'toast-' + type : ''}`;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this._hideToast(), action ? 8000 : 3200);
  }

  _hideToast() {
    clearTimeout(this._toastTimer);
    const t = document.getElementById('toast');
    t.classList.remove('show');
    t.querySelector('.toast-action')?.remove(); // or Tab would still reach it
  }

  // ─── Refresh ──────────────────────────────────────────────────────────────

  async _refreshData() {
    const btn = document.getElementById('btn-refresh');
    if (btn) { btn.disabled = true; btn.classList.add('spinning'); }
    try {
      await this.sessions.load(true);
      this._route();
      if (this.sessions.loadFailed) this._toast('Could not refresh. Showing what is saved on this device', 'warn');
      else this._toast('Data refreshed', 'success');
    } catch {
      this._toast('Refresh failed', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.classList.remove('spinning'); }
    }
  }

  _bindGlobal() {
    // Refresh button
    document.getElementById('btn-refresh')?.addEventListener('click', () => this._refreshData());

    // Dashboard
    document.getElementById('btn-goto-live')?.addEventListener('click', () => { location.hash = '#session'; });

    this._bindBrowse();
    this._initMiniPlayer();
    window.addEventListener('message', e => this._onWatchMessage(e));
    this._initPlaylist();
    this._bindBhajanModal();
    this._bindBhajanForm();
    this._bindHistory();
    this._bindSingers();
    // Funds back
    document.getElementById('btn-funds-back')?.addEventListener('click', () => { history.back(); });
    this._bindNewSeries();
    this._bindSession();
    this._bindAddBhajan();
    this._bindSessionContent();

    // Onboarding modal
    this._bindOnboarding();
    this._setupDialogs();
  }


  // ─── Styled confirm dialog (replaces native window.confirm) ─────────────────
  // Returns a Promise that resolves true (confirmed) or false (cancelled/dismissed).
  _confirm(title, body, confirmLabel = 'Confirm', { danger = false } = {}) {
    return new Promise(resolve => {
      document.getElementById('mconfirm-title').textContent = title;
      document.getElementById('mconfirm-body').textContent  = body;
      const okBtn = document.getElementById('btn-mconfirm-ok');
      okBtn.textContent = confirmLabel;
      okBtn.className   = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

      let settled = false;
      const settle = (val) => {
        if (settled) return;
        settled = true;
        this._closeModal('modal-confirm');
        resolve(val);
      };

      document.getElementById('btn-mconfirm-ok').onclick     = () => settle(true);
      document.getElementById('btn-mconfirm-cancel').onclick  = () => settle(false);
      document.getElementById('mconfirm-close').onclick       = () => settle(false);
      document.getElementById('modal-confirm').onclick        = (e) => {
        if (e.target === document.getElementById('modal-confirm')) settle(false);
      };

      this._openModal('modal-confirm');
    });
  }

  // Dialogs and keyboard, for every .modal-overlay however it is opened or closed:
  // the open one takes focus, the page and any dialog under it are inert (so Tab stays
  // inside), Escape presses its ✕ and focus goes back to where it was.
  _setupDialogs() {
    const app = document.getElementById('app');
    const overlays = [...document.querySelectorAll('.modal-overlay')];
    const stack = []; // open dialogs, the newest last: { el, from }
    let lastOutside = null; // last thing focused before a dialog opened

    overlays.forEach(el => {
      const box = el.querySelector('.modal-box');
      const title = el.querySelector('.modal-title');
      title.id ||= `${el.id}-title`;
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-labelledby', title.id);
      box.tabIndex = -1;
      const close = el.querySelector('.modal-close');
      if (close && !close.hasAttribute('aria-label')) close.setAttribute('aria-label', 'Close');
    });

    const sync = () => {
      let refocus = null;
      overlays.forEach(el => {
        const open = !el.classList.contains('hidden');
        const at = stack.findIndex(d => d.el === el);
        if (open && at < 0) {
          const now = document.activeElement;
          stack.push({ el, from: el.contains(now) || now === document.body ? lastOutside : now });
        } else if (!open && at >= 0) {
          const [d] = stack.splice(at, 1);
          // Only if focus was in the dialog that closed
          if (at === stack.length && (document.activeElement === document.body || el.contains(document.activeElement))) refocus = d.from;
        }
      });
      const top = stack.at(-1)?.el;
      app.inert = !!top;
      overlays.forEach(el => { el.inert = !!top && el !== top && !el.classList.contains('hidden'); });
      if (refocus?.isConnected && !refocus.closest('[inert]')) refocus.focus({ preventScroll: true });
      // The box, not the first field: that would open the keyboard on phones
      if (top && !top.contains(document.activeElement)) top.querySelector('.modal-box').focus({ preventScroll: true });
      if (!top) lastOutside = null;
    };
    const watcher = new MutationObserver(sync);
    overlays.forEach(el => watcher.observe(el, { attributes: true, attributeFilter: ['class'] }));
    document.addEventListener('focusin', e => { if (!e.target.closest('.modal-overlay')) lastOutside = e.target; });
    sync();

    document.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === 'Escape') {
        const top = stack.at(-1)?.el;
        if (top) { e.preventDefault(); top.querySelector('.modal-close')?.click(); return; }
        const menu = document.getElementById('auth-dropdown');
        if (menu && !menu.classList.contains('hidden')) {
          menu.classList.add('hidden');
          document.getElementById('btn-auth')?.focus();
        }
      } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"][tabindex], [role="link"][tabindex]') && !e.target.matches('button, a')) {
        e.preventDefault(); // no scrolling, and no key press in an editor this opens
        if (!e.repeat) e.target.click();
      }
    });
  }

  _openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  _closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    const cleanup = this._modalCleanup?.[id];
    if (cleanup) {
      delete this._modalCleanup[id];
      cleanup();
    }
  }

  _initKeyboardAdjust() {
    if (!window.visualViewport) return;
    window.visualViewport.addEventListener('resize', () => {
      const vh = window.visualViewport.height;
      document.querySelectorAll('.modal-overlay:not(.hidden) .modal-box').forEach(box => {
        box.style.maxHeight = `${Math.floor(vh - 16)}px`;
      });
      const focused = document.activeElement;
      if (focused && focused.closest('.modal-overlay:not(.hidden)')) {
        setTimeout(() => focused.scrollIntoView({ block: 'center', behavior: 'smooth' }), 100);
      }
    });
  }

  // ─── Live Ribbon (global, visible across all tabs) ───────────────────────

  _updateLiveRibbon() {
    const ribbon = document.getElementById('global-live-ribbon');
    if (!ribbon) return;
    const app = document.getElementById('app');
    const onSession = document.getElementById('view-session')?.classList.contains('active');
    if (this.liveState && !onSession) {
      const liveDate = this.liveState.date
        ? new Date(this.liveState.date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
        : '';
      document.getElementById('global-live-text').textContent =
        `Live: ${this.liveState.label || 'Bhajan Session'}${liveDate ? ' · ' + liveDate : ''} · ${(this.liveState.bhajans || []).filter(e => !_isAutoAarti(e)).length} bhajans`;
      ribbon.classList.remove('hidden');
      app?.classList.add('live-ribbon-active');
    } else {
      ribbon.classList.add('hidden');
      app?.classList.remove('live-ribbon-active');
    }
  }
}

// The rest of the app, by area. Each file holds a class whose methods become App's own,
// so `this` and every method name are shared: a name can be used only once.
const PARTS = [
  SeriesPart, SettingsPart, AccountPart, DashboardPart, BrowsePart, PlayerPart, BhajanPart,
  BhajanFormPart, AddBhajanPart, LiveSessionPart, SessionHomePart, EntryPart, HistoryPart,
  FundsPart, FundsDuesPart, FundsFormsPart, ReorderPart, InstallPart,
];
for (const { prototype } of PARTS) {
  for (const name of Object.getOwnPropertyNames(prototype)) {
    if (name === 'constructor') continue;
    if (Object.hasOwn(App.prototype, name)) throw new Error(`App already has ${name}()`);
    Object.defineProperty(App.prototype, name, Object.getOwnPropertyDescriptor(prototype, name));
  }
}

// ─── Boot ─────────────────────────────────────────────────────────────────────

window.addEventListener('DOMContentLoaded', () => { window._app = new App(); });

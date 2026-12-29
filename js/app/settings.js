// Settings, the GitHub connection and what the app says about sync.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { SessionStore, escHtml } from '../store.js?v=20261229.11';
import { GitHubStore } from '../github-store.js?v=20261229.11';
import { ICONS } from './shared.js?v=20261229.11';

export class SettingsPart {
  // ─── Global bindings ──────────────────────────────────────────────────────

  _initTheme() {
    const apply = (theme) => {
      const root = document.documentElement;
      const btn = document.getElementById('btn-theme');
      if (theme === 'dark') {
        root.dataset.theme = 'dark';
        if (btn) { btn.innerHTML = `${ICONS.sun} Light mode`; btn.title = 'Switch to light mode'; }
      } else {
        root.dataset.theme = 'light';
        if (btn) { btn.innerHTML = `${ICONS.moon} Dark mode`; btn.title = 'Switch to dark mode'; }
      }
    };
    const saved = localStorage.getItem('mm-theme');
    const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    apply(saved || (sysDark ? 'dark' : 'light'));
    document.addEventListener('click', e => {
      if (e.target.closest('#btn-theme')) {
        const isDark = document.documentElement.dataset.theme === 'dark';
        const next = isDark ? 'light' : 'dark';
        try { localStorage.setItem('mm-theme', next); } catch {}
        apply(next);
      }
    });
  }

  // ─── Sync indicator ───────────────────────────────────────────────────────

  _onSyncChange(status, message) {
    this._updateSyncIndicator(status);
    if (status === 'error') this._toast(`Sync error: ${message}`, 'error');
  }

  _updateSyncIndicator(status) {
    const dot = document.getElementById('sync-indicator');
    if (!dot) return;
    dot.className = `sync-dot sync-${status}`;
    const titles = { idle: 'Not connected', syncing: 'Syncing…', ok: 'Synced to GitHub', error: 'Sync error', local: 'Local storage only', pending: 'Changes not uploaded yet' };
    dot.title = titles[status] || status;
  }

  // ─── Settings Modal ───────────────────────────────────────────────────────

  _bindSettings() {
    document.getElementById('btn-settings').addEventListener('click', () => this._openSettings());
    document.getElementById('msettings-close').addEventListener('click', () => this._closeModal('modal-settings'));
    document.getElementById('btn-settings-cancel').addEventListener('click', () => this._closeModal('modal-settings'));
    document.getElementById('modal-settings').addEventListener('click', e => {
      if (e.target === document.getElementById('modal-settings')) this._closeModal('modal-settings');
    });
    document.getElementById('btn-settings-save').addEventListener('click', () => this._savePatSettings());
    document.getElementById('btn-clear-pat').addEventListener('click', () => this._clearPat());
    document.getElementById('btn-migrate')?.addEventListener('click', () => this._migrateLocalToGitHub());
    document.getElementById('btn-settings-toggle-pat').addEventListener('click', () => {
      const inp = document.getElementById('settings-pat');
      const btn = document.getElementById('btn-settings-toggle-pat');
      if (inp.type === 'password') { inp.type = 'text'; btn.textContent = 'Hide token'; }
      else { inp.type = 'password'; btn.textContent = 'Show token'; }
    });
    document.getElementById('btn-gh-info')?.addEventListener('click', () => {
      document.getElementById('settings-how')?.classList.toggle('hidden');
    });
    document.getElementById('settings-sync-list').addEventListener('change', e => this._toggleSeriesSync(e.target));
  }

  _openSettings() {
    // Sync theme button label to current state
    const isDark = document.documentElement.dataset.theme === 'dark';
    const themeBtn = document.getElementById('btn-theme');
    if (themeBtn) {
      themeBtn.innerHTML = isDark ? `${ICONS.sun} Light mode` : `${ICONS.moon} Dark mode`;
      themeBtn.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    }

    const pat = GitHubStore.getPat();
    document.getElementById('settings-pat').value = pat ? '••••••••••••••••' : '';
    document.getElementById('settings-pat').dataset.hasExisting = pat ? 'true' : 'false';
    document.getElementById('settings-pat').type = 'password';
    document.getElementById('btn-settings-toggle-pat').textContent = 'Show token';

    // Status banner (app admin; _refreshGithubSection sets it for everyone else)
    const banner = document.getElementById('sync-status-banner');
    if (pat) {
      const last = GitHubStore.lastSynced();
      const msg = last ? `Connected · Last synced ${last.toLocaleString()}` : 'Connected to GitHub';
      banner.className = 'sync-banner sync-banner-ok';
      banner.innerHTML = `${ICONS.check} ${msg}`;
      banner.classList.remove('hidden');
    } else {
      banner.className = 'sync-banner sync-banner-info';
      banner.innerHTML = `${ICONS.info} Session history is saved locally only on this device`;
      banner.classList.remove('hidden');
    }

    // Last sync time
    const last = GitHubStore.lastSynced();
    document.getElementById('settings-last-sync').textContent = last
      ? `Last synced: ${last.toLocaleString()}` : '';

    // PAT status
    const statusEl = document.getElementById('settings-pat-status');
    statusEl.className = 'pat-status hidden';

    // Migrate row: show if there are local sessions not on GitHub
    // (show whenever we're not using GitHub store, as a convenience)
    const migrateRow = document.getElementById('settings-migrate-row');
    const localSessions = new SessionStore(this.series).all();
    migrateRow.classList.toggle('hidden', !(this.auth.isAdmin() && localSessions.length && !pat));

    document.getElementById('settings-how')?.classList.add('hidden');
    this._refreshGithubSection();
    this._openModal('modal-settings');
  }

  async _savePatSettings() {
    const input = document.getElementById('settings-pat');
    const rawVal = input.value.trim();
    const statusEl = document.getElementById('settings-pat-status');

    // If unchanged placeholder, just close
    if (rawVal === '••••••••••••••••' && input.dataset.hasExisting === 'true') {
      this._closeModal('modal-settings');
      return;
    }

    if (!rawVal) { this._toast('Please enter a token', 'warn'); return; }

    // Test the PAT
    statusEl.className = 'pat-status pat-testing';
    statusEl.textContent = 'Testing token…';
    statusEl.classList.remove('hidden');
    document.getElementById('btn-settings-save').disabled = true;

    try {
      await GitHubStore.testPat(rawVal);
    } catch (err) {
      statusEl.className = 'pat-status pat-error';
      statusEl.innerHTML = `${ICONS.xCircle} ${err.message}`;
      document.getElementById('btn-settings-save').disabled = false;
      return;
    }

    statusEl.className = 'pat-status pat-ok';
    statusEl.innerHTML = `${ICONS.check} Token valid!`;

    // Save PAT and switch to GitHub store
    GitHubStore.setPat(rawVal);
    this._sharePat(rawVal);
    this._useGitHub(rawVal);
    this._updateSyncIndicator('syncing');

    // Initial load from GitHub: merges with this device's sessions and pushes any
    // that weren't there. Don't re-save missing ones here — they were deleted.
    await this.sessions.load();

    // And any bhajans added before there was a token
    this.bhajans.queueAdditions();
    this._uploadBhajans();

    document.getElementById('btn-settings-save').disabled = false;
    this._closeModal('modal-settings');
    if (this.sessions.loadFailed) this._toast('Token saved, but sessions could not be synced yet', 'warn');
    else this._toast('Connected to GitHub — sessions synced!', 'success');
    this._route(); // re-render current view with fresh data
  }

  async _clearPat() {
    if (!await this._confirm(
      'Stop syncing to GitHub?',
      'Sessions will still be stored locally on this device.',
      'Disconnect'
    )) return;
    GitHubStore.clearPat();
    this.sessions = new SessionStore(this.series);
    this._updateSyncIndicator('local');
    this._closeModal('modal-settings');
    this._toast('Disconnected from GitHub');
  }

  // App admin on a device without the token: it's kept in Firebase for them
  async _tryAutoConnectGitHub() {
    if (this.sessions instanceof GitHubStore || !this.auth?.isAdmin()) return;
    const pat = await this.auth.fetchGithubPat();
    if (pat) await this._connectGitHub(pat);
  }

  // App admin: keep a new token in Firebase, and pass it on to every series with sync on
  async _sharePat(pat) {
    try {
      await this.auth.setRemotePat(pat);
      await this._dir.setSync(await this._dir.syncedSeries(), pat);
    } catch (e) {
      console.warn('Token not shared:', e);
      this._toast('The token works here, but could not be shared with your series', 'warn');
    }
  }

  // App admin: which series sync to GitHub
  async _loadSeriesSync() {
    const el = document.getElementById('settings-sync-list');
    try {
      const [list, synced] = await Promise.all([this._dir.names(), this._dir.syncedSeries()]);
      el.innerHTML = list.map(s => `
        <label class="role-row">
          <span class="series-row-name">${escHtml(s.name)}</span>
          <input type="checkbox" class="role-check" data-sync-id="${escHtml(s.id)}" ${synced.includes(s.id) ? 'checked' : ''}>
        </label>`).join('') || '<p class="text-small text-muted">No series yet.</p>';
    } catch {
      el.innerHTML = '<p class="text-small text-muted">Could not load the series.</p>';
    }
  }

  async _toggleSeriesSync(box) {
    const id = box.dataset.syncId, on = box.checked;
    if (!id) return;
    box.disabled = true;
    try {
      const pat = on ? GitHubStore.getPat() || await this.auth.fetchGithubPat() : null;
      if (on && !pat) { box.checked = false; this._toast('Save a token first', 'warn'); return; }
      await this._dir.setSync([id], pat);
    } catch {
      box.checked = !on;
      this._toast('Could not change that. Please try again', 'error');
    } finally { box.disabled = false; }
  }

  // Settings → GitHub Sync. The app admin has the token and the list of series
  // (.app-admin-only); everyone else sees whether their role syncs, and why not.
  _refreshGithubSection() {
    if (!this.series) return;
    const on = this.sessions instanceof GitHubStore;
    if (this.auth.isAdmin()) {
      this._loadSeriesSync();
      if (!on || GitHubStore.getPat()) return; // else: the token kept in Firebase
    }
    const last = GitHubStore.lastSynced();
    const banner = document.getElementById('sync-status-banner');
    banner.className = `sync-banner sync-banner-${on ? 'ok' : 'info'}`;
    banner.innerHTML = on
      ? `${ICONS.check} ${last ? `Synced ${escHtml(last.toLocaleTimeString())}` : 'Connected to GitHub'}`
      : `${ICONS.info} ${escHtml(this._noSyncReason())}`;
  }

  _noSyncReason() {
    if (this.auth?.isAdmin()) return 'Add your GitHub token in Settings to share them.';
    if (!this._roles?.sync) return "GitHub sync isn't on for this series yet. The app admin can turn it on.";
    return this._canSync() ? 'Connecting to GitHub…' : 'To save for everyone, ask an admin of this series to let you save sessions.';
  }

  async _migrateLocalToGitHub() {
    const pat = document.getElementById('settings-pat').value.trim();
    if (!pat || pat === '••••••••••••••••') {
      this._toast('Save your token first', 'warn');
      return;
    }
    // Just trigger save — handled in _savePatSettings
    this._savePatSettings();
  }

  // ─── Auth ─────────────────────────────────────────────────────────────────

  // Warns before an action that will stay on this device because GitHub sync is off.
  // Resolves true to carry on (Continue), false if cancelled (✕, outside, Escape) or
  // when the user goes to set up sync instead.
  _warnNoPat(actionLabel = 'This change') {
    if (this.sessions instanceof GitHubStore) return Promise.resolve(true);
    return new Promise(resolve => {
      const modal = document.getElementById('modal-no-pat-warn');
      document.getElementById('mnopat-message').textContent =
        `${actionLabel} will be saved to this device only, so others won't see it. ${this._noSyncReason()}`;

      let settled = false;
      const settle = (proceed) => {
        if (settled) return;
        settled = true;
        modal.classList.add('hidden');
        resolve(proceed);
      };

      document.getElementById('btn-mnopat-ok').onclick = () => settle(true);
      document.getElementById('mnopat-close').onclick  = () => settle(false);
      modal.onclick = (e) => { if (e.target === modal) settle(false); };
      document.getElementById('btn-mnopat-settings').onclick = () => {
        settle(false);
        this._openSettings();
      };

      modal.classList.remove('hidden');
    });
  }
}

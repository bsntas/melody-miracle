// Series: startup access, the series page, members and roles, requests, creating and switching.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { SessionStore, seriesPath, rawUrl, escHtml } from '../store.js?v=20261229.14';
import { GitHubStore } from '../github-store.js?v=20261229.14';
import { SeriesDirectory, FIRST_SERIES, seriesId, isEmail } from '../series.js?v=20261229.14';
import { setSeriesScope, scoped } from '../session-sync.js?v=20261229.14';
import { ICONS } from './shared.js?v=20261229.14';

export class SeriesPart {
  // ─── Series ───────────────────────────────────────────────────────────────
  // The app shows one series at a time (this.series). Its sessions, singers,
  // funds and device storage are all its own, so switching is a clean reload
  // rather than an attempt to swap everything in place.

  // onAuthStateChanged: fires once at startup, then on sign-in / sign-out
  _onAuthStateChange(user) {
    if (this.series) { // app is open
      if (user?.uid !== this._dir.user.uid) this._leaveApp();
      return;
    }
    if (this._guest) {
      if (this._dir.user) { if (user?.uid !== this._dir.user.uid) this._leaveApp(); return; }
      if (!user) return;
      // Signed in: start over as them, on the same page (or the one they first asked for)
      if (this._wantedHash && location.hash === '#browse') history.replaceState(null, '', this._wantedHash);
      location.reload();
      return;
    }
    this._dir = new SeriesDirectory(user);
    if (!user) { this._openGuest(); return; }
    // Open straight from the last known list; check it in the background
    const cached = this._dir.cached();
    if (cached.length) this._openSeries(cached).then(() => this._refreshMySeries());
    else this._checkAccess();
  }

  async _checkAccess() {
    const dir = this._dir;
    this._showGate('checking');
    try {
      const mine = await this._inTime(dir.mine());
      if (dir !== this._dir || this.series) return;
      if (mine.length) { this._openSeries(mine); return; }
      this._openGuest();
    } catch (e) {
      console.warn('Series check failed:', e);
      if (dir === this._dir) this._showGate('error');
    }
  }

  _inTime(promise, ms = 15000) {
    return Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('Timed out')), ms))]);
  }

  // No series: signed out, or signed in but not added to one yet. Browse and the
  // list of series work; everything that belongs to a series is hidden
  // (.member-only) and out of reach (_route).
  async _openGuest() {
    const { user } = this._dir;
    this._guest = true;
    document.body.classList.add('is-guest');
    document.body.classList.toggle('is-signed-out', !user);
    setSeriesScope('guest');
    this.sessions = new SessionStore(null);
    this._showGate(null);
    await this._start();
    this._showNotice();
    if (!user) return;

    this._userProfile = await this.auth.loadProfile(user.uid) || null;
    this._renderAuthButton(user);
    this._sendWantedRequest();
    this._loadAccountPlaylist(user.uid);
    this.favourites.load(user.uid, () => this._syncFavUI())
      .then(() => this._syncFavUI())
      .catch(e => console.warn('Favourites load failed:', e));
    this._dir.watchAccess(async () => {
      try {
        const mine = await this._dir.mine();
        if (!mine.length) return;
        this._notice(`You've been added to "${mine[0].name}"`);
        history.replaceState(null, '', '#dashboard');
        location.reload();
      } catch (e) { console.warn('Series check failed:', e); }
    });
  }

  async _openSeries(mine) {
    const user = this._dir.user;
    let last = null;
    try { last = localStorage.getItem(`mm-series:${user.uid}`); } catch {}
    this._mySeries = mine;
    // Asked to join this one before signing in, but they're in it already
    const wanted = this._wantedSeries();
    if (mine.some(s => s.id === wanted?.id)) {
      last = wanted.id;
      this._wantedSeries(null);
      try { localStorage.setItem(`mm-series:${user.uid}`, last); } catch {}
    }
    this.series = mine.find(s => s.id === last) || mine[0];

    const { id } = this.series;
    setSeriesScope(id, { adopt: id === FIRST_SERIES.id ? FIRST_SERIES.name : null });
    const read = (key, empty) => { try { return JSON.parse(localStorage.getItem(scoped(key))) || empty; } catch { return empty; } };
    this._bgSessions    = read('mm-bg-sessions', []);
    this.sessions = new SessionStore(this.series);

    this._showGate(null);
    await this._start();

    this._dir.watchRemoved(id, () => {
      // Leaving or deleting shows here before the server has confirmed it
      if (!this._leavingSeries) this._exitSeries(`You're no longer in "${this.series.name}"`);
    });
    this._dir.watchAccess(() => { if (!this._leavingSeries) this._refreshMySeries(); }, () => this._mySeries.map(s => s.id));
    document.body.classList.toggle('is-app-admin', this.auth.isAdmin());
    this._dir.watchName(id, meta => this._onSeriesName(meta));
    this._dir.watchRoles(id, roles => this._onRoles(roles));
    this._dir.watchRequests(id, requests => { this._requests = requests; this._renderRequestBadge(); this._renderSeriesPage(); });
    this._onSignedIn(user).then(() => this._sendWantedRequest());
  }

  _exitSeries(msg) {
    this._dir.forget(this.series.id);
    this._notice(msg);
    history.replaceState(null, '', '#dashboard');
    location.reload();
  }

  // Pick up series this user was added to, or removed from, since the list was saved
  async _refreshMySeries() {
    if (this._refreshingSeries) return;
    this._refreshingSeries = true;
    try {
      const before = new Set(this._mySeries.map(s => s.id));
      const mine = await this._dir.mine();
      if (!mine.some(s => s.id === this.series.id)) { location.reload(); return; }
      this._mySeries = mine;
      const added = mine.filter(s => !before.has(s.id));
      if (added.length) this._toast(`You've been added to "${added[0].name}"`, 'success');
      this._renderSeriesName();
      this._renderSeriesPage();
    } catch { /* offline: carry on with the saved list */ } finally {
      this._refreshingSeries = false;
    }
  }

  // Signed out, or signed in as someone else
  _leaveApp() {
    // The saved playlist stays with the account: drop it from this device
    try { sessionStorage.removeItem('mm-playlist'); } catch {}
    history.replaceState(null, '', '#dashboard');
    location.reload();
  }

  // A toast to show after the reload
  _notice(msg) { try { sessionStorage.setItem('mm-notice', msg); } catch {} }

  _showNotice() {
    try {
      const msg = sessionStorage.getItem('mm-notice');
      sessionStorage.removeItem('mm-notice');
      if (msg) this._toast(msg);
      return !!msg;
    } catch { return false; }
  }

  async _switchSeries(id) {
    const to = this._mySeries.find(s => s.id === id);
    if (!to || id === this.series.id) return;
    if (this.liveState && this.live) this._backgroundSession({ silent: true }); // waits in My Sessions
    this._toast(`Opening "${to.name}"…`);
    await this.sessions.flush?.();
    try { localStorage.setItem(`mm-series:${this._dir.user.uid}`, id); } catch {}
    history.replaceState(null, '', '#dashboard');
    location.reload();
  }

  _renderSeriesName() {
    document.getElementById('series-name').textContent = this.series?.name || 'All series';
  }

  // ── Roles ───────────────────────────────────────────────────────────────────
  // Admins run the series, one cashier runs its funds (series.js). Enforced by
  // the Firebase rules; here it only decides what's shown (.admin-only).

  _amAdmin() { return this.auth.isAdmin() || !!this._roles?.admins[this._dir.user?.uid]; }

  _isCashierEmail(email) { return !!email && email.toLowerCase() === this._roles?.cashier?.toLowerCase(); }

  _onRoles(roles) {
    const me = this._dir.user.uid;
    this._roles = roles;
    // Series from before roles: whoever created it is its first admin
    if (!this._leavingSeries && !Object.keys(roles.admins).length && this.series.createdBy === me) {
      this._dir.setRole(this.series.id, 'admins', me, true).catch(e => console.warn('Could not become admin:', e));
    }
    document.body.classList.toggle('is-series-admin', this._amAdmin());
    this._renderRequestBadge();
    this._renderSeriesPage();
    if (location.hash === '#funds') this._renderFunds();
    this._syncByRole();
  }

  // Connect to GitHub, or stop, as this user's role and the series allow
  _canSync() {
    const me = this._dir.user.uid, r = this._roles;
    return this.auth.isAdmin() || !!(r?.sync && (r.admins[me] || r.editors[me]));
  }

  _syncByRole() {
    if (this.auth.isAdmin()) return; // has their own token (_onSignedIn)
    this._syncJob = (this._syncJob || Promise.resolve()).then(async () => {
      const on = this.sessions instanceof GitHubStore;
      if (this._canSync() === on) return;
      if (on) {
        this.sessions = new SessionStore(this.series);
        this._updateSyncIndicator('local');
        this._toast('You can no longer save to GitHub. Sessions stay on this device', 'warn');
      } else {
        const pat = await this._dir.fetchPat(this.series.id);
        if (!pat) return;
        await this._connectGitHub(pat);
        if (!this._detailEditMode) this._route();
      }
      this._refreshGithubSection();
    }).catch(e => console.warn('GitHub sync by role failed:', e));
  }

  async _connectGitHub(pat) {
    this._useGitHub(pat);
    this._updateSyncIndicator('syncing');
    try { await this.sessions.load(); } catch (e) { console.warn('GitHub sync failed:', e); }
    this._uploadBhajans();
  }

  // How many people are waiting to join, next to the series name in the header
  _renderRequestBadge() {
    const n = this._amAdmin() ? this._requests.length : 0;
    const badge = document.getElementById('series-req-badge');
    badge.textContent = n;
    badge.setAttribute('aria-label', `${n} request${n !== 1 ? 's' : ''} to join`);
    badge.classList.toggle('hidden', !n);
  }

  // ── The gate: the series check failed ──────────────────

  _bindGate() {
    document.getElementById('gate').addEventListener('click', e => {
      const act = e.target.closest('[data-gate]')?.dataset.gate;
      if (act === 'signout') this.auth?.signOut();
      if (act === 'retry')   this._dir ? this._checkAccess() : location.reload();
    });
  }

  _showGate(state) {
    const gate = document.getElementById('gate');
    const loading = document.getElementById('loading-screen');
    gate.classList.toggle('hidden', !state || state === 'checking');
    loading.style.display = !state || state === 'checking' ? '' : 'none';
    if (state === 'checking') document.getElementById('loading-text').textContent = 'Finding your series…';
    if (!state) document.getElementById('loading-text').textContent = 'Loading bhajans…';
    if (!state || state === 'checking') return;

    const signOut = `<button class="btn btn-ghost btn-sm" data-gate="signout">Use another account</button>`;
    document.getElementById('gate-body').innerHTML = {
      error: `
        <h2 class="gate-heading">Couldn't check your series</h2>
        <p class="gate-text">Check your connection and try again.${this.auth?.isAdmin() ? ' If this keeps happening, make sure the rules in firebase-access-rules.json are published.' : ''}</p>
        <button class="btn btn-primary btn-block" data-gate="retry">Try again</button>
        ${this._dir ? signOut : ''}`,
    }[state];
    this._showNotice();
  }

  async _shareMyEmail() {
    const email = this._dir.user.email || '';
    try {
      if (navigator.share) await navigator.share({ text: `Please add me to your series on Melody Miracle: ${email}` });
      else { await navigator.clipboard.writeText(email); this._toast('Email copied', 'success'); }
    } catch { /* closed the share sheet */ }
  }

  // ── Series page (#series): members, adding people, switching, asking to join ─

  _bindSeriesPage() {
    document.getElementById('series-add-form').addEventListener('submit', e => { e.preventDefault(); this._addMember(); });
    document.getElementById('btn-series-rename').addEventListener('click', () => this._openNewSeriesModal({ rename: true }));
    document.getElementById('btn-new-series').addEventListener('click', () => this._openNewSeriesModal());
    document.getElementById('btn-series-leave').addEventListener('click', () => this._leaveSeries());
    document.getElementById('btn-series-delete').addEventListener('click', () => this._deleteSeries());
    document.getElementById('series-people').addEventListener('click', e => {
      const { manageUid, cancelKey } = e.target.closest('button')?.dataset || {};
      if (manageUid) this._openMember(manageUid);
      if (cancelKey) this._cancelInvite(cancelKey);
    });
    document.getElementById('series-requests').addEventListener('click', e => {
      const { acceptUid, declineUid } = e.target.closest('button')?.dataset || {};
      if (acceptUid)  this._acceptRequest(acceptUid, e.target.closest('button'));
      if (declineUid) this._declineRequest(declineUid);
    });
    document.getElementById('series-all').addEventListener('click', e => {
      const btn = e.target.closest('button');
      const { joinId, unjoinId, switchSeries } = btn?.dataset || {};
      if (switchSeries) { this._switchSeries(switchSeries); return; }
      const s = this._allSeries?.find(s => s.id === (joinId || unjoinId));
      if (s) joinId ? this._askToJoin(s, btn) : this._cancelJoin(s, btn);
    });
    document.getElementById('mmember-close').addEventListener('click', () => this._closeMember());
    document.getElementById('modal-member').addEventListener('click', e => {
      if (e.target.id === 'modal-member') { this._closeMember(); return; }
      if (e.target.closest('#btn-mmember-remove')) this._removeMember(this._memberUid);
    });
    document.getElementById('modal-member').addEventListener('change', e => {
      if (e.target.dataset.role) this._setMemberRole(this._memberUid, e.target.dataset.role, e.target);
    });
    document.getElementById('btn-series-share').addEventListener('click', () => this._shareMyEmail());
  }

  _openSeriesPage() {
    this._renderSeriesPage();
    this._listUnsub ||= this._dir.watchList(
      list => {
        this._allSeries = list;
        this._listFailed = false;
        this._renderSeriesList();
        // One of ours isn't listed: adding it at startup failed (offline, rules not published yet)
        if (this._mySeries.some(m => !list.some(s => s.id === m.id))) {
          this._dir.publish(this._mySeries).catch(e => console.warn('Series list not updated:', e));
        }
      },
      () => {
        this._allSeries = null;
        this._listUnsub = null; // refused: try again the next time the page opens
        this._listFailed = true;
        this._renderSeriesList();
      });
    if (!this.series || this._peopleUnsub) return;
    this._peopleUnsub = this._dir.watchPeople(this.series.id,
      people => { this._people = people; this._renderSeriesPage(); },
      () => {
        if (!this._people) document.getElementById('series-people').innerHTML = '<p class="text-muted text-small">Could not load the members.</p>';
      });
  }

  _closeSeriesPage() {
    this._peopleUnsub?.();
    this._peopleUnsub = null;
    this._listUnsub?.();
    this._listUnsub = null;
  }

  // Every series: the ones this user is in open, the rest have a button to ask to
  // join. Their own come from _mySeries, so they show even if the list can't load.
  _renderSeriesList() {
    const mine = this._mySeries;
    const rows = [...mine, ...(this._allSeries || []).filter(s => !mine.some(m => m.id === s.id))]
      .sort((a, b) => a.name.localeCompare(b.name));
    const ask = this.auth?.isAdmin() ? 'Join' : 'Ask to join';
    const note = this._listFailed ? 'Could not load the list of series.'
      : !this._allSeries ? (navigator.onLine ? 'Loading…' : "You're offline. The list needs a connection.")
      : !rows.length ? 'No series yet.' : '';
    document.getElementById('series-all').innerHTML = rows.map(s => {
      const name = `<span class="series-row-name">${escHtml(s.name)}</span>`;
      if (s.id === this.series?.id) return `
      <div class="series-row">
        <span class="series-row-main">${name}<span class="series-row-sub">Open now</span></span>
      </div>`;
      if (mine.some(m => m.id === s.id)) return `
      <button class="series-row series-row-link" data-switch-series="${escHtml(s.id)}">
        <span class="series-row-main">${name}<span class="series-row-sub">You're a member</span></span>
        <span class="series-row-go">Open ${ICONS.chevronRight}</span>
      </button>`;
      return `
      <div class="series-row">
        <span class="series-row-main">${name}${s.requested ? '<span class="series-row-sub">Request sent</span>' : ''}</span>
        ${s.requested
          ? `<button class="btn btn-ghost btn-sm" data-unjoin-id="${escHtml(s.id)}" aria-label="Cancel request to join ${escHtml(s.name)}">Cancel</button>`
          : `<button class="btn btn-outline btn-sm" data-join-id="${escHtml(s.id)}" aria-label="${ask} ${escHtml(s.name)}">${ask}</button>`}
      </div>`;
    }).join('') + (note ? `<p class="text-muted text-small">${note}</p>` : '');
  }

  // The series a signed-out person asked to join: kept while they sign in (the
  // page reloads). Call with a value to set it, null to clear it.
  _wantedSeries(set) {
    try {
      if (set === undefined) return JSON.parse(sessionStorage.getItem('mm-join'));
      if (set) sessionStorage.setItem('mm-join', JSON.stringify(set));
      else sessionStorage.removeItem('mm-join');
    } catch {}
    return null;
  }

  _sendWantedRequest() {
    const s = this._wantedSeries();
    this._wantedSeries(null);
    if (s?.id) this._askToJoin(s);
  }

  async _askToJoin(s, btn) {
    if (!this._dir.user) {
      this._wantedSeries({ id: s.id, name: s.name });
      if (!await this._handleSignIn()) this._wantedSeries(null);
      return;
    }
    if (btn) btn.disabled = true;
    try {
      if (this.auth.isAdmin()) { await this._dir.joinAsAppAdmin(s.id); return; }
      await this._dir.request(s.id, this._userProfile?.singerName);
      this._toast(`Request sent to "${s.name}"`, 'success');
    } catch {
      this._toast('Could not send the request. Please try again', 'error');
      if (btn) btn.disabled = false;
    }
  }

  async _cancelJoin(s, btn) {
    btn.disabled = true;
    try { await this._dir.cancelRequest(s.id); }
    catch { this._toast('Could not cancel. Please try again', 'error'); btn.disabled = false; }
  }

  async _acceptRequest(uid, btn) {
    const r = this._requests.find(r => r.uid === uid);
    if (!r) return;
    if (btn) btn.disabled = true;
    try {
      await this._dir.accept(this.series.id, r);
      this._toast(`${r.name || r.email} added`, 'success');
    } catch {
      this._toast('Could not add them. Please try again', 'error');
      if (btn) btn.disabled = false;
    }
  }

  async _declineRequest(uid) {
    try { await this._dir.cancelRequest(this.series.id, uid); }
    catch { this._toast('Could not decline. Please try again', 'error'); }
  }

  _renderSeriesPage() {
    if (!document.getElementById('view-series').classList.contains('active')) return;
    this._renderSeriesList();
    if (!this.series) {
      document.getElementById('series-title').textContent = 'Series';
      document.getElementById('series-my-email').textContent = this._dir.user?.email || '';
      return;
    }
    const me = this._dir.user.uid;
    document.getElementById('series-title').textContent = this.series.name;


    const label = p => p.name || p.email || 'Member';
    const avatar = p => {
      const hue = this._singerHue(label(p));
      return `<span class="series-avatar" style="background:hsl(${hue},55%,88%);color:hsl(${hue},55%,30%)">${escHtml(label(p)[0].toUpperCase())}</span>`;
    };
    document.getElementById('series-requests-section').classList.toggle('hidden', !this._requests.length);
    document.getElementById('series-requests-count').textContent = this._requests.length;
    document.getElementById('series-requests').innerHTML = this._requests.map(r => `
      <div class="series-row">
        ${avatar(r)}
        <span class="series-row-main">
          <span class="series-row-name">${escHtml(label(r))}</span>
          ${r.email && r.email !== label(r) ? `<span class="series-row-sub">${escHtml(r.email)}</span>` : ''}
        </span>
        <button class="btn btn-ghost btn-sm" data-decline-uid="${escHtml(r.uid)}" aria-label="Decline ${escHtml(label(r))}">Decline</button>
        <button class="btn btn-primary btn-sm" data-accept-uid="${escHtml(r.uid)}" aria-label="Add ${escHtml(label(r))}">Add</button>
      </div>`).join('');

    if (!this._people) return;
    this._renderMember();
    const members = [...this._people.members].sort((a, b) => label(a).localeCompare(label(b)));
    const invited = [...this._people.invited].sort((a, b) => a.email.localeCompare(b.email));
    document.getElementById('series-count').textContent = members.length;
    document.getElementById('btn-series-leave').classList.toggle('hidden', members.length < 2);
    document.getElementById('series-people').innerHTML = members.map(p => `
      <div class="series-row">
        ${avatar(p)}
        <span class="series-row-main">
          <span class="series-row-name">${escHtml(label(p))}${p.uid === me ? ' <span class="series-you">You</span>' : ''}${this._roleBadgesHTML(p)}</span>
          ${p.email && p.email !== label(p) ? `<span class="series-row-sub">${escHtml(p.email)}</span>` : ''}
        </span>
        <button class="btn btn-ghost btn-sm admin-only" data-manage-uid="${escHtml(p.uid)}" aria-label="Manage ${escHtml(label(p))}">Manage</button>
      </div>`).join('') + invited.map(p => `
      <div class="series-row">
        <span class="series-avatar series-avatar-invited">${ICONS.clock}</span>
        <span class="series-row-main">
          <span class="series-row-name">${escHtml(p.email)}</span>
          <span class="series-row-sub">Added · hasn't signed in yet</span>
        </span>
        <button class="btn btn-ghost btn-sm admin-only" data-cancel-key="${escHtml(p.key)}" aria-label="Cancel for ${escHtml(p.email)}">Cancel</button>
      </div>`).join('');
  }

  _roleBadgesHTML(p) {
    const r = this._roles;
    if (!r) return '';
    return [r.admins[p.uid] && 'Admin', this._isCashierEmail(p.email) && 'Cashier']
      .filter(Boolean).map(t => ` <span class="series-role">${t}</span>`).join('');
  }

  // ── Manage a member: roles and removing (admins) ────────────────────────────

  _openMember(uid) {
    this._memberUid = uid;
    this._renderMember();
    if (this._memberUid) this._openModal('modal-member');
  }

  _closeMember() {
    this._memberUid = null;
    this._closeModal('modal-member');
  }

  _renderMember() {
    const p = this._people?.members.find(m => m.uid === this._memberUid);
    if (!p || !this._roles || !this._amAdmin()) { if (this._memberUid) this._closeMember(); return; }
    const { admins, editors, sync } = this._roles;
    const isAdmin = !!admins[p.uid];
    document.getElementById('mmember-name').textContent = p.name || p.email || 'Member';
    document.getElementById('mmember-email').textContent = p.email || '';
    const row = (role, on, title, hint, disabled = false) => `
      <label class="role-row">
        <span class="series-row-main"><span class="series-row-name">${title}</span><span class="series-row-sub">${hint}</span></span>
        <input type="checkbox" class="role-check" data-role="${role}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
      </label>`;
    document.getElementById('mmember-roles').innerHTML =
      row('admins', isAdmin, 'Admin', 'Adds and removes people, and chooses admins and the cashier.')
      + row('cashier', this._isCashierEmail(p.email), 'Cashier', 'Records payments and approves receipts. One person at a time.', !p.email)
      + row('editors', isAdmin || !!editors[p.uid], 'Can save sessions', !sync
        ? 'Works once the app admin turns on GitHub sync for this series.'
        : isAdmin ? 'Admins always can.' : 'Their sessions and bhajan edits are saved to GitHub for everyone.', isAdmin);
    document.getElementById('btn-mmember-remove').classList.toggle('hidden', p.uid === this._dir.user.uid);
  }

  // A series keeps at least one admin, or nobody could run it
  _isLastAdmin(uid) {
    const { admins } = this._roles || { admins: {} };
    return !!admins[uid] && !this._people?.members.some(m => m.uid !== uid && admins[m.uid]);
  }

  async _setMemberRole(uid, role, box) {
    const p = this._people?.members.find(m => m.uid === uid);
    if (!p) return;
    const on = box.checked, { id } = this.series;
    const name = p.name || p.email || 'They';
    if (role === 'admins' && !on && this._isLastAdmin(uid)) {
      box.checked = true;
      this._toast('Make someone else an admin first', 'warn');
      return;
    }
    if (role === 'cashier' && on && this._roles.cashier) {
      const now = this._people.members.find(m => this._isCashierEmail(m.email));
      if (!await this._confirm('Change cashier?',
        `${name} takes over the funds from ${now?.name || this._roles.cashier}, who can then only view them.`, 'Change')) { box.checked = false; return; }
    }
    box.disabled = true;
    try {
      if (role === 'cashier') await this._dir.setCashier(id, on ? p.email : null);
      else await this._dir.setRole(id, role, uid, on);
    } catch {
      this._toast('Could not change that. Please try again', 'error');
    }
    this._renderMember();
  }

  async _addMember() {
    const input = document.getElementById('series-add-email');
    const email = input.value.trim().toLowerCase();
    if (!isEmail(email)) { this._toast('Enter their Google email', 'warn'); return; }
    if (this._people?.members.some(p => p.email?.toLowerCase() === email)) { this._toast('They\'re already in this series', 'warn'); return; }
    const asked = this._requests.find(r => r.email?.toLowerCase() === email);
    if (asked) { input.value = ''; this._acceptRequest(asked.uid); return; }
    const btn = document.getElementById('btn-series-add');
    btn.disabled = true;
    try {
      await this._dir.add(this.series, email);
      input.value = '';
      this._toast(`${email} can now sign in to this series`, 'success');
    } catch (e) {
      this._toast('Could not add them. Please try again', 'error');
    } finally { btn.disabled = false; }
  }

  async _removeMember(uid) {
    const p = this._people?.members.find(m => m.uid === uid);
    if (!p) return;
    if (this._isLastAdmin(uid)) { this._toast('Make someone else an admin first', 'warn'); return; }
    const name = p.name || p.email || 'this person';
    if (!await this._confirm(`Remove ${name}?`,
      `They won't be able to open "${this.series.name}" until an admin adds them again. Their past bhajans stay in the history.`,
      'Remove', { danger: true })) return;
    try { await this._dir.remove(this.series.id, uid, { isCashier: this._isCashierEmail(p.email) }); this._toast(`${name} removed`); }
    catch { this._toast('Could not remove them. Please try again', 'error'); }
  }

  async _cancelInvite(key) {
    try { await this._dir.cancelInvite(this.series.id, key); }
    catch { this._toast('Could not cancel. Please try again', 'error'); }
  }

  async _leaveSeries() {
    if (this._isLastAdmin(this._dir.user.uid)) { this._toast('Make someone else an admin first', 'warn'); return; }
    if (!await this._confirm(`Leave "${this.series.name}"?`,
      'You\'ll need an admin of the series to add you back.', 'Leave', { danger: true })) return;
    await this.sessions.flush?.();
    this._leavingSeries = true;
    try {
      await this._dir.remove(this.series.id, this._dir.user.uid, { isCashier: this._isCashierEmail(this._dir.user.email) });
      this._exitSeries(`You left "${this.series.name}"`);
    } catch {
      this._leavingSeries = false;
      this._toast('Could not leave. Please try again', 'error');
    }
  }

  // The series was renamed, here or by another admin. The stores hold the same object.
  _onSeriesName({ name, file }) {
    if (name === this.series.name && file === (this.series.file || null)) return;
    Object.assign(this.series, { name, file });
    this._mySeries = this._mySeries.map(s => (s.id === this.series.id ? { ...s, name, file } : s));
    this._dir._cache(this._mySeries);
    this._renderSeriesName();
    this._renderSeriesPage();
  }

  // One dialog for both: a new series, or a new name for this one (admins)
  _openNewSeriesModal({ rename = false } = {}) {
    this._renamingSeries = rename;
    document.getElementById('mnewseries-title').textContent = rename ? 'Rename Series' : 'New Series';
    document.getElementById('btn-mnewseries-create').textContent = rename ? 'Save' : 'Create';
    document.getElementById('mnewseries-hint').textContent = rename
      ? 'Everyone sees the new name. Sessions, members and funds stay as they are.'
      : "A separate space with its own members, sessions and funds. You'll be its admin.";
    document.getElementById('mnewseries-name').value = rename ? this.series.name : '';
    this._openModal('modal-new-series');
    setTimeout(() => document.getElementById('mnewseries-name').focus(), 100);
  }

  async _submitNewSeries() {
    const name = document.getElementById('mnewseries-name').value.trim().replace(/\s+/g, ' ');
    const id = seriesId(name);
    if (!name) { this._toast('Please enter a series name', 'error'); return; }
    if (!id) { this._toast('Use at least one English letter or number in the name', 'error'); return; }
    const btn = document.getElementById('btn-mnewseries-create');
    btn.disabled = true;
    // Two series mustn't look the same in the list; ids alone don't prevent it after a rename
    const others = await this._inTime(this._dir.names()).catch(() => null);
    if (!others) { btn.disabled = false; this._toast('Check your connection and try again', 'error'); return; }
    if (others.some(s => !(this._renamingSeries && s.id === this.series.id) && seriesId(s.name) === id)) {
      btn.disabled = false;
      this._toast('That name is already taken. Try another', 'error');
      return;
    }
    if (this._renamingSeries) {
      try {
        if (name !== this.series.name) await this._dir.renameSeries(this.series, name);
        this._closeModal('modal-new-series');
        this._toast('Series renamed', 'success');
      } catch {
        this._toast('Could not rename the series. Please try again', 'error');
      } finally { btn.disabled = false; }
      return;
    }
    this._leavingSeries = true; // about to switch: not an "added to" to announce
    try {
      const series = await this._dir.create(name);
      this._closeModal('modal-new-series');
      this._mySeries = [...this._mySeries, series];
      this._dir._cache(this._mySeries);
      this._switchSeries(id);
    } catch (e) {
      this._leavingSeries = false;
      const taken = /permission.?denied/i.test(`${e.code} ${e.message}`);
      this._toast(taken ? 'That name is already taken. Try another' : 'Could not create the series. Please try again', 'error');
    } finally { btn.disabled = false; }
  }

  // Admins only
  async _deleteSeries() {
    const { id, name } = this.series;
    const synced = this.sessions instanceof GitHubStore;
    if (!synced) {
      // Without sync the history file, if there is one, can't be deleted from here
      const res = await fetch(rawUrl(seriesPath(this.series)), { cache: 'no-store' }).catch(() => null);
      if (res?.status !== 404) {
        if (!res?.ok) { this._toast('Could not check its history on GitHub. Try again when you are online', 'warn'); return; }
        this._toast('Its history is on GitHub. Ask the app admin to turn on sync first, so that is deleted too', 'warn');
        return;
      }
    }
    const n = this.sessions.all().length;
    if (!await this._confirm(`Delete "${name}"?`,
      `Its ${n} session${n !== 1 ? 's' : ''}, members and funds are deleted for everyone. This cannot be undone.`,
      'Delete series', { danger: true })) return;
    this._leavingSeries = true;
    try {
      if (synced) await this.sessions.deleteAll();
      await this._dir.destroy(id);
      this._exitSeries(`"${name}" deleted`);
    } catch (e) {
      this._leavingSeries = false;
      this._toast(`Could not delete the series: ${e.message}`, 'error');
    }
  }

  _bindNewSeries() {
    // New Series modal
    document.getElementById('mnewseries-close')?.addEventListener('click', () => this._closeModal('modal-new-series'));
    document.getElementById('btn-mnewseries-cancel')?.addEventListener('click', () => this._closeModal('modal-new-series'));
    document.getElementById('btn-mnewseries-create')?.addEventListener('click', () => this._submitNewSeries());
    document.getElementById('mnewseries-name')?.addEventListener('keydown', e => { if (e.key === 'Enter') this._submitNewSeries(); });
    document.getElementById('modal-new-series')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-new-series')) this._closeModal('modal-new-series');
    });
  }

  // A session's id and Firebase room: one per series per date
  _roomCode(date) { return `${this.series.id}-${date}`; }
}

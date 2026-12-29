// Signing in, the account menu, the singer name and favourites.
// Part of App (js/app.js): `this` is the app, shared with every other part.

import { escHtml } from '../store.js?v=20261229.10';
import { AuthManager } from '../auth.js?v=20261229.10';
import { ICONS } from './shared.js?v=20261229.10';

export class AccountPart {
  _bindOnboarding() {
    const skip = () => {
      this._closeModal('modal-onboarding');
      try { localStorage.setItem(`mm-name-skipped:${this.auth?.currentUser?.uid}`, '1'); } catch {}
    };
    document.getElementById('monboard-close')?.addEventListener('click', skip);
    document.getElementById('modal-onboarding')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-onboarding')) skip();
    });
    document.getElementById('btn-onboard-save')?.addEventListener('click', () => this._submitOnboarding());
    document.getElementById('btn-onboard-skip')?.addEventListener('click', () => {
      skip();
      this._toast('You can set your singer name anytime from the account menu');
    });
    document.getElementById('onboard-singer-new')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') this._submitOnboarding();
    });
    // "Set singer name" from the auth dropdown
    document.getElementById('btn-set-singer-name')?.addEventListener('click', () => {
      document.getElementById('auth-dropdown')?.classList.add('hidden');
      if (this.auth?.currentUser) this._openOnboardingModal();
    });
  }

  _openOnboardingModal() {
    const allSingers = this.sessions.topSingersFrom(200).map(s => s.name).sort();
    const select = document.getElementById('onboard-singer-select');
    if (select) {
      select.innerHTML = `<option value="">— Pick from existing singers —</option>` +
        allSingers.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('');
      if (this._userProfile?.singerName) select.value = this._userProfile.singerName;
      else select.value = '';
    }
    const textInp = document.getElementById('onboard-singer-new');
    if (textInp) textInp.value = '';

    this._openModal('modal-onboarding');
    setTimeout(() => select?.focus(), 100);
  }

  async _submitOnboarding() {
    const user = this.auth?.currentUser;
    if (!user) return;
    const select   = document.getElementById('onboard-singer-select');
    const textInp  = document.getElementById('onboard-singer-new');
    const singerName = (textInp?.value.trim() || select?.value || '').trim();
    if (!singerName) { this._toast('Please enter or select a name', 'warn'); return; }
    const profile = {
      singerName,
      displayName: user.displayName || '',
      email:       user.email       || '',
      photoURL:    user.photoURL    || '',
      updatedAt:   Date.now(),
    };
    try {
      await this.auth.saveProfile(user.uid, profile);
      this._userProfile = profile;
      this._closeModal('modal-onboarding');
      this._renderAuthButton(user);
      this._dir.rename(this.series.id, singerName).catch(() => {});
      this._route();
      this._toast(`Singer name set to "${singerName}"`, 'success');
    } catch {
      this._toast('Could not save — please try again', 'error');
    }
  }

  _initAuth() {
    try {
      this.auth = new AuthManager(user => this._onAuthStateChange(user));
      this._bindAuth();
    } catch (e) {
      console.warn('Auth init failed:', e);
      this._showGate('error');
    }
  }

  _bindAuth() {
    document.getElementById('btn-sign-in')?.addEventListener('click', () => this._handleSignIn());
    document.getElementById('btn-auth')?.addEventListener('click', () => {
      document.getElementById('auth-dropdown')?.classList.toggle('hidden');
    });

    document.getElementById('btn-sign-out')?.addEventListener('click', async () => {
      document.getElementById('auth-dropdown')?.classList.add('hidden');
      await this.sessions?.flush?.();
      await this.auth?.signOut(); // _onAuthStateChange restarts signed out
    });

    document.getElementById('auth-favourites-link')?.addEventListener('click', e => {
      e.preventDefault();
      document.getElementById('auth-dropdown')?.classList.add('hidden');
      this._pendingBrowseFilter = 'favourites';
      if (location.hash.startsWith('#browse')) {
        this._renderBrowse();
      } else {
        window.location.hash = '#browse';
      }
    });

    document.addEventListener('click', e => {
      if (!e.target.closest('#btn-auth') && !e.target.closest('#auth-dropdown')) {
        document.getElementById('auth-dropdown')?.classList.add('hidden');
      }
    });
  }

  // Resolves true once signed in (_onAuthStateChange takes it from there)
  async _handleSignIn() {
    try {
      // For the welcome in _onSignedIn(): opening the series may reload the page
      try { sessionStorage.setItem('mm-signed-in', '1'); } catch {}
      await this.auth?.signIn();
      return true;
    } catch (e) {
      try { sessionStorage.removeItem('mm-signed-in'); } catch {}
      if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
        this._toast('Sign-in failed. Please try again.', 'error');
      }
      return false;
    }
  }

  // Profile, favourites and GitHub sync, once a series is open
  async _onSignedIn(user) {
    const profile = await this.auth.loadProfile(user.uid); // undefined: couldn't be read
    this._userProfile = profile || null;
    this._renderAuthButton(user);
    // Asked once: skipping it counts as an answer (it's in the account menu)
    if (profile !== undefined && !profile?.singerName && !localStorage.getItem(`mm-name-skipped:${user.uid}`)) this._openOnboardingModal();
    this._loadAccountPlaylist(user.uid);
    try {
      await this.favourites.load(user.uid, () => this._syncFavUI());
      this._syncFavUI();
      const name = this._userProfile?.singerName || user.displayName || user.email;
      // Only after signing in, not each time the app opens
      let signedIn = false;
      try { signedIn = !!sessionStorage.getItem('mm-signed-in'); sessionStorage.removeItem('mm-signed-in'); } catch {}
      if (!this._showNotice() && signedIn) this._toast(`Welcome, ${name}!`, 'success');
    } catch (e) {
      console.warn('Favourites load failed:', e);
    }
    await this._tryAutoConnectGitHub();
    this._route(); // re-render to apply personalization (greeting, browse filter, etc.)
  }

  _syncFavUI() {
    // Update fav button if bhajan modal is open
    const addBtn = document.getElementById('mbhajan-add-to-session');
    if (addBtn?.dataset.bhajanId && !document.getElementById('modal-bhajan').classList.contains('hidden')) {
      this._updateFavButton(addBtn.dataset.bhajanId);
    }
    // Refresh browse if currently visible (updates "My Favourites" option and filter results)
    if (document.getElementById('view-browse')?.classList.contains('active')) {
      this._renderBrowse();
    }
  }

  _renderAuthButton(user) {
    const btn      = document.getElementById('btn-auth');
    const avatarEl = document.getElementById('auth-avatar');
    if (!btn || !avatarEl) return;

    const profileLink    = document.getElementById('auth-profile-link');
    const favouritesLink = document.getElementById('auth-favourites-link');
    const setSingerBtn   = document.getElementById('btn-set-singer-name');

    if (user) {
      const singerName = this._userProfile?.singerName;
      avatarEl.className = 'auth-avatar auth-avatar-signed-in';
      btn.title = singerName || user.displayName || user.email || 'Account';
      if (user.photoURL) {
        const img = document.createElement('img');
        img.src = user.photoURL;
        img.alt = singerName || user.displayName || '';
        img.referrerPolicy = 'no-referrer';
        avatarEl.replaceChildren(img);
      } else {
        const initial = (singerName || user.displayName || user.email || '?')[0].toUpperCase();
        avatarEl.textContent = initial;
      }

      const nameEl  = document.getElementById('auth-user-name');
      const emailEl = document.getElementById('auth-user-email');
      if (nameEl)  nameEl.textContent  = singerName ? `${singerName}` : (user.displayName || '');
      if (emailEl) emailEl.textContent = user.email || '';

      if (profileLink) {
        if (singerName) {
          profileLink.href = `#singer/${encodeURIComponent(singerName)}`;
          profileLink.textContent = `My Profile (${singerName})`;
          profileLink.classList.remove('hidden');
          profileLink.onclick = () => document.getElementById('auth-dropdown')?.classList.add('hidden');
        } else {
          profileLink.classList.add('hidden');
        }
      }
      if (setSingerBtn) {
        setSingerBtn.textContent = singerName ? 'Change singer name' : 'Set singer name';
      }
      favouritesLink?.classList.remove('hidden');
    } else {
      avatarEl.replaceChildren();
      avatarEl.innerHTML = ICONS.person;
      avatarEl.className = 'auth-avatar';
      btn.title = 'Sign in with Google';
      profileLink?.classList.add('hidden');
      favouritesLink?.classList.add('hidden');
      if (setSingerBtn) setSingerBtn.textContent = 'Set singer name';
    }
  }

  // ─── Favourites ───────────────────────────────────────────────────────────

  async _toggleBhajanFavourite(bhajanId) {
    if (!this.auth?.currentUser) { this._toast('Sign in to keep favourites', 'warn'); return; }
    try {
      const added = await this.favourites.toggle(bhajanId);
      this._updateFavButton(bhajanId);
      this._updateFavMark(bhajanId, added);
      this._toast(added ? 'Added to favourites' : 'Removed from favourites', added ? 'success' : '');
    } catch {
      this._toast('Could not update favourites', 'error');
    }
  }

  _updateFavButton(bhajanId) {
    const btn = document.getElementById('mbhajan-fav');
    if (!btn) return;
    const active = !!(this.auth?.currentUser && this.favourites.isFavourite(bhajanId));
    btn.innerHTML = active ? ICONS.heartFilled : ICONS.heart;
    btn.classList.toggle('fav-active', active);
    btn.title = active ? 'Remove from favourites' : 'Add to favourites';
  }

  _updateFavMark(bhajanId, isFav) {
    document.querySelectorAll(`.bhajan-item[data-id="${CSS.escape(bhajanId)}"] .bhajan-item-title`).forEach(titleEl => {
      let mark = titleEl.querySelector('.bhajan-fav-mark');
      if (isFav && !mark) {
        mark = document.createElement('span');
        mark.className = 'bhajan-fav-mark';
        mark.innerHTML = ICONS.heartSm;
        titleEl.appendChild(mark);
      } else if (!isFav && mark) {
        mark.remove();
      }
    });
  }
}

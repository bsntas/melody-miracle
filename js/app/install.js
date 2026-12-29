// The "Install app" prompt.
// Part of App (js/app.js): `this` is the app, shared with every other part.

export class InstallPart {
  _initInstallPrompt() {
    // Never show if already running as installed PWA
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
    if (isStandalone) return;

    // Don't show if dismissed within the last 14 days
    try {
      const ts = localStorage.getItem('mm-install-dismissed');
      if (ts && Date.now() - parseInt(ts, 10) < 14 * 24 * 60 * 60 * 1000) return;
    } catch { /* ignore */ }

    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

    if (isIOS && isSafari) {
      // iOS Safari: no beforeinstallprompt — show manual instructions after a delay
      setTimeout(() => this._showInstallPrompt('ios'), 4000);
      return;
    }

    // Chrome/Edge/Android: capture the browser's deferred install prompt
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      this._installDeferredPrompt = e;
      setTimeout(() => this._showInstallPrompt('native'), 3000);
    });

    window.addEventListener('appinstalled', () => this._dismissInstallPrompt());
  }

  _showInstallPrompt(mode) {
    const banner = document.getElementById('install-prompt');
    if (!banner) return;

    if (mode === 'ios') {
      document.getElementById('install-prompt-desc')?.classList.add('hidden');
      document.getElementById('install-prompt-ios')?.classList.remove('hidden');
      const btn = document.getElementById('btn-install-app');
      if (btn) btn.classList.add('hidden');
    }

    banner.classList.remove('hidden');

    document.getElementById('btn-install-app')?.addEventListener('click', async () => {
      this._dismissInstallPrompt();
      if (this._installDeferredPrompt) {
        this._installDeferredPrompt.prompt();
        await this._installDeferredPrompt.userChoice;
        this._installDeferredPrompt = null;
      }
    }, { once: true });

    document.getElementById('btn-install-dismiss')?.addEventListener('click', () => {
      this._dismissInstallPrompt();
      try { localStorage.setItem('mm-install-dismissed', String(Date.now())); } catch { /* ignore */ }
    }, { once: true });
  }

  _dismissInstallPrompt() {
    document.getElementById('install-prompt')?.classList.add('hidden');
  }
}

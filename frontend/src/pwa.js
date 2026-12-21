let deferredPrompt = null;
const listeners = new Set();

export function initPWA() {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    listeners.forEach((fn) => fn(true));
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    try {
      localStorage.setItem('artipro_pwa_installed', '1');
    } catch { /* ignore */ }
    listeners.forEach((fn) => fn(false));
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        // Cherche immédiatement une nouvelle version (sw.js changé à chaque déploiement).
        reg.update().catch(() => {});
        // Quand le nouveau service worker prend le contrôle, on recharge une
        // seule fois pour servir la nouvelle version (pas au premier passage).
        let dejaControle = Boolean(navigator.serviceWorker.controller);
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!dejaControle) { dejaControle = true; return; }
          window.location.reload();
        });
      } catch { /* PWA indisponible : l'app marche quand même */ }
    });
  }
}

export function getInstallPrompt() {
  return deferredPrompt;
}

export function clearInstallPrompt() {
  deferredPrompt = null;
  listeners.forEach((fn) => fn(false));
}

export function subscribeInstallPrompt(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function isStandaloneMode() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

export function isIOS() {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

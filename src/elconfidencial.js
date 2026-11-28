/**
 * Desbloqueo del muro de pago de El Confidencial.
 *
 * El HTML sirve dos versiones del cuerpo: `#news-body-cc` con el artículo
 * completo y `.news-body-summary` con un resumen. La plantilla oculta cualquiera
 * de las dos con la clase `newsType__content--closed`, y el muro solo alterna
 * esa clase y rellena la caja `EC_payWallDynamic`.
 *
 * La extensión devuelve el cuerpo a su estado de suscriptor: quita las clases
 * `--closed` del completo, cierra el resumen y oculta la caja y la barra
 * premium. No hace falta ninguna petición de red.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const HOST = location.hostname.replace(/^www\./, '');
  const DISABLED_KEY = 'disabledHosts';
  const WATCH_TIMEOUT_MS = 30000;

  let enabled = false;
  let watched = null;
  let documentObserver = null;
  let articleObserver = null;
  let watchTimeout = 0;
  let pendingFrame = 0;
  let lastHref = navKey();
  let lastIdleHref = '';
  let lastCountedHref = '';
  let paywallSeen = false;

  function navKey() {
    return location.pathname + location.search;
  }

  const isVisible = (el) => {
    const style = getComputedStyle(el);
    return style.display !== 'none' && el.getBoundingClientRect().height > 0;
  };

  const hideBoxes = () => {
    document.querySelectorAll('.EC_payWallDynamic, [class*="premiumBar"]').forEach((el) => {
      el.setAttribute('data-ee-hidden', '1');
    });
  };

  /** Abre el cuerpo completo y cierra el resumen. */
  const unlock = () => {
    if (!enabled || !document.body) return;

    const full = document.getElementById('news-body-cc');
    if (!full) {
      reportIdle();
      return;
    }

    const box = document.querySelector('.EC_payWallDynamic');
    if (full.classList.contains('newsType__content--closed') ||
      [...full.classList].some((name) => name.endsWith('--closed')) ||
      (box && isVisible(box))) {
      paywallSeen = true;
    }

    [...full.classList]
      .filter((name) => name.endsWith('--closed'))
      .forEach((name) => full.classList.remove(name));
    full.removeAttribute('hidden');

    document.querySelectorAll('.news-body-summary').forEach((summary) => {
      summary.classList.add('newsType__content--closed');
      summary.setAttribute('data-ee-hidden', '1');
    });

    hideBoxes();
    document.documentElement.dataset.eeUnlocker = 'on';

    if (paywallSeen) reportUnlock();
  };

  const scheduleUnlock = () => {
    if (pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = 0;
      unlock();
    });
  };

  const stopWatching = () => {
    articleObserver?.disconnect();
    articleObserver = null;
    clearTimeout(watchTimeout);
    watchTimeout = 0;
  };

  /** Vigila el contenedor del artículo. */
  const watchArticle = () => {
    const container = document.querySelector('.articleContainer');
    if (container && container === watched) return;

    if (container) {
      stopWatching();
      documentObserver?.disconnect();
      documentObserver = null;
      watched = container;
      articleObserver = new MutationObserver(scheduleUnlock);
      articleObserver.observe(container, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['class'],
      });
      scheduleUnlock();
      return;
    }

    if (!documentObserver) {
      const observer = new MutationObserver(scheduleUnlock);
      documentObserver = observer;
      observer.observe(document.documentElement, { childList: true, subtree: true });
      watchTimeout = window.setTimeout(() => {
        if (documentObserver !== observer) return;
        observer.disconnect();
        documentObserver = null;
      }, WATCH_TIMEOUT_MS);
    }
  };

  const watchNavigation = () => {
    window.setInterval(() => {
      const current = navKey();
      const detached = watched !== null && !watched.isConnected;
      if (current === lastHref && !detached) {
        if (!watched && !documentObserver) watchArticle();
        return;
      }

      lastHref = current;
      stopWatching();
      documentObserver?.disconnect();
      documentObserver = null;
      watched = null;
      paywallSeen = false;
      lastIdleHref = '';
      lastCountedHref = '';
      watchArticle();
      unlock();
    }, 1000);
  };

  const showToast = () => {
    if (document.visibilityState !== 'visible' || document.getElementById('ee-unlocker-toast')) return;

    const toast = document.createElement('div');
    toast.id = 'ee-unlocker-toast';
    toast.setAttribute('role', 'status');
    toast.textContent = 'Artículo desbloqueado';
    document.body.appendChild(toast);
    window.setTimeout(() => toast.remove(), 2800);
  };

  const reportIdle = () => {
    if (lastIdleHref === navKey()) return;
    lastIdleHref = navKey();
    chrome.runtime.sendMessage({ type: 'idle' }).catch(() => {});
  };

  const reportUnlock = async () => {
    const key = navKey();
    if (!paywallSeen || lastCountedHref === key) return;
    lastCountedHref = key;

    try {
      await chrome.runtime.sendMessage({
        type: 'unlocked',
        host: HOST,
        url: location.href.split('#')[0],
      });
      showToast();
    } catch {
      lastCountedHref = '';
    }
  };

  const mount = () => {
    document.documentElement.dataset.eeUnlocker = 'on';
    watchArticle();
    unlock();

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        unlock();
        scheduleUnlock();
      }, { once: true });
    }
    window.addEventListener('load', scheduleUnlock);
    window.addEventListener('pageshow', scheduleUnlock);
    watchNavigation();
  };

  const start = async () => {
    const stored = await chrome.storage.local.get(DISABLED_KEY);
    const disabled = Array.isArray(stored[DISABLED_KEY]) ? stored[DISABLED_KEY] : [];
    if (disabled.includes(HOST)) return;

    enabled = true;
    mount();

    try {
      await chrome.runtime.sendMessage({ type: 'active', host: HOST });
    } catch {
      /* Sin service worker no hay distintivo. */
    }
  };

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'status') return;
    sendResponse({
      enabled,
      host: HOST,
      article: Boolean(document.getElementById('news-body-cc')),
      paywall: paywallSeen,
      source: paywallSeen ? 'dom' : null,
      paragraphs: document.querySelectorAll('#news-body-cc p').length,
    });
  });

  start().catch(() => {
    enabled = true;
    mount();
  });
})();

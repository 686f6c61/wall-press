/**
 * Desbloqueo para medios cuyo muro es de presentación o no está activo.
 *
 * El Debate publica gratis (`isAccessibleForFree: true`) y Eldiario alterna el
 * cuerpo con clases de cierre sobre `.c-content`; en ambos casos el texto
 * completo está en el HTML. Este script se parametriza por host: si no hay
 * regla de contenido, solo mantiene el interruptor y no toca nada.
 *
 * Las reglas son deliberadamente estrechas: una clase de cierre en el
 * contenedor, un `hidden` y cajas de suscripción. Nunca se reescribe el cuerpo
 * ni se hacen peticiones.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const HOST = location.hostname.replace(/^www\./, '');
  const DISABLED_KEY = 'disabledHosts';
  const WATCH_TIMEOUT_MS = 30000;

  /**
   * Reglas por host.
   * - `content`: selector del contenedor del artículo (null si es gratis).
   * - `closedClasses`: fragmentos de clase que cierran el contenido.
   * - `boxes`: selectores de cajas de suscripción.
   */
  const RULES = {
    'eldebate.com': { content: null },
    'huffingtonpost.es': { content: null },
    'larazon.es': { content: null },
    'libertaddigital.com': { content: null },
    'okdiario.com': { content: null },
    'theobjective.com': { content: null },
    'vozpopuli.com': { content: null },
    'marca.com': { content: null },
    'relevo.com': { content: null },
    'semana.es': { content: null },
    'lecturas.com': { content: null },
    'sport.es': { content: null },
    'estadiodeportivo.com': { content: null },
    'muyinteresante.es': { content: null },
    'computerhoy.20minutos.es': { content: null },
    'xataka.com': { content: null },
    'directoalpaladar.com': { content: null },
    'vitonica.com': { content: null },
    'jotdown.es': { content: null },
    'letraslibres.com': { content: null },
    'zendalibros.com': { content: null },
    'elindependiente.com': { content: null },
    'infolibre.es': { content: null },
    'ctxt.es': { content: null },
    'elplural.com': { content: null },
    'publico.es': {
      content: 'article',
      closedClasses: ['line-clamp', 'is-closed'],
      boxes: '[id*="paywall"], [class*="paywall"]',
    },
    'eldiario.es': {
      content: '.c-content',
      closedClasses: ['--closed', 'paywall', 'is-closed'],
      boxes: '[class*="paywall"], [data-paywall]',
    },
  };

  const RULE = Object.entries(RULES)
    .find(([host]) => HOST === host || HOST.endsWith(`.${host}`))?.[1];
  if (!RULE) return;

  let enabled = false;
  let observedRoot = null;
  let documentObserver = null;
  let rootObserver = null;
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

  /** Quita el cierre del contenedor y oculta las cajas de suscripción. */
  const unlock = () => {
    if (!enabled || !document.body) return;

    document.documentElement.dataset.eeUnlocker = 'on';

    if (!RULE.content) return;

    const root = document.querySelector(RULE.content);
    if (!root) {
      reportIdle();
      return;
    }

    const closing = [...root.classList]
      .filter((name) => RULE.closedClasses.some((fragment) => name.includes(fragment)));
    if (closing.length || root.hidden) paywallSeen = true;

    closing.forEach((name) => root.classList.remove(name));
    root.removeAttribute('hidden');
    if (root.style.maxHeight) root.style.maxHeight = 'none';

    document.querySelectorAll(RULE.boxes).forEach((box) => {
      if (box === root || box.contains(root)) return;
      if (isVisible(box)) paywallSeen = true;
      box.setAttribute('data-ee-hidden', '1');
    });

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
    rootObserver?.disconnect();
    rootObserver = null;
    clearTimeout(watchTimeout);
    watchTimeout = 0;
  };

  const watchRoot = () => {
    if (!RULE.content) return;

    const root = document.querySelector(RULE.content);
    if (root && root === observedRoot) return;

    if (root) {
      stopWatching();
      documentObserver?.disconnect();
      documentObserver = null;
      observedRoot = root;
      rootObserver = new MutationObserver(scheduleUnlock);
      rootObserver.observe(root, {
        attributes: true,
        attributeFilter: ['class', 'hidden', 'style'],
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
      const detached = observedRoot !== null && !observedRoot.isConnected;
      if (current === lastHref && !detached) {
        if (RULE.content && !observedRoot && !documentObserver) watchRoot();
        return;
      }

      lastHref = current;
      stopWatching();
      documentObserver?.disconnect();
      documentObserver = null;
      observedRoot = null;
      paywallSeen = false;
      lastIdleHref = '';
      lastCountedHref = '';
      watchRoot();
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
    watchRoot();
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
    const root = RULE.content ? document.querySelector(RULE.content) : null;
    sendResponse({
      enabled,
      host: HOST,
      article: RULE.content ? Boolean(root) : null,
      paywall: paywallSeen,
      source: paywallSeen ? 'dom' : null,
      paragraphs: root ? root.querySelectorAll('p').length : 0,
    });
  });

  start().catch(() => {
    enabled = true;
    mount();
  });
})();

/**
 * Desbloqueo del muro de pago de El País.
 *
 * El País publica el `articleBody` completo en el JSON-LD de la propia página
 * aunque el cliente tape el cuerpo con su script de paywall. La extensión usa
 * ese texto como fuente, sin peticiones adicionales: si el cuerpo visible es
 * más corto que el JSON-LD, lo repone troceado en párrafos.
 *
 * También retira las clases y alturas de bloqueo del contenedor y oculta las
 * cajas de suscripción. Los nodos se crean con `textContent`, sin inyectar
 * HTML del medio.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const HOST = location.hostname.replace(/^www\./, '');
  const DISABLED_KEY = 'disabledHosts';
  const WATCH_TIMEOUT_MS = 30000;
  /** Selector del cuerpo por host (El País y As comparten plataforma). */
  const RULES = {
    'elpais.com': '[data-dtm-region="articulo_cuerpo"]',
    'as.com': '[data-dtm-region="articulo_cuerpo"]',
    'mundodeportivo.com': '.c-detail__body',
    'eleconomista.es': '.Article__paragraphGroup:has(p)',
    'lavanguardia.com': '.article_content',
    'vogue.es': '.article-body__content',
    'revistagq.com': '.article-body__content',
    'vanityfair.es': '.article-body__content',
    'harpersbazaar.es': '.article-body__content',
    'hola.com': '.hm-article__body',
    'nationalgeographic.com.es': '.article-body',
    'elperiodico.com': '.ft-helper-closenews-all',
    'lne.es': '.ft-helper-closenews-all',
    'farodevigo.es': '.ft-helper-closenews-all',
    'laopiniondemalaga.es': '.ft-helper-closenews-all',
    'laprovincia.es': '.ft-helper-closenews-all',
    'informacion.es': '.ft-helper-closenews-all',
    'levante-emv.com': '.ft-helper-closenews-all',
    'laopiniondemurcia.es': '.ft-helper-closenews-all',
  };
  const RULE = Object.entries(RULES)
    .find(([host]) => HOST === host || HOST.endsWith(`.${host}`))?.[1];
  if (!RULE) return;

  /** Contenedor del cuerpo: el del host o, si no existe, el artículo. */
  const bodyOf = () => document.querySelector(RULE) ||
    document.querySelector('article') || document.querySelector('main');

  let enabled = false;
  let observedBody = null;
  let documentObserver = null;
  let bodyObserver = null;
  let watchTimeout = 0;
  let pendingFrame = 0;
  let lastHref = navKey();
  let lastIdleHref = '';
  let lastCountedHref = '';
  let paywallSeen = false;
  let restored = false;

  function navKey() {
    return location.pathname + location.search;
  }

  const isVisible = (el) => {
    const style = getComputedStyle(el);
    return style.display !== 'none' && el.getBoundingClientRect().height > 0;
  };

  /** Extrae el `articleBody` del JSON-LD. */
  const jsonLdBody = () => {
    let best = '';
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try {
        data = JSON.parse(script.textContent);
      } catch {
        continue;
      }
      const items = Array.isArray(data) ? data : [data, ...(data['@graph'] || [])];
      for (const item of items) {
        if (typeof item?.articleBody === 'string' && item.articleBody.length > best.length) {
          best = item.articleBody;
        }
      }
    }
    return best;
  };

  /**
   * Trocea el texto en párrafos.
   *
   * El `articleBody` llega sin saltos de línea, así que se agrupan frases en
   * bloques de tamaño legible.
   * @param {string} raw
   * @returns {string[]}
   */
  const toParagraphs = (raw) => {
    const holder = document.createElement('template');
    holder.innerHTML = raw;
    const text = (holder.content.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) return [];

    const rawParts = text.split(/\n{2,}/).filter(Boolean);
    const parts = rawParts.flatMap((part) => {
      if (part.length <= 1200) return [part];
      const sentences = part.split(/(?<=[.!?…])\s+(?=[A-ZÁÉÍÓÚÑ¿¡«"(])/);
      const chunks = [];
      let current = '';
      for (const sentence of sentences) {
        if (current && current.length + sentence.length > 700) {
          chunks.push(current);
          current = sentence;
        } else {
          current = current ? `${current} ${sentence}` : sentence;
        }
      }
      if (current) chunks.push(current);
      return chunks;
    });

    return parts.map((part) => part.trim()).filter(Boolean);
  };

  /**
   * Repone el cuerpo si el JSON-LD aporta más texto que lo visible.
   * @param {Element} body
   * @returns {boolean}
   */
  const restoreBody = (body) => {
    const parts = toParagraphs(jsonLdBody());
    if (!parts.length) return false;

    const currentLength = [...body.querySelectorAll('p')]
      .reduce((sum, p) => sum + p.textContent.length, 0);
    const incomingLength = parts.reduce((sum, part) => sum + part.length, 0);
    if (incomingLength <= currentLength * 1.1) return false;

    const fragment = document.createDocumentFragment();
    for (const part of parts) {
      const p = document.createElement('p');
      p.textContent = part;
      fragment.appendChild(p);
    }
    body.replaceChildren(fragment);
    return true;
  };

  const unlock = () => {
    if (!enabled || !document.body) return;

    const body = bodyOf();
    if (!body) {
      reportIdle();
      return;
    }

    document.documentElement.dataset.eeUnlocker = 'on';

    const classes = [...body.classList];
    if (classes.some((name) => name.includes('paywall'))) paywallSeen = true;
    classes.filter((name) => name.includes('paywall')).forEach((name) => body.classList.remove(name));
    if (body.style.maxHeight) {
      body.style.maxHeight = 'none';
      paywallSeen = true;
    }
    body.removeAttribute('hidden');

    document.querySelectorAll('[class*="paywall"], [id*="paywall"], [data-paywall]')
      .forEach((box) => {
        if (box === body || box.contains(body)) return;
        if (isVisible(box)) paywallSeen = true;
        box.setAttribute('data-ee-hidden', '1');
      });

    // Ofertas de Piano dentro del cuerpo (El Periódico y cabeceras del grupo):
    // el iframe y su envoltorio vacío. Se acota al cuerpo para no tocar el login.
    body.querySelectorAll(
      '.tp-container-inner, [class*="tp-container"], .subscribeHideForDisplay'
    ).forEach((box) => {
      if (isVisible(box)) paywallSeen = true;
      box.setAttribute('data-ee-hidden', '1');
      const wrapper = box.parentElement;
      if (wrapper && wrapper !== body && !wrapper.className &&
        wrapper.children.length <= 1) {
        wrapper.setAttribute('data-ee-hidden', '1');
      }
    });

    if (restored && body.querySelectorAll('p').length <= 2) restored = false;
    if (!restored && restoreBody(body)) {
      restored = true;
      paywallSeen = true;
      document.documentElement.dataset.eeJson = '1';
    }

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
    bodyObserver?.disconnect();
    bodyObserver = null;
    clearTimeout(watchTimeout);
    watchTimeout = 0;
  };

  const watchBody = () => {
    const body = bodyOf();
    if (body && body === observedBody) return;

    if (body) {
      stopWatching();
      documentObserver?.disconnect();
      documentObserver = null;
      observedBody = body;
      bodyObserver = new MutationObserver(scheduleUnlock);
      bodyObserver.observe(body, {
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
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
      const detached = observedBody !== null && !observedBody.isConnected;
      if (current === lastHref && !detached) {
        if (!observedBody && !documentObserver) watchBody();
        return;
      }

      lastHref = current;
      stopWatching();
      documentObserver?.disconnect();
      documentObserver = null;
      observedBody = null;
      paywallSeen = false;
      restored = false;
      lastIdleHref = '';
      lastCountedHref = '';
      delete document.documentElement.dataset.eeJson;
      watchBody();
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
    watchBody();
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
    const body = bodyOf();
    sendResponse({
      enabled,
      host: HOST,
      article: Boolean(body),
      paywall: paywallSeen,
      source: paywallSeen ? 'json' : null,
      paragraphs: body ? body.querySelectorAll('p').length : 0,
    });
  });

  start().catch(() => {
    enabled = true;
    mount();
  });
})();

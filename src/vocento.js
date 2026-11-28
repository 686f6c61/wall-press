/**
 * Desbloqueo del muro de pago de ABC.
 *
 * ABC (grupo Vocento) usa dos niveles:
 *
 *  1. Muro blando: el HTML trae el resto del artículo en nodos `.paywall` con
 *     el atributo `hidden`, y un componente `<ev-paywall>` pinta la oferta.
 *     Basta con destapar los nodos y ocultar el componente.
 *
 *  2. Muro duro: tras varias visitas el servidor solo entrega el primer
 *     párrafo y no manda bloque oculto. La versión AMP del mismo artículo
 *     (`_amp.html`, enlazada desde `link[rel=amphtml]`) sigue sirviendo el
 *     texto completo, así que se descarga y se repone el cuerpo.
 *
 * El AMP se parsea con `DOMParser` (no ejecuta scripts). Solo se copian
 * párrafos y figuras, se sanean los atributos de evento y los identificadores,
 * y se exige que aporten más texto que lo ya visible.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const HOST = location.hostname.replace(/^www\./, '');
  const DISABLED_KEY = 'disabledHosts';
  const WATCH_TIMEOUT_MS = 30000;
  const AMP_RETRY_MS = 8000;

  let enabled = false;
  let articleWatched = null;
  let documentObserver = null;
  let articleObserver = null;
  let watchTimeout = 0;
  let pendingFrame = 0;
  let lastHref = navKey();
  let lastIdleHref = '';
  let lastCountedHref = '';
  let paywallSeen = false;
  let fetching = false;
  let fetched = false;
  let retryAt = 0;
  let generation = 0;

  /** Clave de navegación sin hash. */
  function navKey() {
    return location.pathname + location.search;
  }

  /** Oculta la oferta de pago incrustada sin quitarla del DOM. */
  const hideOffer = () => {
    document.querySelectorAll('ev-paywall').forEach((el) => {
      el.setAttribute('data-ee-hidden', '1');
    });
  };

  /**
   * Destapa el muro blando.
   * @returns {boolean} si había contenido oculto.
   */
  const revealHiddenContent = () => {
    const hidden = document.querySelectorAll('.paywall[hidden]');
    if (!hidden.length) return false;
    hidden.forEach((el) => {
      el.hidden = false;
      el.removeAttribute('aria-hidden');
    });
    return true;
  };

  /** Convierte un `amp-img` en un `img` normal, que el HTML canónico sí pinta. */
  const convertImage = (ampImg) => {
    const img = document.createElement('img');
    for (const attr of ['src', 'srcset', 'alt', 'width', 'height', 'class']) {
      if (ampImg.hasAttribute(attr)) img.setAttribute(attr, ampImg.getAttribute(attr));
    }
    img.loading = 'lazy';
    ampImg.replaceWith(img);
  };

  /** Quita identificadores y manejadores en línea de un nodo importado. */
  const sanitize = (node) => {
    node.removeAttribute('id');
    for (const attr of [...node.attributes]) {
      if (attr.name.startsWith('on')) node.removeAttribute(attr.name);
    }
    node.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    node.querySelectorAll('*').forEach((el) => {
      for (const attr of [...el.attributes]) {
        if (attr.name.startsWith('on')) el.removeAttribute(attr.name);
      }
    });
  };

  /**
   * Localiza el contenedor del cuerpo.
   *
   * La plantilla incluye varios `.v-d` (relacionadas, piezas vacías); se elige
   * el que contiene párrafos.
   * @returns {Element|null}
   */
  const findContainer = () => [...document.querySelectorAll('.v-d')]
    .find((el) => el.querySelector('p.v-d-p')) || null;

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

  /** Trocea el `articleBody` en párrafos legibles. */
  const jsonLdBlocks = (raw) => {
    const holder = document.createElement('template');
    holder.innerHTML = raw;
    const text = (holder.content.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) return [];

    let parts = text.split(/\n{2,}/).filter(Boolean);
    if (parts.length === 1) parts = text.split(/\n/).filter(Boolean);
    if (parts.length === 1) {
      const sentences = text.split(/(?<=[.!?…])\s+(?=[A-ZÁÉÍÓÚÑ¿¡«"(])/);
      parts = [];
      let current = '';
      for (const sentence of sentences) {
        if (current && current.length + sentence.length > 700) {
          parts.push(current);
          current = sentence;
        } else {
          current = current ? `${current} ${sentence}` : sentence;
        }
      }
      if (current) parts.push(current);
    }

    return parts.map((part) => part.trim()).filter(Boolean).map((part) => {
      const p = document.createElement('p');
      p.className = 'v-d-p';
      p.textContent = part;
      return p;
    });
  };

  /**
   * Repone el cuerpo desde el AMP de Vocento o, si no lo hay, desde el JSON-LD.
   *
   * Se copian párrafos, figuras y bloques de texto del AMP; el JSON-LD se usa
   * como respaldo en las cabeceras que no publican AMP. Las respuestas tardías
   * se descartan por número de generación.
   */
  const fetchFullBody = async () => {
    if (fetching || fetched || Date.now() < retryAt) return;

    const ampUrl = document.querySelector('link[rel="amphtml"]')?.href;
    const container = findContainer();
    const firstParagraph = container?.querySelector('p.v-d-p');
    if (!container || !firstParagraph) return;

    const currentGeneration = generation;
    fetching = true;
    let restored = false;
    let attempted = false;

    try {
      if (ampUrl) {
        attempted = true;
        try {
          const response = await fetch(ampUrl);
          if (response.ok) {
            const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
            const isAmp = parsed.documentElement.hasAttribute('amp') ||
              parsed.documentElement.hasAttribute('⚡');
            const source = isAmp ? parsed.querySelector('div.v-d') : null;
            const content = source
              ? [...source.children].filter((el) =>
                el.matches('p.v-d-p, figure.v-a-img-c, h2, h3, ul, ol, blockquote'))
              : [];
            const paragraphs = content.filter((el) => el.matches('p.v-d-p'));

            if (paragraphs.length && currentGeneration === generation) {
              const currentLength = [...container.querySelectorAll('p.v-d-p')]
                .reduce((sum, p) => sum + p.textContent.length, 0);
              const ampLength = paragraphs.reduce((sum, p) => sum + p.textContent.length, 0);
              if (ampLength > currentLength * 1.1 && currentGeneration === generation &&
                replaceBody(container, firstParagraph, content)) {
                document.documentElement.dataset.eeAmp = '1';
                restored = true;
              }
            }
          }
        } catch {
          /* Se intenta el respaldo. */
        }
      }

      if (!restored && currentGeneration === generation) {
        const blocks = jsonLdBlocks(jsonLdBody());
        if (blocks.length) attempted = true;
        if (blocks.length && currentGeneration === generation &&
          replaceBody(container, firstParagraph, blocks)) {
          document.documentElement.dataset.eeJson = '1';
          restored = true;
        }
      }

      if (currentGeneration !== generation) return;
      if (!attempted) {
        retryAt = Date.now() + AMP_RETRY_MS;
        return;
      }

      fetched = true;
      if (restored) {
        paywallSeen = true;
        reportUnlock();
      }
    } finally {
      if (currentGeneration === generation) fetching = false;
    }
  };

  /** Sustituye el cuerpo si el material aporta más texto que lo visible. */
  const replaceBody = (container, _firstParagraph, content) => {
    const clones = [];
    for (const block of content) {
      const clone = document.importNode(block, true);
      clone.querySelectorAll('amp-img').forEach(convertImage);
      sanitize(clone);
      clones.push(clone);
    }
    if (!clones.length) return false;

    // Se conservan los hijos que no son texto ni cajas (autor, anuncios) y se
    // reconstruye el cuerpo detrás de ellos.
    const preserved = [...container.children].filter((el) =>
      !el.matches('p.v-d-p, .paywall') && !el.querySelector('p.v-d-p'));
    container.replaceChildren(...preserved, ...clones);
    return true;
  };

  /** Número de párrafos del cuerpo. */
  const countParagraphs = (container) => container.querySelectorAll('p.v-d-p').length;

  /** Desbloquea el artículo y, si el muro es duro, pide la versión AMP. */
  const unlock = () => {
    if (!enabled || !document.body) return;

    const container = findContainer();
    if (!container) {
      reportIdle();
      return;
    }

    if (revealHiddenContent()) paywallSeen = true;
    hideOffer();

    if (countParagraphs(container) <= 2) fetchFullBody();

    document.documentElement.dataset.eeUnlocker = 'on';
    if (paywallSeen) reportUnlock();
  };

  /** Agenda una pasada por fotograma. */
  const scheduleUnlock = () => {
    if (pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = 0;
      unlock();
    });
  };

  /** Desconecta la vigilancia del artículo anterior. */
  const stopWatchingArticle = () => {
    articleObserver?.disconnect();
    articleObserver = null;
    clearTimeout(watchTimeout);
    watchTimeout = 0;
  };

  /**
   * Vigila el contenedor del artículo: puede aparecer tarde y el sitio puede
   * reponer el `hidden` de los nodos de muro.
   */
  const watchArticle = () => {
    const container = findContainer();
    if (container && container === articleWatched) return;

    if (container) {
      stopWatchingArticle();
      documentObserver?.disconnect();
      documentObserver = null;
      articleWatched = container;
      articleObserver = new MutationObserver(scheduleUnlock);
      articleObserver.observe(container, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['hidden'],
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

  /** Detecta navegación interna. */
  const watchNavigation = () => {
    window.setInterval(() => {
      const current = navKey();
      const detached = articleWatched !== null && !articleWatched.isConnected;
      if (current === lastHref && !detached) return;

      lastHref = current;
      generation++;
      stopWatchingArticle();
      documentObserver?.disconnect();
      documentObserver = null;
      articleWatched = null;
      paywallSeen = false;
      lastIdleHref = '';
      lastCountedHref = '';
      fetching = false;
      fetched = false;
      retryAt = 0;
      delete document.documentElement.dataset.eeAmp;
      delete document.documentElement.dataset.eeJson;
      watchArticle();
      scheduleUnlock();
    }, 1000);
  };

  /** Aviso efímero de desbloqueo. */
  const showToast = () => {
    if (document.visibilityState !== 'visible' || document.getElementById('ee-unlocker-toast')) return;

    const toast = document.createElement('div');
    toast.id = 'ee-unlocker-toast';
    toast.setAttribute('role', 'status');
    toast.textContent = 'Artículo desbloqueado';
    document.body.appendChild(toast);
    window.setTimeout(() => toast.remove(), 2800);
  };

  /** Apaga el distintivo en páginas sin artículo. */
  const reportIdle = () => {
    if (lastIdleHref === navKey()) return;
    lastIdleHref = navKey();
    chrome.runtime.sendMessage({ type: 'idle' }).catch(() => {});
  };

  /** Suma el artículo al contador una sola vez por URL. */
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

  /** Punto de entrada. */
  const start = async () => {
    const stored = await chrome.storage.local.get(DISABLED_KEY);
    const disabled = Array.isArray(stored[DISABLED_KEY]) ? stored[DISABLED_KEY] : [];
    if (disabled.includes(HOST)) return;

    enabled = true;
    document.documentElement.dataset.eeUnlocker = 'on';
    watchArticle();
    unlock();

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scheduleUnlock, { once: true });
    }
    window.addEventListener('load', scheduleUnlock);
    window.addEventListener('pageshow', scheduleUnlock);
    watchNavigation();

    try {
      await chrome.runtime.sendMessage({ type: 'active', host: HOST });
    } catch {
      /* Sin service worker no hay distintivo. */
    }
  };

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'status') return;
    const container = findContainer();
    sendResponse({
      enabled,
      host: HOST,
      article: Boolean(container),
      paywall: paywallSeen,
      source: document.documentElement.dataset.eeAmp ? 'amp'
        : document.documentElement.dataset.eeJson ? 'json' : 'dom',
      paragraphs: container ? container.querySelectorAll('p.v-d-p').length : 0,
    });
  });

  start().catch(() => {
    enabled = true;
    document.documentElement.dataset.eeUnlocker = 'on';
    watchArticle();
    watchNavigation();
    unlock();
  });
})();

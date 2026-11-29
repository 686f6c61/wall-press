/**
 * Desbloqueo del muro de pago de El Mundo.
 *
 * El Mundo aplica el muro en el cliente con un contador de artículos (módulo
 * `apw`). Cuando se agota, el cuerpo `.ue-c-article__body` queda truncado y el
 * sitio muestra una caja de suscripción. El texto completo sigue disponible en
 * dos sitios del propio medio:
 *
 *  1. La versión AMP (`amp.elmundo.es`, enlazada desde `link[rel=amphtml]`),
 *     que publica el cuerpo entero en `div.content`.
 *  2. El `articleBody` del JSON-LD de la página, que también viaja completo.
 *
 * Se usa el AMP como fuente principal y el JSON-LD como respaldo, en intentos
 * separados. El AMP se parsea con `DOMParser` y solo se copian bloques de
 * texto y figuras, previa comprobación de que aportan más texto que lo visible.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const HOST = location.hostname.replace(/^www\./, '');
  const DISABLED_KEY = 'disabledHosts';
  const WATCH_TIMEOUT_MS = 30000;
  const FETCH_RETRY_MS = 8000;
  const FETCH_TIMEOUT_MS = 12000;

  let enabled = false;
  let mounted = false;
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

  /** Oculta la banda lateral de suscripción. */
  const hideBand = () => {
    document.getElementById('banda_suscripcion')?.setAttribute('data-ee-hidden', '1');
  };

  /** Oculta las cajas del muro, salvo el propio cuerpo del artículo. */
  const hideWallBoxes = (article) => {
    article.querySelectorAll('[class*="paywall"]').forEach((el) => {
      if (el.classList.contains('ue-c-article__body')) return;
      el.setAttribute('data-ee-hidden', '1');
    });
  };

  /**
   * Convierte un `amp-img` en un `img` normal, sin las clases internas de AMP.
   */
  const convertImage = (ampImg) => {
    const img = document.createElement('img');
    for (const attr of ['src', 'srcset', 'alt', 'width', 'height']) {
      if (ampImg.hasAttribute(attr)) img.setAttribute(attr, ampImg.getAttribute(attr));
    }
    const classes = (ampImg.getAttribute('class') || '')
      .split(/\s+/)
      .filter((name) => name && !name.startsWith('i-amphtml-'));
    if (classes.length) img.className = classes.join(' ');
    img.loading = 'lazy';
    ampImg.replaceWith(img);
  };

  /**
   * Sustituye incrustaciones AMP por un enlace, que sí funciona sin runtime.
   * @param {Element} root
   */
  const replaceEmbeds = (root) => {
    root.querySelectorAll('amp-iframe, amp-video, amp-brightcove, amp-twitter, amp-instagram')
      .forEach((el) => {
        const src = el.getAttribute('src') ||
          (el.getAttribute('data-video-id')
            ? `https://players.brightcove.net/${el.getAttribute('data-account') || ''}/default_default/index.html?videoId=${el.getAttribute('data-video-id')}`
            : '');
        if (!src) {
          el.remove();
          return;
        }
        const link = document.createElement('a');
        link.href = src;
        link.target = '_blank';
        link.rel = 'noopener';
        link.className = 'ee-amp-embed';
        link.textContent = 'Ver contenido incrustado';
        el.replaceWith(link);
      });
  };

  /**
   * Quita manejadores en línea y conserva las anclas.
   *
   * Los `id` se prefijan para no colisionar con los del documento canónico y
   * los `href="#…"` se reescriben en consecuencia.
   * @param {Element} node
   */
  const sanitize = (node) => {
    const rename = (el) => {
      const old = el.id;
      if (!old) return;
      el.id = `ee-${old}`;
    };
    if (node.id) rename(node);
    node.querySelectorAll('[id]').forEach(rename);
    node.querySelectorAll('a[href^="#"]').forEach((a) => {
      const hash = a.getAttribute('href').slice(1);
      if (hash) a.setAttribute('href', `#ee-${hash}`);
    });
    node.querySelectorAll('*').forEach((el) => {
      for (const attr of [...el.attributes]) {
        if (attr.name.startsWith('on')) el.removeAttribute(attr.name);
      }
    });
  };

  /** Prepara un bloque importado con las clases que espera la plantilla. */
  const prepareBlock = (block) => {
    const clone = document.importNode(block, true);
    if (clone.matches('p') && !clone.classList.contains('ue-c-article__paragraph')) {
      clone.classList.add('ue-c-article__paragraph');
    }
    if (clone.matches('h2, h3') && !clone.classList.contains('ue-c-article__subheadline')) {
      clone.classList.add('ue-c-article__subheadline');
    }
    clone.querySelectorAll('amp-img').forEach(convertImage);
    replaceEmbeds(clone);
    sanitize(clone);
    return clone;
  };

  /** Extrae el `articleBody` del JSON-LD de la página. */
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
   * Convierte `articleBody` en párrafos.
   *
   * El texto del medio no trae saltos de línea, así que cuando no hay
   * separadores se agrupan frases en bloques de tamaño legible.
   * @param {string} raw
   * @returns {Element[]}
   */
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

    return parts
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const p = document.createElement('p');
        p.textContent = part;
        return p;
      });
  };

  /**
   * Sustituye el cuerpo si el material aporta más texto que lo visible.
   * @param {Element} body
   * @param {Element[]} blocks
   * @returns {boolean}
   */
  const replaceBody = (body, blocks) => {
    const textOf = (nodes) => [...nodes].reduce((sum, el) => sum + el.textContent.length, 0);
    const current = textOf(body.querySelectorAll('p'));
    const incoming = textOf(blocks.filter((el) => el.matches('p')));
    if (incoming <= current * 1.1) return false;

    const fragment = document.createDocumentFragment();
    for (const block of blocks) fragment.appendChild(prepareBlock(block));
    body.replaceChildren(fragment);
    return true;
  };

  /** Descarga el AMP con credenciales y, si falla, sin ellas. */
  const getAmp = async (url) => {
    const options = { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) };
    try {
      return await fetch(url, { ...options, credentials: 'include' });
    } catch {
      return fetch(url, options);
    }
  };

  /**
   * Descarga y aplica el cuerpo completo.
   *
   * La página puede cambiar durante la descarga; las respuestas se descartan
   * por número de generación. Si el AMP falla se prueba el JSON-LD.
   */
  const fetchFullBody = async () => {
    if (fetching || fetched || Date.now() < retryAt) return;

    const article = document.querySelector('article');
    const body = article?.querySelector('.ue-article__body, .ue-c-article__body') || article;
    if (!article || !body) return;

    const ampUrl = document.querySelector('link[rel="amphtml"]')?.href;
    const currentGeneration = generation;
    fetching = true;
    let restored = false;
    let attempted = false;

    try {
      // 1. AMP. Un fallo aquí no debe impedir el respaldo.
      if (ampUrl) {
        attempted = true;
        try {
          const response = await getAmp(ampUrl);
          if (response.ok) {
            const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
            const isAmp = parsed.documentElement.hasAttribute('amp') ||
              parsed.documentElement.hasAttribute('⚡');
            const source = isAmp ? parsed.querySelector('div.content') : null;
            const blocks = source
              ? [...source.children].filter((el) => el.matches('p, h2, h3, blockquote, figure'))
              : [];

            if (blocks.length && currentGeneration === generation && replaceBody(body, blocks)) {
              document.documentElement.dataset.eeAmp = '1';
              restored = true;
            }
          }
        } catch {
          /* Se intenta el respaldo. */
        }
      }

      // 2. Respaldo por JSON-LD, disponible aunque la red falle.
      if (!restored && currentGeneration === generation) {
        const blocks = jsonLdBlocks(jsonLdBody());
        if (blocks.length) attempted = true;
        if (blocks.length && currentGeneration === generation && replaceBody(body, blocks)) {
          document.documentElement.dataset.eeJson = '1';
          restored = true;
        }
      }

      if (currentGeneration !== generation) return;

      // Sin ninguna fuente todavía (el enlace AMP puede inyectarlo el JS) se
      // reintenta más tarde en lugar de darse por vencido.
      if (!attempted) {
        retryAt = Date.now() + FETCH_RETRY_MS;
        return;
      }

      fetched = true;
      if (restored) {
        paywallSeen = true;
        hideWallBoxes(article);
        reportUnlock();
      }
    } finally {
      if (currentGeneration === generation) fetching = false;
    }
  };

  /** Número de párrafos dentro del cuerpo del artículo. */
  const countParagraphs = (article) => article.querySelectorAll('p').length;

  /** Desbloquea el artículo y pide el cuerpo cuando hace falta. */
  const unlock = () => {
    if (!enabled || !document.body) return;

    const article = document.querySelector('article');
    if (!article) {
      reportIdle();
      return;
    }

    // Plantillas de opinión: el muro oculta fragmentos con `.hidden-content`.
    article.querySelectorAll('p .hidden-content').forEach((el) => {
      el.classList.remove('hidden-content');
      paywallSeen = true;
    });

    hideBand();
    hideWallBoxes(article);
    document.documentElement.dataset.eeUnlocker = 'on';

    if (countParagraphs(article) <= 3) fetchFullBody();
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
  const stopWatching = () => {
    articleObserver?.disconnect();
    articleObserver = null;
    clearTimeout(watchTimeout);
    watchTimeout = 0;
  };

  /** Vigila el cuerpo del artículo y la aparición del propio artículo. */
  const watchArticle = () => {
    const article = document.querySelector('article');
    if (article && article === articleWatched) return;

    if (article) {
      stopWatching();
      documentObserver?.disconnect();
      documentObserver = null;
      articleWatched = article;
      articleObserver = new MutationObserver(scheduleUnlock);
      articleObserver.observe(article, {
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

  /** Detecta navegación interna. */
  const watchNavigation = () => {
    window.setInterval(() => {
      const current = navKey();
      const detached = articleWatched !== null && !articleWatched.isConnected;
      if (current === lastHref && !detached) {
        // En pestañas de fondo no se repinta; se reintenta el artículo si
        // todavía no se ha localizado.
        if (!articleWatched && !documentObserver) watchArticle();
        return;
      }

      lastHref = current;
      generation++;
      stopWatching();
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
      unlock();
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

  /** Monta la vigilancia una sola vez. */
  const mount = () => {
    if (mounted) return;
    mounted = true;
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

  /** Punto de entrada. */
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
      article: Boolean(document.querySelector('article')),
      paywall: paywallSeen,
      source: document.documentElement.dataset.eeAmp ? 'amp'
        : document.documentElement.dataset.eeJson ? 'json' : null,
      paragraphs: document.querySelectorAll('article p').length,
    });
  });

  start().catch(() => {
    enabled = true;
    mount();
  });
})();

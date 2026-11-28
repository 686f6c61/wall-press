/**
 * Conserva la posición de scroll al recargar desde el popup.
 *
 * Se inyecta antes que la rama de cada medio en todas las hojas. El popup pide
 * `reloadKeepScroll`; el script guarda la posición en `sessionStorage` (por
 * pestaña y por origen), recarga y la restaura al volver.
 */
(() => {
  'use strict';

  const KEY = 'ee-scroll';

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'reloadKeepScroll') return;

    try {
      sessionStorage.setItem(KEY, String(Math.round(window.scrollY)));
    } catch {
      /* Sin almacenamiento se recarga igualmente. */
    }
    sendResponse({ ok: true });
    window.location.reload();
  });

  let saved = NaN;
  try {
    saved = Number(sessionStorage.getItem(KEY));
  } catch {
    saved = NaN;
  }
  if (!Number.isFinite(saved) || saved <= 0) return;

  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* Nada que borrar. */
  }
  window.addEventListener('load', () => {
    window.setTimeout(() => window.scrollTo(0, saved), 40);
  }, { once: true });
})();

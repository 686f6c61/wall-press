/**
 * Service worker: distintivo de la extensión y contador de artículos.
 *
 * Todas las escrituras del contador pasan por una cola para que dos pestañas
 * simultáneas no se pisen (leer-modificar-escribir sin bloqueo perdería
 * incrementos). El content script solo envía mensajes.
 */

const TOTAL_KEY = 'unlockedCount';
const COUNTED_KEY = 'countedUrls';
const TODAY_KEY = 'unlockedToday';
const DAY_KEY = 'unlockedDay';

/** Fecha local en formato AAAA-MM-DD. */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Tope de URL recordadas; con 200 se recontaban artículos antiguos. */
const MAX_COUNTED_URLS = 1000;

/** Cola de escritura: cada tarea espera a la anterior. */
let queue = Promise.resolve();

/** Diagnóstico accesible desde las pruebas. */
self.__ee = { calls: [], errors: [] };

/**
 * Pinta el distintivo de una pestaña concreta.
 * @param {number} tabId
 * @param {string} text
 * @param {string} color
 */
const setBadge = (tabId, text, color) => {
  chrome.action.setBadgeBackgroundColor({ tabId, color }).catch((e) => self.__ee.errors.push(String(e)));
  chrome.action.setBadgeText({ tabId, text }).catch((e) => self.__ee.errors.push(String(e)));
  self.__ee.calls.push(`${tabId}:${text}`);
};

/**
 * Suma una URL al contador una sola vez.
 * @param {string} url
 * @returns {Promise<void>}
 */
const countUrl = (url) => {
  queue = queue.then(async () => {
    const stored = await chrome.storage.local.get([COUNTED_KEY, TOTAL_KEY, TODAY_KEY, DAY_KEY]);
    const counted = Array.isArray(stored[COUNTED_KEY]) ? stored[COUNTED_KEY] : [];
    if (counted.includes(url)) return;

    const day = today();
    const todayCount = stored[DAY_KEY] === day ? Number(stored[TODAY_KEY]) || 0 : 0;

    await chrome.storage.local.set({
      [COUNTED_KEY]: [url, ...counted].slice(0, MAX_COUNTED_URLS),
      [TOTAL_KEY]: (Number(stored[TOTAL_KEY]) || 0) + 1,
      [TODAY_KEY]: todayCount + 1,
      [DAY_KEY]: day,
    });
  }).catch(() => {});

  return queue;
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;

  if (message?.type === 'unlocked' && tabId !== undefined && message.url) {
    self.__ee.unlocked = (self.__ee.unlocked || 0) + 1;
    countUrl(message.url);
    setBadge(tabId, 'ON', '#1f7a3f');
    return;
  }

  if (message?.type === 'resetCount') {
    chrome.storage.local.set({ [TOTAL_KEY]: 0, [TODAY_KEY]: 0, [COUNTED_KEY]: [] })
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message?.type === 'idle' && tabId !== undefined) {
    setBadge(tabId, '', '#1f7a3f');
    return;
  }
});

/** Hosts cubiertos, para no tocar el distintivo fuera de ellos. */
const COVERED = /^(?:www\.)?(?:(?:abc|elmundo|elespanol)\.(?:es|com)|invertia\.com|elcultural\.com|metropoliabierta\.com|cronicaglobal\.com)$/;

// Al empezar una navegación real se retira el distintivo anterior. Los
// subframes (por ejemplo, el AMP de El Mundo) también emiten `loading` y no
// deben apagarlo.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== 'loading' || !changeInfo.url) return;
  let host = '';
  try {
    host = new URL(changeInfo.url).hostname;
  } catch {
    return;
  }
  if (COVERED.test(host)) setBadge(tabId, '', '#1f7a3f');
});

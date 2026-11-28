/**
 * Verificación de National Geographic con el HTML real guardado como fixture.
 *
 * Se intercepta la petición
 * del artículo y se responde con una copia real del HTML (incluye el JSON-LD
 * completo). La prueba trunca el cuerpo y añade una caja para reproducir el
 * muro, y comprueba que el texto se repone desde el JSON-LD.
 *
 * Uso: node tools/verify-elpais.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');
const SHOTS = fs.existsSync(path.join(EXT, 'tools')) ? path.join(EXT, 'tools') : __dirname;
const URL = 'https://www.nationalgeographic.com.es/ciencia/nasa-descubre-marte-extranas-hileras-que-parecen-bosques-medio-dunas-marcianas_29967';
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'natgeo.html'), 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

/** Deja dos párrafos y añade la caja del muro. */
const simulateWall = (selector) => {
  window.addEventListener('load', () => {
    const body = document.querySelector(selector);
    if (!body || body.querySelectorAll('p').length <= 2) return;
    [...body.querySelectorAll('p')].slice(2).forEach((p) => p.remove());
    if (!document.querySelector('.paywall')) {
      const box = document.createElement('div');
      box.className = 'paywall';
      box.textContent = 'Contenido exclusivo para suscriptores';
      box.style.height = '240px';
      body.after(box);
    }
    // La extensión puede haber medido antes de este truncado; se le pide otra
    // pasada con el mismo evento que usa para volver desde la caché.
    setTimeout(() => window.dispatchEvent(new Event('pageshow')), 60);
  }, { once: true, capture: true });
};

(async () => {
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 120_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ep-verify-'));
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    defaultViewport: { width: 1280, height: 900 },
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-first-run',
    ],
  });

  const swTarget = await browser.waitForTarget((t) => t.url().endsWith('/src/background.js'));
  const worker = await swTarget.worker();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.evaluateOnNewDocument(simulateWall, '.article-body');
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.url() === URL) {
      return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
    }
    if (request.url() === URL) {
      return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
    }
    return request.abort();
  });

  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(3000);

  const state = await page.evaluate(() => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      return s.display !== 'none' && el.getBoundingClientRect().height > 0;
    };
    const body = document.querySelector('.article-body');
    const paragraphs = [...(body?.querySelectorAll('p') || [])];
    const box = document.querySelector('.paywall');
    return {
      total: paragraphs.length,
      visible: paragraphs.filter(visible).length,
      box: box ? visible(box) : false,
      json: document.documentElement.dataset.eeJson ?? null,
      title: document.querySelector('h1')?.textContent?.trim(),
    };
  });

  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  const tab = tabs.find((t) => t.url?.includes('29967'));
  const badge = tab ? await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tab.id) : '';
  const stored = await worker.evaluate(() => chrome.storage.local.get(['unlockedCount']));

  console.log(JSON.stringify({ ...state, badge, count: stored.unlockedCount, errors }, null, 2));

  assert.ok(state.total > 5, 'El JSON-LD debe reponer el cuerpo');
  assert.equal(state.visible, state.total, 'Todo el cuerpo debe verse');
  assert.equal(state.box, false, 'La caja debe ocultarse');
  assert.equal(state.json, '1', 'Debe usarse el respaldo del JSON-LD');
  assert.ok(state.title, 'El titular debe seguir presente');
  assert.equal(badge, 'ON', 'El distintivo debe indicar desbloqueo');
  assert.ok(stored.unlockedCount >= 1, 'El artículo debe contarse');

  await page.evaluate(() => {
    const paragraphs = document.querySelectorAll('.article-body p');
    paragraphs[Math.min(5, paragraphs.length - 1)]?.scrollIntoView({ block: 'center' });
  });
  await sleep(300);
  await page.screenshot({ path: path.join(SHOTS, 'verify-natgeo.png') });

  // Interruptor: desactivado no repone.
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: ['nationalgeographic.com.es'] }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(2500);
  const off = await page.evaluate(() => ({
    total: document.querySelectorAll('.article-body p').length,
    json: document.documentElement.dataset.eeJson ?? null,
  }));
  console.log('desactivado:', off);
  assert.equal(off.json, null, 'Desactivado no debe reponer');
  assert.ok(off.total <= 2, 'Desactivado debe quedarse el cuerpo truncado');

  assert.deepEqual(errors.filter((e) => /elpais\.js|ee-/.test(e)), [], 'Sin errores propios');

  console.log('\nVerificación de National Geographic correcta.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});

/**
 * Sonda del muro real de El Mundo.
 *
 * Distingue si el medio está aplicando su paywall en este momento. Sale con
 * código 0 si no hay muro, 2 si lo hay y 1 si no se pudo medir. Sirve para
 * confirmar la rama cuando El Mundo active la cuota, en lugar de fiarse de la
 * simulación.
 *
 * Uso: node tools/detect-elmundo.js [url]
 */
const puppeteer = require('puppeteer-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const URL = process.argv[2] ||
  'https://www.elmundo.es/cronica/2026/11/26/6b00803ae85eceb6388b4598.html';

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'em-detect-'));
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: profile });
    const page = await browser.newPage();
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await new Promise((resolve) => setTimeout(resolve, 4000));

    const report = await page.evaluate(() => {
      const visible = (el) => {
        const style = getComputedStyle(el);
        return style.display !== 'none' && el.getBoundingClientRect().height > 0;
      };
      const body = document.querySelector('.ue-c-article__body');
      return {
        paragraph: body ? body.querySelectorAll('p').length : 0,
        boxes: [...document.querySelectorAll('[class*="paywall"], [id*="paywall"]')]
          .filter(visible).length,
        pids: Object.keys(window._apw?.settings?.anonymous_ac?.pids || {}).length,
      };
    });

    const wall = report.boxes > 0 || (report.paragraph > 0 && report.paragraph <= 3);

    console.log(JSON.stringify({ ...report, muro: wall }, null, 2));
    console.log(wall
      ? 'Hay muro real: la extensión debe reponer el cuerpo.'
      : 'Sin muro real ahora mismo: El Mundo sirve el artículo completo.');
    process.exitCode = wall ? 2 : 0;
  } catch (error) {
    console.error('No se pudo medir:', error.message);
    process.exitCode = 1;
  } finally {
    await browser?.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})();

/**
 * Diagnóstico del muro de pago de EL ESPAÑOL.
 *
 * Abre un artículo premium en Chrome con un perfil limpio y vuelca el estado
 * del DOM: cuántos párrafos existen, cuántos se ven, qué overlays aparecen y
 * cómo marca el sitio al usuario. Sirve como línea base antes de la extensión.
 */
const puppeteer = require('puppeteer-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const URL = process.argv[2] ||
  'https://www.elespanol.com/espana/politica/20261127/degradacion-atencion-primaria-listas-espera-huelgas-sanidad-espanola-asfixia-falta-reformas/1003744468252_0.html';

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ee-inspect-'));
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    userDataDir: profile,
    args: ['--no-first-run', '--no-default-browser-check', '--lang=es-ES'],
    defaultViewport: { width: 1280, height: 900 },
  });

  const page = await browser.newPage();
  await page.goto(URL, { waitUntil: 'networkidle2', timeout: 60_000 });
  await new Promise((r) => setTimeout(r, 3000));

  const report = await page.evaluate(() => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0' && r.height > 0;
    };
    const paragraphs = [...document.querySelectorAll('.article-body__content p.paragraph')];
    const fixed = [...document.querySelectorAll('body *')]
      .filter((el) => {
        const s = getComputedStyle(el);
        return (s.position === 'fixed' || s.position === 'sticky') && s.display !== 'none' &&
          el.getBoundingClientRect().height > 60 && el.tagName !== 'HEADER';
      })
      .slice(0, 25)
      .map((el) => ({
        tag: el.tagName,
        cls: el.className?.toString().slice(0, 120),
        id: el.id,
        z: getComputedStyle(el).zIndex,
        h: Math.round(el.getBoundingClientRect().height),
      }));

    return {
      storyAccess: document.querySelector('.Story')?.getAttribute('data-user-access'),
      htmlClass: document.documentElement.className,
      bodyClass: document.body.className,
      bodyOverflow: getComputedStyle(document.body).overflow,
      totalParagraphs: paragraphs.length,
      lastParagraphId: paragraphs.at(-1)?.id,
      visibleParagraphs: paragraphs.filter(visible).length,
      contentFilter: getComputedStyle(document.querySelector('.article-body__content') || document.body).filter,
      paywallBox: (() => {
        const el = document.querySelector('.content-not-granted-paywall');
        if (!el) return null;
        const s = getComputedStyle(el);
        return { display: s.display, height: Math.round(el.getBoundingClientRect().height) };
      })(),
      offerContainer: (() => {
        const el = document.querySelector('.full-suscriptor-container');
        if (!el) return null;
        const s = getComputedStyle(el);
        return { display: s.display, height: Math.round(el.getBoundingClientRect().height) };
      })(),
      modals: [...document.querySelectorAll('.modal-upsell, .tp-modal, .tp-backdrop')].map((el) => ({
        cls: el.className.toString().slice(0, 100), display: getComputedStyle(el).display,
      })),
      fixedOverlays: fixed,
      cookies: document.cookie,
      localStorage: Object.fromEntries(Object.entries(localStorage).filter(([k]) =>
        /paywall|sus|view|piano|tp|ee/i.test(k))),
      scrollHeight: document.documentElement.scrollHeight,
    };
  });

  console.log(JSON.stringify(report, null, 2));
  const shot = path.join(process.cwd(), 'tools', 'baseline.png');
  await page.screenshot({ path: shot, fullPage: false });
  console.log('captura:', shot);
  await browser.close();
  fs.rmSync(profile, { recursive: true, force: true });
})();

/**
 * Genera los PNG del icono a partir de assets/icon.svg.
 *
 * Chrome exige PNG en el manifiesto y el SVG no vale como icono. Se rasteriza
 * a 128 px con Chrome sin interfaz y se reducen las tallas con `sips`, que da
 * mejor resultado que un simple reescalado del navegador.
 */
const puppeteer = require('puppeteer-core');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const CHROME = require('./browser')();
const ROOT = path.resolve(__dirname, '..');
const SVG = fs.readFileSync(path.join(ROOT, 'assets', 'icon.svg'), 'utf8');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    defaultViewport: { width: 128, height: 128, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block}</style>${SVG}`,
    { waitUntil: 'load' }
  );

  fs.mkdirSync(path.join(ROOT, 'icons'), { recursive: true });
  const master = path.join(ROOT, 'icons', 'icon128.png');
  await page.screenshot({ path: master, omitBackground: true });
  await browser.close();

  for (const size of [48, 32, 16]) {
    execFileSync('sips', ['-z', String(size), String(size), master,
      '--out', path.join(ROOT, 'icons', `icon${size}.png`)], { stdio: 'ignore' });
  }

  console.log('Iconos generados en icons/');
})();

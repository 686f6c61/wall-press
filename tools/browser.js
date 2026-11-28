/**
 * Localiza un navegador utilizable para las pruebas.
 *
 * Chrome 158 eliminó `--load-extension` en las compilaciones de marca, así que
 * se prefiere el Chrome for Testing descargado en `.browsers` y solo se cae al
 * Chrome del sistema si no existe.
 */
const fs = require('node:fs');
const path = require('node:path');

const FALLBACK = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** Recorre un árbol en busca del binario de Chrome for Testing. */
const findInTree = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findInTree(full);
      if (found) return found;
    } else if (entry.name === 'Google Chrome for Testing') {
      return full;
    }
  }
  return null;
};

module.exports = () => {
  const root = path.resolve(__dirname, '..', '.browsers');
  if (fs.existsSync(root)) {
    const found = findInTree(root);
    if (found) return found;
  }
  return FALLBACK;
};

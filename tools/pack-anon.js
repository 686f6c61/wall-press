/**
 * Empaqueta la extensión sin rastros de autor.
 *
 * - Copia solo lo distribuible a un directorio temporal.
 * - Normaliza todas las fechas de modificación a una constante.
 * - Empaqueta con `zip -X`, que omite atributos y marcas de tiempo extendidas.
 * - Publica el SHA-256 junto al zip.
 *
 * Uso: node tools/pack-anon.js
 */
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
/** 2026-01-01T00:00:00Z: fecha neutra para todas las entradas. */
const EPOCH = Number(process.env.SOURCE_DATE_EPOCH) || 1767225600;
const INCLUDE = ['manifest.json', 'src', 'icons', 'assets', 'README.md'];

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const name = `desbloqueo-prensa-${pkg.version}.zip`;
const out = path.join(ROOT, 'dist', name);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));

/** Copia un archivo o árbol conservando la estructura. */
const copy = (relative) => {
  fs.cpSync(path.join(ROOT, relative), path.join(temp, relative), { recursive: true });
};

/** Iguala la fecha de un árbol completo. */
const stamp = (target) => {
  const stat = fs.statSync(target);
  fs.utimesSync(target, EPOCH, EPOCH);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target)) stamp(path.join(target, entry));
  }
};

try {
  for (const item of INCLUDE) copy(item);
  for (const entry of fs.readdirSync(temp)) stamp(path.join(temp, entry));

  fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
  fs.rmSync(out, { force: true });
  execFileSync('zip', ['-X', '-r', '-q', out, ...INCLUDE], { cwd: temp });

  const hash = crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex');
  fs.writeFileSync(`${out}.sha256`, `${hash}  ${name}\n`);
  console.log(`${hash}  ${name}`);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

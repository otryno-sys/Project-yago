#!/usr/bin/env node
/**
 * Genera automaticamente la versione single-file offline (dist/missione_yago_standalone.html)
 * a partire dalla stessa sorgente modulare (index.html + styles/app.css + src/*),
 * senza dipendenze esterne e senza duplicazione manuale della logica (Decisione D5).
 *
 * Il bundle risultante usa uno <script> classico (non type="module"), quindi può essere
 * aperto direttamente anche via file:// su desktop e dispositivi mobili.
 *
 * LIMITAZIONI SINTATTICHE ATTUALI (VER-05 – requisiti per moduli futuri):
 * - Supportati:
 *   - `import { a, b } from './percorso.js';` (anche multi-linea e con alias `as`)
 *   - `export function nome(...)` e `export async function nome(...)`
 *   - `export const NOME = ...`
 * - NON supportati (non usare nei moduli di `src/` senza prima estendere il generatore):
 *   - `export default ...`
 *   - `export let ...` / `export var ...` / `export { ... }` / re-export `export ... from ...`
 *   - `import * as ns from '...'` o `import nome from '...'`
 *   - `import(...)` dinamico
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const IMPORT_RE = /^import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"];?\s*$/gm;
const EXPORT_FN_RE = /^export\s+(async\s+)?function\s+([A-Za-z0-9_$]+)/gm;
const EXPORT_CONST_RE = /^export\s+const\s+([A-Za-z0-9_$]+)/gm;

function normalizeRelId(absPath) {
  return path.relative(ROOT, absPath).replaceAll('\\', '/');
}

function collectModules(entryAbsPath, visited = new Map()) {
  const id = normalizeRelId(entryAbsPath);
  if (visited.has(id)) return visited;

  const source = fs.readFileSync(entryAbsPath, 'utf8');
  const dir = path.dirname(entryAbsPath);

  // Marca subito per evitare cicli
  visited.set(id, null);

  let match;
  IMPORT_RE.lastIndex = 0;
  while ((match = IMPORT_RE.exec(source)) !== null) {
    const depAbs = path.resolve(dir, match[2]);
    collectModules(depAbs, visited);
  }

  visited.set(id, { id, absPath: entryAbsPath, source });
  return visited;
}

function transformModule(mod) {
  const dir = path.dirname(mod.absPath);
  const exportedNames = new Set();

  let code = mod.source.replace(IMPORT_RE, (_full, specifiers, relPath) => {
    const depId = normalizeRelId(path.resolve(dir, relPath));
    const cleaned = specifiers
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.replace(/\s+as\s+/, ': '))
      .join(', ');
    return `const { ${cleaned} } = __req(${JSON.stringify(depId)});`;
  });

  code = code.replace(EXPORT_FN_RE, (_full, asyncKw, name) => {
    exportedNames.add(name);
    return `${asyncKw || ''}function ${name}`;
  });

  code = code.replace(EXPORT_CONST_RE, (_full, name) => {
    exportedNames.add(name);
    return `const ${name}`;
  });

  const exportsFooter = Array.from(exportedNames)
    .map((name) => `__exp.${name} = ${name};`)
    .join('\n');

  return `${code}\n${exportsFooter}`;
}

export function buildSingleFile() {
  const htmlPath = path.join(ROOT, 'index.html');
  const cssPath = path.join(ROOT, 'styles', 'app.css');
  const entryPath = path.join(ROOT, 'src', 'main.js');

  const html = fs.readFileSync(htmlPath, 'utf8');
  const css = fs.readFileSync(cssPath, 'utf8');
  const modules = collectModules(entryPath);

  const registryEntries = [];
  for (const [id, mod] of modules.entries()) {
    const transformed = transformModule(mod);
    registryEntries.push(
      `${JSON.stringify(id)}: function(__exp, __req) {\n${transformed}\n}`
    );
  }

  const bundleJs = `(function() {
  'use strict';
  const __mods = {
${registryEntries.join(',\n')}
  };
  const __cache = {};
  function __req(id) {
    if (__cache[id]) return __cache[id];
    const exp = {};
    __cache[id] = exp;
    __mods[id](exp, __req);
    return exp;
  }
  __req(${JSON.stringify(normalizeRelId(entryPath))});
})();`;

  const outHtml = html
    .replace(
      /<link\s+rel="stylesheet"\s+href="\.\/styles\/app\.css"\s*\/?>/,
      `<style>\n${css}\n</style>`
    )
    .replace(
      /<script\s+type="module"\s+src="\.\/src\/main\.js"><\/script>/,
      `<script>\n${bundleJs}\n</script>`
    );

  const distDir = path.join(ROOT, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const outPath = path.join(distDir, 'missione_yago_standalone.html');
  fs.writeFileSync(outPath, outHtml, 'utf8');

  return { outPath, bundleJs, outHtml, moduleCount: modules.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = buildSingleFile();
  console.log(`Generato ${normalizeRelId(res.outPath)} (${res.moduleCount} moduli, ${Buffer.byteLength(res.outHtml, 'utf8')} byte)`);
}

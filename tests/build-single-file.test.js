import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSingleFile } from '../scripts/build-single-file.mjs';

test('D5 / BUILD: genera dist/missione_yago_standalone.html valido, offline e senza dipendenze esterne', () => {
  const res = buildSingleFile();
  assert.ok(fs.existsSync(res.outPath));
  assert.ok(res.moduleCount >= 10);

  // Nessun riferimento esterno a CSS o JS
  assert.equal(/<link\s+rel="stylesheet"/.test(res.outHtml), false);
  assert.equal(/<script\s+type="module"/.test(res.outHtml), false);
  assert.equal(/<style>/.test(res.outHtml), true);
  assert.equal(/<script>/.test(res.outHtml), true);

  // Verifica sintassi JavaScript del bundle generato
  assert.doesNotThrow(() => {
    // eslint-disable-next-line no-new-func
    new Function(res.bundleJs);
  });
});

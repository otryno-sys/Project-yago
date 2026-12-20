import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSettings, sanitizeSettings, parseStrictInteger } from '../src/core/validation.js';
import {
  createPinRecord,
  hasPinConfigured,
  verifyPin,
  prepareNewPin,
  preparePinChange,
} from '../src/core/auth.js';

test('VAL-01: rifiuta NaN, stringhe vuote, negativi, decimali, fuori range e jp=0', () => {
  assert.equal(parseStrictInteger(''), null);
  assert.equal(parseStrictInteger('1.5'), null);
  assert.equal(parseStrictInteger(NaN), null);
  assert.equal(parseStrictInteger(1.5), null);

  const bad = validateSettings({ sw: 60, red: -5, all: 1.5, jp: 0, jn: 9999 });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.red);
  assert.ok(bad.errors.all);
  assert.ok(bad.errors.jp);
  assert.ok(bad.errors.jn);
});

test('VAL-02: rifiuta red > sw (minuti ridotti maggiori dei minuti completi)', () => {
  const res = validateSettings({ sw: 30, red: 45, all: 60, jp: 5, jn: 2 });
  assert.equal(res.ok, false);
  assert.ok(res.errors.red);
});

test('VAL-03: accetta impostazioni valide e intere nei limiti', () => {
  const res = validateSettings({ sw: '45', red: '20', all: '60', jp: '5', jn: '3' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.value, { sw: 45, red: 20, all: 60, jp: 5, jn: 3 });
});

test('VAL-04: sanitizeSettings corregge valori corrotti preservando quelli validi', () => {
  const { settings, warnings } = sanitizeSettings({ sw: 50, red: 80, all: null, jp: 0, jn: 3 });
  assert.equal(settings.sw, 50);
  assert.equal(settings.red, 50); // clampato a sw
  assert.equal(settings.all, 60); // default
  assert.equal(settings.jp, 5);   // default
  assert.equal(settings.jn, 3);   // preservato
  assert.ok(warnings.length >= 3);
});

test('PIN-01: creazione PIN richiede 4 cifre e conferma coincidente', () => {
  assert.equal(prepareNewPin('12', '12').ok, false);
  assert.equal(prepareNewPin('12ab', '12ab').ok, false);
  assert.equal(prepareNewPin('1234', '1235').ok, false);

  const ok = prepareNewPin('1234', '1234');
  assert.equal(ok.ok, true);
  assert.ok(ok.record.pinHash);
  assert.notEqual(ok.record.pinHash, '1234');
  assert.equal(verifyPin('1234', ok.record), true);
  assert.equal(verifyPin('0000', ok.record), false);
});

test('PIN-02 (regressione BUG-08): cambio PIN fallito o annullato preserva il vecchio PIN', () => {
  const initial = { sw: 60, ...createPinRecord('1234', 'fixedsalt') };
  assert.equal(hasPinConfigured(initial), true);

  // Tentativo fallito: il vecchio PIN resta intatto
  const failed = preparePinChange(initial, '5678', '5679');
  assert.equal(failed.ok, false);
  assert.equal(verifyPin('1234', failed.settings), true);
  assert.equal(verifyPin('5678', failed.settings), false);

  // Cambio valido: solo ora sostituisce il PIN
  const changed = preparePinChange(initial, '5678', '5678');
  assert.equal(changed.ok, true);
  assert.equal(verifyPin('5678', changed.settings), true);
  assert.equal(verifyPin('1234', changed.settings), false);
});

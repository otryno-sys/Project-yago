import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStorage, createStorage, STORAGE_ERRORS } from '../src/data/storage.js';
import { runMigrationIfNeeded, normalizeLegacyWeekKey } from '../src/data/migration.js';
import { SCHEMA_VERSION, STORAGE_KEYS } from '../src/core/config.js';
import { verifyPin } from '../src/core/auth.js';
import { getDailySwitchBalance } from '../src/core/minutes.js';

function makeLegacyWeek(overrides = {}) {
  const d = Array.from({ length: 7 }, () => ({ dn: {}, j: 0, s: [0, 0, 0, 0] }));
  for (const [idx, val] of Object.entries(overrides)) {
    d[Number(idx)] = val;
  }
  return { d };
}

test('MIG-01: migra impostazioni, PIN e settimane legacy senza eliminare le chiavi originali', () => {
  const legacySettings = { sw: 50, red: 25, jp: 6, jn: 3, all: 75, pin: '4321' };
  const legacyWeek = makeLegacyWeek({
    0: { dn: { mat: true, blo: true, pre: true }, j: 1, s: [1, 1, 0, 1] },
    2: { dn: { mat: true }, j: 2, s: [1, 1, 1, 1] },
  });

  const mem = createMemoryStorage({
    ys: JSON.stringify(legacySettings),
    'yw2026-4-6': JSON.stringify(legacyWeek),
  });
  const storage = createStorage(mem);

  const res = runMigrationIfNeeded(storage, () => Date.UTC(2026, 3, 10, 12, 0, 0));
  assert.equal(res.ok, true);
  assert.equal(res.migrated, true);
  assert.deepEqual(res.migratedWeeks, ['2026-04-06']);
  assert.equal(res.warnings.length, 0);

  // Le chiavi legacy originali NON devono essere state modificate né cancellate
  assert.equal(mem.getItem('ys'), JSON.stringify(legacySettings));
  assert.equal(mem.getItem('yw2026-4-6'), JSON.stringify(legacyWeek));

  // Verifica impostazioni v2 + PIN migrato in hash
  const v2Settings = storage.readJson(STORAGE_KEYS.SETTINGS).data;
  assert.equal(v2Settings.sw, 50);
  assert.equal(v2Settings.red, 25);
  assert.equal(v2Settings.jp, 6);
  assert.equal(v2Settings.jn, 3);
  assert.equal(v2Settings.all, 75);
  assert.equal(v2Settings.pin, undefined);
  assert.equal(verifyPin('4321', v2Settings), true);
  assert.equal(verifyPin('0000', v2Settings), false);

  // Verifica settimana v2 migrata fedelmente
  const v2Week = storage.readJson('yago_week_2026-04-06').data;
  assert.equal(v2Week.weekKey, '2026-04-06');
  assert.deepEqual(v2Week.days[0].dn, { mat: true, blo: true, pre: true });
  assert.equal(v2Week.days[0].j, 1);
  assert.deepEqual(v2Week.days[0].s, [1, 1, 0, 1]);
  assert.equal(v2Week.days[0].switchUsedSeconds, 0);
  assert.equal(v2Week.days[2].j, 2);
  assert.deepEqual(v2Week.days[2].s, [1, 1, 1, 1]);

  // Verifica meta
  const meta = storage.readJson(STORAGE_KEYS.META).data;
  assert.equal(meta.schemaVersion, SCHEMA_VERSION);
  assert.equal(meta.migratedFromLegacy, true);
});

test('MIG-02: idempotenza - una seconda esecuzione non ripete né sovrascrive i dati v2', () => {
  const mem = createMemoryStorage({
    ys: JSON.stringify({ sw: 60, red: 30, jp: 5, jn: 2, all: 60, pin: '1234' }),
    'yw2026-4-6': JSON.stringify(makeLegacyWeek({ 0: { dn: { blo: true }, j: 0, s: [1, 0, 0, 0] } })),
  });
  const storage = createStorage(mem);

  const first = runMigrationIfNeeded(storage);
  assert.equal(first.ok, true);
  assert.equal(first.migrated, true);

  // Modifica i dati v2 dopo la migrazione
  const week = storage.readJson('yago_week_2026-04-06').data;
  week.days[0].dn.pre = true;
  week.days[0].switchUsedSeconds = 900;
  storage.writeJson('yago_week_2026-04-06', week);

  // Riesegui la migrazione: deve risultare già aggiornata e non toccare v2
  const second = runMigrationIfNeeded(storage);
  assert.equal(second.ok, true);
  assert.equal(second.migrated, false);
  assert.equal(second.alreadyUpToDate, true);

  const after = storage.readJson('yago_week_2026-04-06').data;
  assert.equal(after.days[0].dn.pre, true);
  assert.equal(after.days[0].switchUsedSeconds, 900);
});

test('MIG-03: dati legacy corrotti non vengono eliminati e producono avvisi chiari', () => {
  const mem = createMemoryStorage({
    ys: JSON.stringify({ sw: null, red: 90, jp: 0, jn: 2, all: 60, pin: '' }),
    'yw2026-4-6': '{json rotto',
    'yw2026-2-31': JSON.stringify(makeLegacyWeek()), // data inesistente
  });
  const storage = createStorage(mem);

  const res = runMigrationIfNeeded(storage);
  assert.equal(res.ok, true);
  assert.ok(res.warnings.length >= 3);
  assert.ok(res.skippedKeys.includes('yw2026-4-6'));
  assert.ok(res.skippedKeys.includes('yw2026-2-31'));

  // Le chiavi corrotte sorgenti restano intatte per recupero
  assert.equal(mem.getItem('yw2026-4-6'), '{json rotto');
  assert.ok(mem.getItem('yw2026-2-31'));

  // Impostazioni sanitizzate correttamente
  const s = storage.readJson(STORAGE_KEYS.SETTINGS).data;
  assert.equal(s.sw, 60);
  assert.equal(s.red, 60); // clampato a sw
  assert.equal(s.jp, 5);   // default
});

test('MIG-04: normalizeLegacyWeekKey gestisce date valide e rifiuta date invalide', () => {
  assert.equal(normalizeLegacyWeekKey('yw2026-4-6'), '2026-04-06');
  assert.equal(normalizeLegacyWeekKey('yw2025-12-29'), '2025-12-29');
  assert.equal(normalizeLegacyWeekKey('yw2026-2-30'), null);
  assert.equal(normalizeLegacyWeekKey('not-a-week'), null);
});

test('STO-01 / STO-02: gestione errori QuotaExceededError e JSON corrotto', () => {
  const quotaMem = createMemoryStorage({}, {
    onSetItem() {
      const e = new Error('Quota exceeded');
      e.name = 'QuotaExceededError';
      throw e;
    },
  });
  const quotaStorage = createStorage(quotaMem);
  const writeRes = quotaStorage.writeJson('test', { a: 1 });
  assert.equal(writeRes.ok, false);
  assert.equal(writeRes.errorCode, STORAGE_ERRORS.QUOTA_EXCEEDED);

  const corruptMem = createMemoryStorage({ broken: '{oops' });
  const corruptStorage = createStorage(corruptMem);
  const readRes = corruptStorage.readJson('broken');
  assert.equal(readRes.ok, false);
  assert.equal(readRes.errorCode, STORAGE_ERRORS.CORRUPTED_JSON);
  assert.equal(corruptMem.getItem('broken'), '{oops'); // non sovrascritto
});

test('VER-02: migrazione v1->v2 riconosce dn.ric=true come Switch già completata e preserva giorni non completati', () => {
  const legacySettings = { sw: 50, red: 20, jp: 5, jn: 2, all: 70, pin: '2468' };
  const legacyWeek = makeLegacyWeek({
    // Lunedì: missione completa + Switch già fatta (dn.ric=true) -> 50 min già usati
    0: { dn: { mat: true, blo: true, pre: true, ric: true }, j: 1, s: [1, 1, 1, 1] },
    // Martedì: missione incompleta + Switch già fatta (dn.ric=true) -> 20 min già usati
    1: { dn: { mat: true, ric: true }, j: 0, s: [1, 0, 0, 0] },
    // Mercoledì: missione completa ma Switch NON fatta -> 0 usati, 50 min disponibili
    2: { dn: { blo: true, pre: true }, j: 2, s: [0, 1, 0, 0] },
    // Domenica: Switch già fatta con 8 min di stelle (5+2+1) -> 8 min già usati
    6: { dn: { org: true, ric: true }, j: 0, s: [0, 0, 0, 0] },
  });

  const mem = createMemoryStorage({
    ys: JSON.stringify(legacySettings),
    'yw2026-4-6': JSON.stringify(legacyWeek),
  });
  const storage = createStorage(mem);

  const res = runMigrationIfNeeded(storage);
  assert.equal(res.ok, true);
  assert.equal(res.migrated, true);

  const v2Settings = storage.readJson(STORAGE_KEYS.SETTINGS).data;
  const v2Week = storage.readJson('yago_week_2026-04-06').data;

  // Lunedì (dn.ric=true, missione completa -> 50 min = 3000 s già consumati, impossibile riavviare)
  const monBal = getDailySwitchBalance(0, v2Week, v2Settings);
  assert.equal(v2Week.days[0].switchUsedSeconds, 3000);
  assert.equal(monBal.remainingSeconds, 0);
  assert.equal(monBal.canStart, false);
  assert.equal(v2Week.days[0].j, 1);
  assert.deepEqual(v2Week.days[0].s, [1, 1, 1, 1]);

  // Martedì (dn.ric=true, missione incompleta -> 20 min = 1200 s già consumati)
  const tueBal = getDailySwitchBalance(1, v2Week, v2Settings);
  assert.equal(v2Week.days[1].switchUsedSeconds, 1200);
  assert.equal(tueBal.remainingSeconds, 0);
  assert.equal(tueBal.canStart, false);

  // Mercoledì (dn.ric assente, missione completa -> 0 usati, tutti i 50 min disponibili)
  const wedBal = getDailySwitchBalance(2, v2Week, v2Settings);
  assert.equal(v2Week.days[2].switchUsedSeconds, 0);
  assert.equal(wedBal.remainingSeconds, 3000);
  assert.equal(wedBal.canStart, true);
  assert.equal(v2Week.days[2].j, 2);

  // Domenica (dn.ric=true, 8 min di stelle = 480 s già consumati)
  const sunBal = getDailySwitchBalance(6, v2Week, v2Settings);
  assert.equal(v2Week.days[6].switchUsedSeconds, 480);
  assert.equal(sunBal.remainingSeconds, 0);
  assert.equal(sunBal.canStart, false);

  // Chiavi legacy originali intatte
  assert.equal(mem.getItem('ys'), JSON.stringify(legacySettings));
  assert.equal(mem.getItem('yw2026-4-6'), JSON.stringify(legacyWeek));

  // Seconda migrazione non sottrae nuovamente minuti
  runMigrationIfNeeded(storage);
  assert.equal(storage.readJson('yago_week_2026-04-06').data.days[0].switchUsedSeconds, 3000);
});


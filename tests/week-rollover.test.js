import test from 'node:test';
import assert from 'node:assert/strict';
import { getDayIndex, getWeekKey, loadOrCreateWeek, saveWeek } from '../src/core/missions.js';
import { createMemoryStorage, createStorage } from '../src/data/storage.js';

test('WK-01 / WK-02: calcolo chiave settimana ISO (lunedì) anche su cambi mese e anno', () => {
  // Lunedì 6 aprile 2026
  assert.equal(getDayIndex(new Date(2026, 3, 6, 10, 0)), 0);
  assert.equal(getWeekKey(new Date(2026, 3, 6, 10, 0)), '2026-04-06');

  // Domenica 12 aprile 2026 -> stessa settimana 2026-04-06
  assert.equal(getDayIndex(new Date(2026, 3, 12, 23, 59)), 6);
  assert.equal(getWeekKey(new Date(2026, 3, 12, 23, 59)), '2026-04-06');

  // Lunedì 13 aprile 2026 00:01 -> nuova settimana 2026-04-13
  assert.equal(getDayIndex(new Date(2026, 3, 13, 0, 1)), 0);
  assert.equal(getWeekKey(new Date(2026, 3, 13, 0, 1)), '2026-04-13');

  // Cambio anno: mercoledì 31 dicembre 2025 -> lunedì 2025-12-29
  assert.equal(getWeekKey(new Date(2025, 11, 31, 15, 0)), '2025-12-29');
  // Domenica 4 gennaio 2026 -> ancora 2025-12-29
  assert.equal(getWeekKey(new Date(2026, 0, 4, 22, 0)), '2025-12-29');
  // Lunedì 5 gennaio 2026 -> 2026-01-05
  assert.equal(getWeekKey(new Date(2026, 0, 5, 8, 0)), '2026-01-05');
});

test('WK-03: cambio settimana a mezzanotte preserva intatta la settimana precedente', () => {
  const storage = createStorage(createMemoryStorage());

  const sunKey = getWeekKey(new Date(2026, 3, 12, 23, 59));
  const w1 = loadOrCreateWeek(storage, sunKey).week;
  w1.days[6].dn.org = true;
  w1.days[6].switchUsedSeconds = 600;
  saveWeek(storage, w1);

  const monKey = getWeekKey(new Date(2026, 3, 13, 0, 1));
  assert.notEqual(sunKey, monKey);

  const w2 = loadOrCreateWeek(storage, monKey).week;
  assert.equal(w2.weekKey, '2026-04-13');
  assert.equal(w2.days[6].switchUsedSeconds, 0);

  // La settimana precedente è ancora intatta in storage
  const reloadedW1 = loadOrCreateWeek(storage, sunKey).week;
  assert.equal(reloadedW1.days[6].dn.org, true);
  assert.equal(reloadedW1.days[6].switchUsedSeconds, 600);
});

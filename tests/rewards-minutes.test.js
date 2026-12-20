import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, getDayHeader } from '../src/core/config.js';
import { createBlankWeek } from '../src/core/validation.js';
import { isMissionComplete, markActivityDone, toggleStar } from '../src/core/missions.js';
import { computeWeeklyStars, getSwitchCardText, getWeeklyStarsMessage } from '../src/core/rewards.js';
import {
  getDailySwitchBalance,
  recordSwitchUsage,
  resetDailySwitchUsage,
} from '../src/core/minutes.js';

test('D1 / REW-01: nei feriali bastano SOLO BLOCCO GIOCHI e PREPARAZIONE per sbloccare Switch piena', () => {
  const week = createBlankWeek('2026-04-06');
  // Nessuna spunta su mat, pom, tor!
  markActivityDone(week, 0, 'blo', true);
  assert.equal(isMissionComplete(0, week.days[0]), false);

  markActivityDone(week, 0, 'pre', true);
  assert.equal(isMissionComplete(0, week.days[0]), true);

  const bal = getDailySwitchBalance(0, week, DEFAULT_SETTINGS);
  assert.equal(bal.earnedMinutes, 60);
  assert.equal(bal.remainingSeconds, 3600);
  assert.equal(bal.canStart, true);
});

test('D1 / REW-02: nei feriali con solo mat/pom/tor ma senza blo/pre la Switch resta ridotta', () => {
  const week = createBlankWeek('2026-04-06');
  markActivityDone(week, 1, 'mat', true);
  markActivityDone(week, 1, 'pom', true);
  markActivityDone(week, 1, 'tor', true);

  assert.equal(isMissionComplete(1, week.days[1]), false);
  const bal = getDailySwitchBalance(1, week, DEFAULT_SETTINGS);
  assert.equal(bal.earnedMinutes, 30);
  assert.equal(bal.remainingSeconds, 1800);
});

test('REW-03: sabato richiede compiti (pom) e scout (tor)', () => {
  const week = createBlankWeek('2026-04-06');
  markActivityDone(week, 5, 'pom', true);
  assert.equal(isMissionComplete(5, week.days[5]), false);

  markActivityDone(week, 5, 'tor', true);
  assert.equal(isMissionComplete(5, week.days[5]), true);
  assert.equal(getDailySwitchBalance(5, week, DEFAULT_SETTINGS).earnedMinutes, 60);
});

test('D2 / REW-04 / REW-05: domenica usa i minuti guadagnati senza richiedere altre missioni', () => {
  const week = createBlankWeek('2026-04-06');
  // 0 stelle -> 0 minuti, pulsante non avviabile
  const emptySun = getDailySwitchBalance(6, week, DEFAULT_SETTINGS);
  assert.equal(emptySun.earnedMinutes, 0);
  assert.equal(emptySun.canStart, false);

  // Aggiunge 3 stelle lunedì (+2, +1, +1 = 4 minuti), nessuna missione domenica spuntata
  toggleStar(week, 0, 0);
  toggleStar(week, 0, 1);
  toggleStar(week, 0, 2);

  const partialSun = getDailySwitchBalance(6, week, DEFAULT_SETTINGS);
  assert.equal(partialSun.missionComplete, true);
  assert.equal(partialSun.earnedMinutes, 4);
  assert.equal(partialSun.remainingSeconds, 240);
  assert.equal(partialSun.canStart, true);

  // Tutte le 20 stelle -> settings.all (anche personalizzato es. 75 min)
  for (let d = 0; d < 5; d++) {
    for (let s = 0; s < 4; s++) {
      week.days[d].s[s] = 1;
    }
  }
  const customSettings = { ...DEFAULT_SETTINGS, all: 75 };
  const fullSun = getDailySwitchBalance(6, week, customSettings);
  assert.equal(fullSun.allStarsEarned, true);
  assert.equal(fullSun.earnedMinutes, 75);
  assert.match(getWeeklyStarsMessage(fullSun.starsSummary, customSettings), /75 minuti/);
});

test('REW-07: testi intestazione e card riflettono dinamicamente i parametri Adulti', () => {
  const custom = { ...DEFAULT_SETTINGS, sw: 45, red: 20 };
  assert.match(getDayHeader(0, custom), /45 minuti/);
  const week = createBlankWeek('2026-04-06');
  const bal = getDailySwitchBalance(0, week, custom);
  assert.match(getSwitchCardText(0, bal, custom), /20 minuti/);
  assert.match(getSwitchCardText(0, bal, custom), /45 minuti/);
});

test('MIN-01 / MIN-02 / MIN-03 / MIN-04: saldo affidabile, niente riavvii infiniti né minuti gratuiti', () => {
  const week = createBlankWeek('2026-04-06');

  // 1. Gioca 30 min con missione incompleta (red = 30)
  recordSwitchUsage(week, 0, 1800);
  let bal = getDailySwitchBalance(0, week, DEFAULT_SETTINGS);
  assert.equal(bal.remainingSeconds, 0);
  assert.equal(bal.canStart, false);
  assert.equal(bal.exhausted, true);

  // 2. Poi completa blo + pre -> quota sale a 60 min, ma restano solo 30 min (mai 60!)
  markActivityDone(week, 0, 'blo', true);
  markActivityDone(week, 0, 'pre', true);
  bal = getDailySwitchBalance(0, week, DEFAULT_SETTINGS);
  assert.equal(bal.earnedMinutes, 60);
  assert.equal(bal.usedSeconds, 1800);
  assert.equal(bal.remainingSeconds, 1800);
  assert.equal(bal.canStart, true);

  // 3. Completa gli altri 30 min -> saldo esaurito, impossibile riavviare
  recordSwitchUsage(week, 0, 1800);
  bal = getDailySwitchBalance(0, week, DEFAULT_SETTINGS);
  assert.equal(bal.remainingSeconds, 0);
  assert.equal(bal.canStart, false);

  // 4. Deseleziona una spunta -> remaining resta 0 (mai negativo)
  markActivityDone(week, 0, 'pre', false);
  bal = getDailySwitchBalance(0, week, DEFAULT_SETTINGS);
  assert.equal(bal.remainingSeconds, 0);

  // 5. Ripristino da Area Adulti
  resetDailySwitchUsage(week, 0);
  bal = getDailySwitchBalance(0, week, DEFAULT_SETTINGS);
  assert.equal(bal.usedSeconds, 0);
  assert.equal(bal.remainingSeconds, 1800);
});

test('computeWeeklyStars ignora eventuali giorni oltre venerdì', () => {
  const week = createBlankWeek('2026-04-06');
  week.days[5].s = [1, 1, 1, 1]; // sabato non conta
  week.days[6].s = [1, 1, 1, 1]; // domenica non conta
  const summary = computeWeeklyStars(week);
  assert.equal(summary.stars, 0);
  assert.equal(summary.extraMinutes, 0);
});

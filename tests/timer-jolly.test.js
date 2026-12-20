import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, SWITCH_WARNING_SECONDS } from '../src/core/config.js';
import { createBlankWeek } from '../src/core/validation.js';
import { createMemoryStorage, createStorage } from '../src/data/storage.js';
import { createFakePlatform } from '../src/platform/platform.js';
import { createTimerController } from '../src/core/timer.js';
import { commitJollyConsumption, getJollyStatus, restoreOneJolly } from '../src/core/jolly.js';
import { getDailySwitchBalance, recordSwitchUsage } from '../src/core/minutes.js';
import { markActivityDone } from '../src/core/missions.js';

function createHarness(startMs = 1_700_000_000_000) {
  let now = startMs;
  const mem = createMemoryStorage();
  const storage = createStorage(mem);
  const platform = createFakePlatform();
  const week = createBlankWeek('2026-04-06');
  const settings = { ...DEFAULT_SETTINGS };

  const makeController = () =>
    createTimerController({
      storage,
      clock: () => now,
      platform,
      onCommitSwitchSeconds: (_wk, dayIdx, delta) => recordSwitchUsage(week, dayIdx, delta),
      onCommitJolly: (_wk, dayIdx) => commitJollyConsumption(week, dayIdx, settings),
      onMarkActivityDone: (_wk, dayIdx, actId) => markActivityDone(week, dayIdx, actId, true),
    });

  return {
    get now() { return now; },
    advanceSec(sec) { now += sec * 1000; },
    mem,
    storage,
    platform,
    week,
    settings,
    makeController,
  };
}

test('TMR-01 / TMR-02 / TMR-06: Switch 60 min, avviso 5 min, scadenza naturale, Wake Lock rilasciato', () => {
  const h = createHarness();
  markActivityDone(h.week, 0, 'blo', true);
  markActivityDone(h.week, 0, 'pre', true);
  const ctrl = h.makeController();

  const started = ctrl.start({
    type: 'switch',
    weekKey: '2026-04-06',
    dayIndex: 0,
    activityId: 'ric',
    label: 'Switch',
    totalSeconds: 3600,
    warnAtSeconds: SWITCH_WARNING_SECONDS,
    warnMessage: 'Mancano 5 minuti!',
    endMessage: 'Tempo finito!',
    endBeeps: 5,
  });
  assert.equal(started.ok, true);
  assert.equal(h.platform.wakeLockActive, true);

  // Avanza di 55 min -> scatta avviso 5 min una sola volta
  h.advanceSec(55 * 60);
  let snap = ctrl.evaluate();
  assert.equal(snap.warned, true);
  assert.equal(snap.remainingSeconds, 300);
  assert.equal(h.platform.events.filter((e) => e.type === 'beep').length, 1);

  h.advanceSec(10);
  ctrl.evaluate();
  assert.equal(h.platform.events.filter((e) => e.type === 'beep').length, 1);

  // Scadenza naturale a 60 min
  h.advanceSec(290);
  snap = ctrl.evaluate();
  assert.equal(snap.status, 'finished');
  assert.equal(snap.remainingSeconds, 0);
  assert.equal(h.platform.wakeLockActive, false);

  // Saldo minuti aggiornato esattamente a 3600 s (impossibile riavviare)
  const bal = getDailySwitchBalance(0, h.week, h.settings);
  assert.equal(bal.usedSeconds, 3600);
  assert.equal(bal.remainingSeconds, 0);
  assert.equal(bal.canStart, false);

  // Click su "Fatto ✔"
  ctrl.completeAndClose(true);
  assert.equal(h.week.days[0].dn.ric, true);
  assert.equal(ctrl.isActive(), false);
});

test('TMR-04 / TMR-05: pausa, ripresa e interruzione confermata (stop) scalano solo i secondi reali', () => {
  const h = createHarness();
  markActivityDone(h.week, 0, 'blo', true);
  markActivityDone(h.week, 0, 'pre', true);
  const ctrl = h.makeController();

  ctrl.start({
    type: 'switch',
    weekKey: '2026-04-06',
    dayIndex: 0,
    activityId: 'ric',
    label: 'Switch',
    totalSeconds: 3600,
  });

  // Gioca 10 minuti, poi mette in pausa per 20 minuti
  h.advanceSec(600);
  assert.equal(ctrl.pause().ok, true);
  assert.equal(h.platform.wakeLockActive, false);

  h.advanceSec(1200); // tempo in pausa non deve consumare minuti!
  assert.equal(ctrl.resume().ok, true);
  assert.equal(h.platform.wakeLockActive, true);

  // Gioca altri 5 minuti, poi ferma (Stop confermato)
  h.advanceSec(300);
  const stopRes = ctrl.stop();
  assert.equal(stopRes.ok, true);
  assert.equal(stopRes.committedSwitchSeconds, 900); // 10 + 5 = 15 min esatti
  assert.equal(h.platform.wakeLockActive, false);

  const bal = getDailySwitchBalance(0, h.week, h.settings);
  assert.equal(bal.usedSeconds, 900);
  assert.equal(bal.remainingSeconds, 2700); // 45 min rimasti
});

test('RES-01 / RES-02: chiusura e riapertura durante sessione e dopo scadenza', () => {
  const h = createHarness();
  markActivityDone(h.week, 0, 'blo', true);
  markActivityDone(h.week, 0, 'pre', true);

  // Avvio nella prima istanza
  const ctrl1 = h.makeController();
  ctrl1.start({
    type: 'switch',
    weekKey: '2026-04-06',
    dayIndex: 0,
    activityId: 'ric',
    label: 'Switch',
    totalSeconds: 1800,
  });

  // App chiusa per 10 minuti -> nuova istanza riaperta
  h.advanceSec(600);
  const ctrl2 = h.makeController();
  const restored = ctrl2.restore();
  assert.equal(restored.status, 'running');
  assert.equal(restored.remainingSeconds, 1200);
  assert.equal(h.platform.wakeLockActive, true);

  // App chiusa ancora per 30 minuti (oltre la scadenza!) -> nuova istanza riaperta
  h.advanceSec(1800);
  const ctrl3 = h.makeController();
  const finished = ctrl3.restore();
  assert.equal(finished.status, 'finished');
  assert.equal(finished.remainingSeconds, 0);
  // Contabilizza esattamente 1800 s, non 2400 s!
  assert.equal(h.week.days[0].switchUsedSeconds, 1800);
});

test('RES-05: visibilitychange riacquisisce Wake Lock quando app torna in primo piano', () => {
  const h = createHarness();
  const ctrl = h.makeController();
  ctrl.start({
    type: 'activity',
    weekKey: '2026-04-06',
    dayIndex: 0,
    activityId: 'blo',
    label: 'BLOCCO GIOCHI',
    totalSeconds: 600,
  });

  // Simula rilascio del browser in background
  h.platform.releaseWakeLock();
  assert.equal(h.platform.wakeLockActive, false);

  h.advanceSec(120);
  const snap = ctrl.handleVisibilityChange(true);
  assert.equal(snap.remainingSeconds, 480);
  assert.equal(h.platform.wakeLockActive, true);
});

test('D3 / JOL-01 / JOL-02: Jolly annullato entro 10s non consuma gettoni; dopo 10s consuma 1 sola volta', () => {
  const h = createHarness();
  const ctrl = h.makeController();

  // 1. Avvia Jolly e annulla dopo 4 secondi -> 0 consumati
  const s1 = ctrl.start({
    type: 'jolly',
    weekKey: '2026-04-06',
    dayIndex: 0,
    label: 'Pausa Jolly',
    totalSeconds: 300,
  });
  assert.equal(s1.ok, true);
  assert.equal(h.week.days[0].j, 0);
  assert.equal(s1.snapshot.canCancelGrace, true);

  h.advanceSec(4);
  const cancelRes = ctrl.cancelJollyGrace();
  assert.equal(cancelRes.ok, true);
  assert.equal(h.week.days[0].j, 0);
  assert.equal(ctrl.isActive(), false);

  // 2. Avvia Jolly, doppio tap bloccato, dopo 10 secondi consuma esattamente 1 gettone
  const s2 = ctrl.start({
    type: 'jolly',
    weekKey: '2026-04-06',
    dayIndex: 0,
    label: 'Pausa Jolly',
    totalSeconds: 300,
  });
  assert.equal(s2.ok, true);

  // Doppio tap mentre già attivo -> rifiutato!
  const doubleTap = ctrl.start({
    type: 'jolly',
    weekKey: '2026-04-06',
    dayIndex: 0,
    label: 'Pausa Jolly',
    totalSeconds: 300,
  });
  assert.equal(doubleTap.ok, false);
  assert.equal(doubleTap.reason, 'TIMER_ALREADY_ACTIVE');

  h.advanceSec(10);
  const afterGrace = ctrl.evaluate();
  assert.equal(afterGrace.jollyCommitted, true);
  assert.equal(afterGrace.canCancelGrace, false);
  assert.equal(h.week.days[0].j, 1);

  // Tentativo di annullare dopo la finestra -> rifiutato
  assert.equal(ctrl.cancelJollyGrace().ok, false);

  // Ulteriori tick e scadenza naturale -> NON consuma un secondo gettone!
  h.advanceSec(290);
  const endSnap = ctrl.evaluate();
  assert.equal(endSnap.status, 'finished');
  assert.equal(h.week.days[0].j, 1);

  // Correzione Area Adulti: restituisce 1 Jolly
  const restored = restoreOneJolly(h.week, 0);
  assert.equal(restored.ok, true);
  assert.equal(getJollyStatus(h.week.days[0], h.settings).used, 0);
});

test('D3 / JOL-REOPEN: chiusura e riapertura durante e dopo la finestra di grazia Jolly', () => {
  const h = createHarness();
  const ctrl1 = h.makeController();

  ctrl1.start({
    type: 'jolly',
    weekKey: '2026-04-06',
    dayIndex: 0,
    label: 'Pausa Jolly',
    totalSeconds: 300,
  });

  // Chiusa e riaperta dopo 5 secondi -> ancora in finestra di grazia, non consumato!
  h.advanceSec(5);
  const ctrl2 = h.makeController();
  const snapMid = ctrl2.restore();
  assert.equal(snapMid.jollyCommitted, false);
  assert.equal(snapMid.canCancelGrace, true);
  assert.equal(snapMid.graceRemainingSeconds, 5);
  assert.equal(h.week.days[0].j, 0);

  // Chiusa e riaperta dopo altri 10 secondi (totale 15 s) -> consumato 1 volta
  h.advanceSec(10);
  const ctrl3 = h.makeController();
  const snapAfter = ctrl3.restore();
  assert.equal(snapAfter.jollyCommitted, true);
  assert.equal(snapAfter.canCancelGrace, false);
  assert.equal(h.week.days[0].j, 1);
});

test('VER-01: orologio spostato indietro durante timer Switch non aumenta mai il residuo né regala minuti', () => {
  const h = createHarness(new Date(2026, 3, 8, 17, 0, 0).getTime());
  markActivityDone(h.week, 2, 'blo', true);
  markActivityDone(h.week, 2, 'pre', true);
  const ctrl = h.makeController();

  ctrl.start({
    type: 'switch',
    weekKey: '2026-04-06',
    dayIndex: 2,
    activityId: 'ric',
    label: 'Switch',
    totalSeconds: 1800,
  });

  // Trascorsi 10 minuti -> restano 20 minuti (1200 s)
  h.advanceSec(600);
  let snap = ctrl.evaluate();
  assert.equal(snap.remainingSeconds, 1200);

  // Orologio spostato INDIETRO di 30 minuti -> deve restare 1200 s (mai 3000 s né 1800 s!)
  h.advanceSec(-1800);
  snap = ctrl.evaluate();
  assert.equal(snap.remainingSeconds, 1200);
  assert.ok(snap.remainingSeconds <= snap.totalSeconds);

  // Anche mettendo in pausa subito dopo, pausedRemainingMs resta 1200 s
  const p = ctrl.pause();
  assert.equal(p.ok, true);
  assert.equal(p.snapshot.remainingSeconds, 1200);

  // Ripresa e altri 20 minuti -> completa e contabilizza esattamente 1800 s
  ctrl.resume();
  h.advanceSec(1200);
  snap = ctrl.evaluate();
  assert.equal(snap.status, 'finished');
  assert.equal(h.week.days[2].switchUsedSeconds, 1800);
});

test('VER-01: orologio spostato avanti (+2h) e riapertura dopo spostamento indietro', () => {
  const h = createHarness(new Date(2026, 3, 8, 17, 0, 0).getTime());
  const ctrl1 = h.makeController();
  ctrl1.start({
    type: 'switch',
    weekKey: '2026-04-06',
    dayIndex: 3,
    activityId: 'ric',
    label: 'Switch',
    totalSeconds: 1800,
  });

  // Trascorsi 5 minuti e salvati in storage via evaluate (lastPersistedAt >= 5s)
  h.advanceSec(300);
  ctrl1.evaluate();

  // Chiusura app, orologio portato indietro di 1 ora, riapertura app
  h.advanceSec(-3600);
  const ctrl2 = h.makeController();
  const restored = ctrl2.restore();
  assert.equal(restored.status, 'running');
  assert.equal(restored.remainingSeconds, 1500); // resta 25 min, non cresce mai!

  // Orologio portato avanti di 2 ore -> scade e contabilizza esattamente 1800 s (mai 7200 s)
  h.advanceSec(7200);
  const done = ctrl2.evaluate();
  assert.equal(done.status, 'finished');
  assert.equal(h.week.days[3].switchUsedSeconds, 1800);
});

test('VER-01 (Jolly): orologio spostato indietro non estende la finestra di grazia di 10s', () => {
  const h = createHarness(new Date(2026, 3, 8, 17, 0, 0).getTime());
  const ctrl = h.makeController();
  ctrl.start({
    type: 'jolly',
    weekKey: '2026-04-06',
    dayIndex: 0,
    label: 'Pausa Jolly',
    totalSeconds: 300,
  });

  // Trascorsi 6 s -> restano 4 s di grazia
  h.advanceSec(6);
  let snap = ctrl.evaluate();
  assert.equal(snap.graceRemainingSeconds, 4);
  assert.equal(h.week.days[0].j, 0);

  // Orologio spostato indietro di 60 s -> restano comunque solo 4 s di grazia!
  h.advanceSec(-60);
  snap = ctrl.evaluate();
  assert.equal(snap.graceRemainingSeconds, 4);
  assert.equal(snap.canCancelGrace, true);

  // Dopo 4 s consuma regolarmente il Jolly
  h.advanceSec(4);
  snap = ctrl.evaluate();
  assert.equal(snap.jollyCommitted, true);
  assert.equal(snap.canCancelGrace, false);
  assert.equal(h.week.days[0].j, 1);
});

test('VER-04: stop Switch inferiore a 500 ms contabilizza comunque 1 secondo (mai 0 s)', () => {
  let now = new Date(2026, 3, 9, 17, 0, 0).getTime();
  const h = createHarness(now);
  const ctrl = createTimerController({
    storage: h.storage,
    clock: () => now,
    platform: h.platform,
    onCommitSwitchSeconds: (_wk, dayIdx, delta) => recordSwitchUsage(h.week, dayIdx, delta),
  });

  ctrl.start({
    type: 'switch',
    weekKey: '2026-04-06',
    dayIndex: 4,
    activityId: 'ric',
    label: 'Switch',
    totalSeconds: 600,
  });
  now += 250; // 250 ms
  const res = ctrl.stop();
  assert.equal(res.ok, true);
  assert.equal(res.committedSwitchSeconds, 1);
  assert.equal(h.week.days[4].switchUsedSeconds, 1);
});

test('Saldo / cambio giornata durante sessione: i minuti sono attribuiti al giorno di avvio', () => {
  let now = new Date(2026, 3, 6, 23, 50, 0).getTime(); // Lun 23:50
  const h = createHarness(now);
  const ctrl = createTimerController({
    storage: h.storage,
    clock: () => now,
    platform: h.platform,
    onCommitSwitchSeconds: (_wk, dayIdx, delta) => recordSwitchUsage(h.week, dayIdx, delta),
  });

  ctrl.start({
    type: 'switch',
    weekKey: '2026-04-06',
    dayIndex: 0,
    activityId: 'ric',
    label: 'Switch',
    totalSeconds: 1800,
  });
  now = new Date(2026, 3, 7, 0, 10, 0).getTime(); // Mar 00:10 (+20 min)
  ctrl.stop();
  assert.equal(h.week.days[0].switchUsedSeconds, 1200);
  assert.equal(h.week.days[1].switchUsedSeconds, 0);
});

test('AUD4-01: Stop confermato su Jolly entro 10s segnala jollyCancelledDuringGrace e non consuma gettoni', () => {
  const h = createHarness(new Date(2026, 3, 8, 17, 0, 0).getTime());
  const ctrl = h.makeController();

  // 1. Stop entro i 10s -> jollyCancelledDuringGrace = true, 0 gettoni consumati
  ctrl.start({
    type: 'jolly',
    weekKey: '2026-04-06',
    dayIndex: 0,
    label: 'Pausa Jolly',
    totalSeconds: 300,
  });
  h.advanceSec(4);
  const stopEarly = ctrl.stop();
  assert.equal(stopEarly.ok, true);
  assert.equal(stopEarly.jollyCancelledDuringGrace, true);
  assert.equal(h.week.days[0].j, 0);

  // 2. Stop dopo i 10s -> jollyCancelledDuringGrace = false, 1 gettone consumato
  ctrl.start({
    type: 'jolly',
    weekKey: '2026-04-06',
    dayIndex: 0,
    label: 'Pausa Jolly',
    totalSeconds: 300,
  });
  h.advanceSec(12);
  const stopLate = ctrl.stop();
  assert.equal(stopLate.ok, true);
  assert.equal(stopLate.jollyCancelledDuringGrace, false);
  assert.equal(h.week.days[0].j, 1);
});

test('AUD4-03: ID sessioni timer univoci anche con timestamp identici (es. rollback orologio)', () => {
  const fixedMs = new Date(2026, 3, 8, 17, 0, 0).getTime();
  const h = createHarness(fixedMs);
  const ctrl = h.makeController();

  const s1 = ctrl.start({
    type: 'jolly',
    weekKey: '2026-04-06',
    dayIndex: 0,
    label: 'Pausa Jolly',
    totalSeconds: 300,
  });
  const id1 = s1.snapshot.id;
  ctrl.cancelJollyGrace();

  // Secondo avvio allo stesso identico millisecondo -> ID diverso!
  const s2 = ctrl.start({
    type: 'jolly',
    weekKey: '2026-04-06',
    dayIndex: 0,
    label: 'Pausa Jolly',
    totalSeconds: 300,
  });
  const id2 = s2.snapshot.id;
  assert.notEqual(id1, id2);
  ctrl.cancelJollyGrace();
});



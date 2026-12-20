import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '../src/core/config.js';
import { createBlankWeek } from '../src/core/validation.js';
import { createMemoryStorage, createStorage } from '../src/data/storage.js';
import { runMigrationIfNeeded } from '../src/data/migration.js';
import { saveWeek, markActivityDone, toggleStar } from '../src/core/missions.js';
import { recordSwitchUsage } from '../src/core/minutes.js';
import {
  HISTORY_EVENT_TYPES,
  MAX_HISTORY_EVENTS,
  createHistoryLogger,
  formatItalianDate,
  formatLocalIsoDate,
  formatLocalTime,
  listWeeklySummaries,
  loadHistory,
} from '../src/core/history.js';
import { renderMainView } from '../src/ui/mainView.js';
import { renderHistoryViewHtml } from '../src/ui/historyView.js';

test('HIS-01: registrazione eventi, correttezza data/ora e ordinamento cronologico inverso', () => {
  const mem = createMemoryStorage();
  const storage = createStorage(mem);

  const t1 = new Date(2026, 3, 6, 16, 30, 0).getTime(); // Lun 6 apr 2026 16:30
  const t2 = new Date(2026, 3, 6, 17, 45, 0).getTime(); // Lun 6 apr 2026 17:45
  const t3 = new Date(2026, 3, 7, 9, 5, 0).getTime();   // Mar 7 apr 2026 09:05

  let now = t1;
  const logger = createHistoryLogger({ storage, clock: () => now });

  const r1 = logger.record({
    type: HISTORY_EVENT_TYPES.ACTIVITY_COMPLETED,
    weekKey: '2026-04-06',
    dayIndex: 0,
    summary: 'Attività completata: BLOCCO GIOCHI',
    meta: { activityId: 'blo' },
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.event.isoDate, '2026-04-06');
  assert.equal(formatLocalTime(r1.event.timestamp), '16:30');
  assert.equal(formatItalianDate('2026-04-06'), 'Lunedì 6 aprile 2026');

  now = t2;
  logger.record({
    type: HISTORY_EVENT_TYPES.SWITCH_USED,
    weekKey: '2026-04-06',
    dayIndex: 0,
    summary: 'Switch usata: 30 min',
    meta: { deltaSeconds: 1800 },
  });

  now = t3;
  logger.record({
    type: HISTORY_EVENT_TYPES.STAR_EARNED,
    weekKey: '2026-04-06',
    dayIndex: 1,
    summary: 'Stella assegnata (+2 min)',
    meta: { minutesDelta: 2 },
  });

  const grouped = logger.getGroupedByDay();
  assert.equal(grouped.ok, true);
  assert.equal(grouped.groups.length, 2);
  // Giorno più recente per primo (7 aprile prima del 6 aprile)
  assert.equal(grouped.groups[0].isoDate, '2026-04-07');
  assert.equal(grouped.groups[0].events[0].timeLabel, '09:05');
  assert.equal(grouped.groups[1].isoDate, '2026-04-06');
  // Dentro lo stesso giorno, evento più recente prima (17:45 prima di 16:30)
  assert.equal(grouped.groups[1].events[0].timeLabel, '17:45');
  assert.equal(grouped.groups[1].events[1].timeLabel, '16:30');
});

test('HIS-02: assenza di duplicazioni con dedupeKey e id ripetuti', () => {
  const storage = createStorage(createMemoryStorage());
  const now = new Date(2026, 3, 6, 18, 0, 0).getTime();
  const logger = createHistoryLogger({ storage, clock: () => now });

  const a = logger.record({
    type: HISTORY_EVENT_TYPES.JOLLY_USED,
    weekKey: '2026-04-06',
    dayIndex: 0,
    summary: 'Jolly usato (1/2)',
    dedupeKey: 'jolly:t_12345',
  });
  const b = logger.record({
    type: HISTORY_EVENT_TYPES.JOLLY_USED,
    weekKey: '2026-04-06',
    dayIndex: 0,
    summary: 'Jolly usato (1/2)',
    dedupeKey: 'jolly:t_12345',
  });

  assert.equal(a.ok, true);
  assert.equal(a.duplicate, false);
  assert.equal(b.ok, true);
  assert.equal(b.duplicate, true);
  assert.equal(logger.load().events.length, 1);
});

test('HIS-03: persistenza dopo chiusura e riapertura (nuova istanza logger)', () => {
  const mem = createMemoryStorage();
  const storage1 = createStorage(mem);
  const ts = new Date(2026, 3, 8, 20, 15, 0).getTime();
  const logger1 = createHistoryLogger({ storage: storage1, clock: () => ts });

  logger1.record({
    type: HISTORY_EVENT_TYPES.JOLLY_CANCELLED,
    weekKey: '2026-04-06',
    dayIndex: 2,
    summary: 'Jolly annullato entro 10s',
  });

  // Simula riapertura app su stesso localStorage
  const storage2 = createStorage(mem);
  const logger2 = createHistoryLogger({ storage: storage2, clock: () => ts + 60_000 });
  const loaded = logger2.load();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.events.length, 1);
  assert.equal(loaded.events[0].type, HISTORY_EVENT_TYPES.JOLLY_CANCELLED);
  assert.equal(formatLocalIsoDate(loaded.events[0].timestamp), '2026-04-08');
});

test('HIS-04: compatibilità con dati preesistenti (v1 migrati) senza inventare eventi passati', () => {
  const legacyWeek = {
    d: Array.from({ length: 7 }, (_, idx) =>
      idx === 0
        ? { dn: { blo: true, pre: true, ric: true }, j: 1, s: [1, 1, 0, 0] }
        : { dn: {}, j: 0, s: [0, 0, 0, 0] }
    ),
  };
  const mem = createMemoryStorage({
    ys: JSON.stringify({ sw: 60, red: 30, jp: 5, jn: 2, all: 60, pin: '1234' }),
    'yw2026-4-6': JSON.stringify(legacyWeek),
  });
  const storage = createStorage(mem);
  const mig = runMigrationIfNeeded(storage);
  assert.equal(mig.ok, true);

  // Nessun evento passato inventato nello storico
  const hist = loadHistory(storage);
  assert.equal(hist.ok, true);
  assert.equal(hist.events.length, 0);

  // I riepiloghi settimanali leggono correttamente la settimana migrata
  const summaries = listWeeklySummaries(storage, DEFAULT_SETTINGS);
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].weekKey, '2026-04-06');
  assert.equal(summaries[0].completedMissionDays, 1);
  assert.equal(summaries[0].stars, 2);
  assert.equal(summaries[0].extraMinutes, 3);
  assert.equal(summaries[0].totalJollyUsed, 1);
  assert.equal(summaries[0].totalSwitchUsedSeconds, 3600);
});

test('HIS-05: azzeramento settimana corrente NON cancella lo storico e registra l’evento', () => {
  const storage = createStorage(createMemoryStorage());
  let now = new Date(2026, 3, 6, 17, 0, 0).getTime();
  const logger = createHistoryLogger({ storage, clock: () => now });

  const week = createBlankWeek('2026-04-06');
  markActivityDone(week, 0, 'blo', true);
  toggleStar(week, 0, 0);
  recordSwitchUsage(week, 0, 900);
  saveWeek(storage, week);

  logger.record({
    type: HISTORY_EVENT_TYPES.ACTIVITY_COMPLETED,
    weekKey: '2026-04-06',
    dayIndex: 0,
    summary: 'Attività completata: BLOCCO GIOCHI',
  });

  // Simula azzeramento settimana corrente
  now += 3600_000;
  saveWeek(storage, createBlankWeek('2026-04-06'));
  logger.record({
    type: HISTORY_EVENT_TYPES.ADULT_RESET_WEEK,
    weekKey: '2026-04-06',
    dayIndex: 0,
    summary: 'Area Adulti: azzerata la settimana corrente (2026-04-06)',
  });

  const loaded = logger.load();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.events.length, 2);
  assert.equal(loaded.events[0].type, HISTORY_EVENT_TYPES.ADULT_RESET_WEEK);
  assert.equal(loaded.events[1].type, HISTORY_EVENT_TYPES.ACTIVITY_COMPLETED);
});

test('HIS-06: gestione di dati corrotti o incompleti senza crash né cancellazione distruttiva', () => {
  // 1. JSON completamente corrotto -> rilevato e conservato intatto
  const corruptMem = createMemoryStorage({ [STORAGE_KEYS.HISTORY]: '{rotto' });
  const corruptStorage = createStorage(corruptMem);
  const corruptRes = loadHistory(corruptStorage);
  assert.equal(corruptRes.ok, false);
  assert.equal(corruptRes.corrupted, true);
  assert.equal(corruptMem.getItem(STORAGE_KEYS.HISTORY), '{rotto');

  // Un tentativo di record su storico corrotto non sovrascrive il dato sorgente
  const corruptLogger = createHistoryLogger({ storage: corruptStorage });
  const writeAttempt = corruptLogger.record({
    type: HISTORY_EVENT_TYPES.ACTIVITY_COMPLETED,
    summary: 'Test',
  });
  assert.equal(writeAttempt.ok, false);
  assert.equal(corruptMem.getItem(STORAGE_KEYS.HISTORY), '{rotto');

  // 2. Array misto con voci valide e voci incomplete/invalide
  const mixedMem = createMemoryStorage({
    [STORAGE_KEYS.HISTORY]: JSON.stringify({
      version: 1,
      events: [
        { id: 'ok1', type: HISTORY_EVENT_TYPES.JOLLY_USED, timestamp: 1_700_000_000_000, summary: 'Jolly usato' },
        { id: '', type: HISTORY_EVENT_TYPES.JOLLY_USED, timestamp: 1_700_000_000_000, summary: 'Senza id' },
        { id: 'bad2', type: 'UNKNOWN_TYPE', timestamp: 1_700_000_000_000, summary: 'Tipo ignoto' },
        null,
      ],
    }),
  });
  const mixedRes = loadHistory(createStorage(mixedMem));
  assert.equal(mixedRes.ok, true);
  assert.equal(mixedRes.events.length, 1);
  assert.equal(mixedRes.skippedCount, 3);
});

test('HIS-07: storico accessibile esclusivamente dall’Area Adulti (assente dalla vista bambino)', () => {
  // Verifica render vista principale bambino: nessun riferimento a storico o open-history
  const fakeMain = { innerHTML: '' };
  renderMainView(fakeMain, {
    weekState: createBlankWeek('2026-04-06'),
    currentDayIndex: 0,
    settings: DEFAULT_SETTINGS,
    storageWarning: '',
  });
  assert.equal(/storico|open-history/i.test(fakeMain.innerHTML), false);

  // Verifica che index.html non contenga pulsanti storico fuori dall'Area Adulti
  const indexHtml = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(/storico|open-history/i.test(indexHtml), false);

  // Verifica rendering vista storico vuota e con avviso corruzione
  const emptyHtml = renderHistoryViewHtml({
    historyState: { ok: true, events: [], groups: [], skippedCount: 0, corrupted: false },
    weeklySummaries: [],
  });
  assert.match(emptyHtml, /Nessun evento registrato nello storico/);
  assert.match(emptyHtml, /Consultabile solo dagli adulti/);

  const corruptHtml = renderHistoryViewHtml({
    historyState: { ok: false, events: [], groups: [], skippedCount: 0, corrupted: true },
    weeklySummaries: [],
  });
  assert.match(corruptHtml, /Impossibile leggere i dati dello storico/);
});

test('AUD4-02: tie-break numerico nello stesso millisecondo e ID univoci anche a timestamp identico', () => {
  const storage = createStorage(createMemoryStorage());
  const fixedTs = 1_700_000_123_456;
  const logger = createHistoryLogger({ storage, clock: () => fixedTs });

  for (let i = 1; i <= 12; i++) {
    const r = logger.record({
      type: HISTORY_EVENT_TYPES.ACTIVITY_COMPLETED,
      summary: `SameMs #${i}`,
    });
    assert.equal(r.ok, true);
    assert.equal(r.duplicate, false);
  }

  const loaded = loadHistory(storage);
  assert.equal(loaded.events.length, 12);
  // L'ordine numerico mette #12 prima di #9 (non ordine lessicografico "9" > "12")
  assert.equal(loaded.events[0].summary, 'SameMs #12');
  assert.equal(loaded.events[11].summary, 'SameMs #1');

  // Anche con una nuova istanza logger allo stesso timestamp (es. dopo reload), l'ID non collide
  const loggerAfterReload = createHistoryLogger({ storage, clock: () => fixedTs });
  const rExtra = loggerAfterReload.record({
    type: HISTORY_EVENT_TYPES.STAR_EARNED,
    summary: 'Evento legittimo dopo reload',
  });
  assert.equal(rExtra.ok, true);
  assert.equal(rExtra.duplicate, false);
  assert.equal(loadHistory(storage).events.length, 13);
});

test('CAP-1000: il limite di 1000 eventi elimina esclusivamente quelli più vecchi', () => {
  const storage = createStorage(createMemoryStorage());
  let now = 1_700_000_000_000;
  const logger = createHistoryLogger({ storage, clock: () => now });

  for (let i = 1; i <= MAX_HISTORY_EVENTS + 5; i++) {
    now += 1000;
    logger.record({
      type: HISTORY_EVENT_TYPES.ACTIVITY_COMPLETED,
      weekKey: '2026-04-06',
      dayIndex: 0,
      summary: `Evento #${i}`,
    });
  }

  const loaded = loadHistory(storage);
  assert.equal(loaded.events.length, MAX_HISTORY_EVENTS);
  assert.equal(loaded.events[0].summary, 'Evento #1005');
  assert.equal(loaded.events[loaded.events.length - 1].summary, 'Evento #6');
});

test('Sicurezza storico: nessun PIN serializzato e escaping XSS in renderHistoryViewHtml', () => {
  const storage = createStorage(createMemoryStorage());
  const logger = createHistoryLogger({ storage, clock: () => 1_700_000_000_000 });
  logger.record({
    type: HISTORY_EVENT_TYPES.ADULT_SETTINGS_UPDATED,
    summary: 'Impostazioni aggiornate',
    meta: { sw: 60, red: 30, all: 60, jp: 5, jn: 2 },
  });
  const raw = storage.getRaw(STORAGE_KEYS.HISTORY).data;
  assert.equal(/pin|pinHash|pinSalt/i.test(raw), false);

  const html = renderHistoryViewHtml({
    historyState: {
      ok: true,
      corrupted: false,
      skippedCount: 0,
      events: [],
      groups: [
        {
          isoDate: '2026-04-06',
          label: 'Lunedì 6 aprile 2026',
          events: [
            {
              timeLabel: '18:00',
              summary: '<img src=x onerror=alert(1)>',
              dayLabel: '<b>Lun</b>',
            },
          ],
        },
      ],
    },
    weeklySummaries: [],
  });
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('&lt;img'), true);
});


import {
  DAY_NAMES,
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
} from './config.js';
import { isMissionComplete } from './missions.js';
import { computeWeeklyStars } from './rewards.js';
import { getDailySwitchBalance } from './minutes.js';

/**
 * Modulo Storico (Fase 4):
 * - Registrazione centralizzata degli eventi significativi in localStorage ('yago_history').
 * - Nessuna invenzione di eventi passati non presenti nei dati.
 * - Ordinamento cronologico (più recenti in evidenza) e raggruppamento per giorno.
 * - Gestione resiliente di storico vuoto, dati corrotti o incompleti.
 * - Riepilogo settimanale sereno dalle settimane salvate ('yago_week_*').
 */

export const HISTORY_VERSION = 1;
export const MAX_HISTORY_EVENTS = 1000;

export const HISTORY_EVENT_TYPES = Object.freeze({
  ACTIVITY_COMPLETED: 'ACTIVITY_COMPLETED',
  ACTIVITY_UNCHECKED: 'ACTIVITY_UNCHECKED',
  STAR_EARNED: 'STAR_EARNED',
  STAR_REMOVED: 'STAR_REMOVED',
  SWITCH_USED: 'SWITCH_USED',
  JOLLY_USED: 'JOLLY_USED',
  JOLLY_CANCELLED: 'JOLLY_CANCELLED',
  ADULT_RESTORE_JOLLY: 'ADULT_RESTORE_JOLLY',
  ADULT_RESET_DAY_SWITCH: 'ADULT_RESET_DAY_SWITCH',
  ADULT_RESET_WEEK: 'ADULT_RESET_WEEK',
  ADULT_SETTINGS_UPDATED: 'ADULT_SETTINGS_UPDATED',
});

const VALID_EVENT_TYPES = new Set(Object.values(HISTORY_EVENT_TYPES));

const MONTH_NAMES_IT = Object.freeze([
  'gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
  'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre',
]);

let eventSeq = 0;

/** Formatta una data locale come YYYY-MM-DD. */
export function formatLocalIsoDate(timestamp) {
  const d = new Date(timestamp);
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Formatta l'orario locale come HH:MM (24 ore). */
export function formatLocalTime(timestamp) {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** Formatta YYYY-MM-DD in data italiana leggibile (es. "Lunedì 6 aprile 2026"). */
export function formatItalianDate(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
  if (!m) return String(isoDate || 'Data non disponibile');
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return String(isoDate);
  }
  const dayIdx = (dt.getDay() + 6) % 7;
  const dayName = DAY_NAMES[dayIdx] || '';
  const monthName = MONTH_NAMES_IT[month - 1] || '';
  return `${dayName} ${day} ${monthName} ${year}`;
}

/** Verifica e normalizza un singolo evento; restituisce null se invalido/incompleto. */
export function sanitizeHistoryEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) return null;
  if (!VALID_EVENT_TYPES.has(raw.type)) return null;
  if (typeof raw.timestamp !== 'number' || !Number.isFinite(raw.timestamp) || raw.timestamp <= 0) {
    return null;
  }
  if (typeof raw.summary !== 'string' || raw.summary.trim().length === 0) return null;

  const isoDate =
    typeof raw.isoDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.isoDate)
      ? raw.isoDate
      : formatLocalIsoDate(raw.timestamp);

  const dayIndex =
    Number.isInteger(raw.dayIndex) && raw.dayIndex >= 0 && raw.dayIndex <= 6
      ? raw.dayIndex
      : null;

  const weekKey =
    typeof raw.weekKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.weekKey)
      ? raw.weekKey
      : null;

  const meta =
    raw.meta && typeof raw.meta === 'object' && !Array.isArray(raw.meta)
      ? raw.meta
      : {};

  const event = {
    id: raw.id,
    type: raw.type,
    timestamp: raw.timestamp,
    isoDate,
    weekKey,
    dayIndex,
    summary: raw.summary.trim(),
    meta,
  };

  if (typeof raw.dedupeKey === 'string' && raw.dedupeKey.length > 0) {
    event.dedupeKey = raw.dedupeKey;
  }

  return event;
}

function extractIdSequence(id) {
  const m = /^ev_\d+_(\d+)/.exec(String(id || ''));
  return m ? Number(m[1]) : null;
}

function shortRandHex() {
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint8Array(2);
    globalThis.crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
}

/** Ordina gli eventi in ordine cronologico inverso (più recenti prima), con tie-break numerico. */
export function sortEventsDesc(events) {
  return [...events].sort((a, b) => {
    if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp;
    const seqA = extractIdSequence(a.id);
    const seqB = extractIdSequence(b.id);
    if (seqA !== null && seqB !== null && seqB !== seqA) {
      return seqB - seqA;
    }
    return String(b.id).localeCompare(String(a.id));
  });
}

/** Raggruppa gli eventi per giorno (isoDate), dal giorno più recente al meno recente. */
export function groupEventsByDay(events) {
  const sorted = sortEventsDesc(events);
  const map = new Map();

  for (const ev of sorted) {
    const key = ev.isoDate || formatLocalIsoDate(ev.timestamp);
    if (!map.has(key)) {
      map.set(key, {
        isoDate: key,
        label: formatItalianDate(key),
        events: [],
      });
    }
    map.get(key).events.push({
      ...ev,
      timeLabel: formatLocalTime(ev.timestamp),
      dayLabel: Number.isInteger(ev.dayIndex) ? DAY_NAMES[ev.dayIndex] : null,
    });
  }

  return Array.from(map.values()).sort((a, b) => b.isoDate.localeCompare(a.isoDate));
}

/**
 * Legge lo storico da storage senza mai cancellare dati corrotti.
 * Restituisce { ok, events, skippedCount, corrupted, errorCode? }.
 */
export function loadHistory(storage) {
  const res = storage.readJson(STORAGE_KEYS.HISTORY);
  if (!res.ok) {
    return {
      ok: false,
      events: [],
      skippedCount: 0,
      corrupted: true,
      errorCode: res.errorCode,
    };
  }

  if (res.missing || res.data === null) {
    return {
      ok: true,
      events: [],
      skippedCount: 0,
      corrupted: false,
    };
  }

  const raw = res.data;
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.events)) {
    return {
      ok: false,
      events: [],
      skippedCount: 0,
      corrupted: true,
      errorCode: 'INVALID_HISTORY_SCHEMA',
    };
  }

  const valid = [];
  const seenIds = new Set();
  const seenDedupe = new Set();
  let skippedCount = 0;

  for (const item of raw.events) {
    const clean = sanitizeHistoryEvent(item);
    if (!clean) {
      skippedCount += 1;
      continue;
    }
    if (seenIds.has(clean.id)) {
      skippedCount += 1;
      continue;
    }
    if (clean.dedupeKey && seenDedupe.has(clean.dedupeKey)) {
      skippedCount += 1;
      continue;
    }
    seenIds.add(clean.id);
    if (clean.dedupeKey) seenDedupe.add(clean.dedupeKey);
    valid.push(clean);
  }

  return {
    ok: true,
    events: sortEventsDesc(valid),
    skippedCount,
    corrupted: false,
  };
}

/**
 * Crea un logger centralizzato dello storico con clock e storage iniettabili.
 */
export function createHistoryLogger({ storage, clock = () => Date.now() }) {
  function record(entry) {
    if (!entry || !VALID_EVENT_TYPES.has(entry.type)) {
      return { ok: false, errorCode: 'INVALID_EVENT_TYPE' };
    }

    const loaded = loadHistory(storage);
    // Se la chiave in storage è corrotta, non sovrascrive distruttivamente il dato sorgente
    if (!loaded.ok && loaded.corrupted) {
      return { ok: false, errorCode: loaded.errorCode, corrupted: true };
    }

    const now = typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp)
      ? entry.timestamp
      : clock();

    if (entry.dedupeKey) {
      const exists = loaded.events.some((ev) => ev.dedupeKey === entry.dedupeKey);
      if (exists) {
        return { ok: true, duplicate: true };
      }
    }

    eventSeq += 1;
    const id =
      entry.id ||
      `ev_${now}_${String(eventSeq).padStart(4, '0')}_${shortRandHex()}`;
    if (loaded.events.some((ev) => ev.id === id)) {
      return { ok: true, duplicate: true };
    }

    const event = sanitizeHistoryEvent({
      id,
      type: entry.type,
      timestamp: now,
      isoDate: formatLocalIsoDate(now),
      weekKey: entry.weekKey ?? null,
      dayIndex: Number.isInteger(entry.dayIndex) ? entry.dayIndex : null,
      summary: entry.summary,
      meta: entry.meta || {},
      dedupeKey: entry.dedupeKey,
    });

    if (!event) {
      return { ok: false, errorCode: 'INVALID_EVENT_DATA' };
    }

    const nextEvents = sortEventsDesc([event, ...loaded.events]).slice(0, MAX_HISTORY_EVENTS);
    const saveRes = storage.writeJson(STORAGE_KEYS.HISTORY, {
      version: HISTORY_VERSION,
      events: nextEvents,
    });

    if (!saveRes.ok) {
      return { ok: false, errorCode: saveRes.errorCode };
    }

    return { ok: true, duplicate: false, event };
  }

  function getGroupedByDay() {
    const loaded = loadHistory(storage);
    return {
      ...loaded,
      groups: groupEventsByDay(loaded.events),
    };
  }

  return {
    record,
    load: () => loadHistory(storage),
    getGroupedByDay,
  };
}

/**
 * Costruisce un riepilogo settimanale positivo/descrittivo a partire da una settimana v2 salvata,
 * senza inventare eventi puntuali non registrati.
 */
export function buildWeeklySummary(weekState, settings = DEFAULT_SETTINGS) {
  const stars = computeWeeklyStars(weekState);
  let completedMissionDays = 0;
  let totalSwitchEarnedMinutes = 0;
  let totalSwitchUsedSeconds = 0;
  let totalSwitchRemainingSeconds = 0;
  let totalJollyUsed = 0;

  for (let i = 0; i < 7; i++) {
    const day = weekState.days[i];
    if (i < 6 && isMissionComplete(i, day)) {
      completedMissionDays += 1;
    }
    const bal = getDailySwitchBalance(i, weekState, settings);
    totalSwitchEarnedMinutes += bal.earnedMinutes;
    totalSwitchUsedSeconds += bal.usedSeconds;
    totalSwitchRemainingSeconds += bal.remainingSeconds;
    totalJollyUsed += Math.max(0, Math.floor(day?.j || 0));
  }

  return {
    weekKey: weekState.weekKey,
    completedMissionDays,
    stars: stars.stars,
    maxStars: stars.maxStars,
    extraMinutes: stars.extraMinutes,
    totalSwitchEarnedMinutes,
    totalSwitchUsedMinutes: Math.round(totalSwitchUsedSeconds / 60),
    totalSwitchUsedSeconds,
    totalSwitchRemainingSeconds,
    totalJollyUsed,
  };
}

/**
 * Elenca i riepiloghi di tutte le settimane v2 salvate in storage (più recente prima).
 */
export function listWeeklySummaries(storage, settings = DEFAULT_SETTINGS) {
  const keysRes = storage.listKeys();
  if (!keysRes.ok) return [];

  const prefix = STORAGE_KEYS.WEEK_PREFIX;
  const weekKeys = keysRes.data
    .filter((k) => k.startsWith(prefix))
    .map((k) => k.slice(prefix.length))
    .filter((wk) => /^\d{4}-\d{2}-\d{2}$/.test(wk))
    .sort((a, b) => b.localeCompare(a));

  const summaries = [];
  for (const wk of weekKeys) {
    const res = storage.readJson(storage.weekStorageKey(wk));
    if (!res.ok || res.missing || !res.data || !Array.isArray(res.data.days) || res.data.days.length !== 7) {
      continue;
    }
    summaries.push(buildWeeklySummary(res.data, settings));
  }
  return summaries;
}

import { UNLOCK_REQUIRED_IDS, WEEKLY_PLAN } from './config.js';
import { createBlankWeek } from './validation.js';

/**
 * Motore delle missioni: calcolo giorno/settimana (ora locale), prerequisiti di sblocco
 * e completamento attività.
 */

/** Restituisce l'indice del giorno (0 = Lunedì ... 6 = Domenica) in ora locale. */
export function getDayIndex(date = new Date()) {
  return (date.getDay() + 6) % 7;
}

/**
 * Restituisce la chiave settimana normalizzata YYYY-MM-DD (lunedì della settimana in ora locale).
 * Zero-padded per garantire ordinamento cronologico affidabile.
 */
export function getWeekKey(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - getDayIndex(d));
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDayPlan(dayIndex) {
  return WEEKLY_PLAN[dayIndex] || WEEKLY_PLAN[0];
}

export function getUnlockRequiredIds(dayIndex) {
  return UNLOCK_REQUIRED_IDS[dayIndex] || [];
}

/**
 * Verifica se la missione di sblocco Switch del giorno è completata.
 * - D1 (Lun–Ven): richiede SOLO 'blo' (BLOCCO GIOCHI) e 'pre' (PREPARAZIONE).
 * - Sabato: richiede 'pom' (COMPITI) e 'tor' (SCOUT).
 * - D2 (Domenica): nessun prerequisito (array vuoto -> true).
 */
export function isMissionComplete(dayIndex, dayState) {
  const required = getUnlockRequiredIds(dayIndex);
  if (required.length === 0) return true;
  if (!dayState || !dayState.dn) return false;
  return required.every((id) => Boolean(dayState.dn[id]));
}

export function toggleActivity(weekState, dayIndex, activityId) {
  const day = weekState.days[dayIndex];
  if (!day) return weekState;
  day.dn[activityId] = !day.dn[activityId];
  return weekState;
}

export function markActivityDone(weekState, dayIndex, activityId, done = true) {
  const day = weekState.days[dayIndex];
  if (!day) return weekState;
  day.dn[activityId] = Boolean(done);
  return weekState;
}

export function toggleStar(weekState, dayIndex, starIndex) {
  const day = weekState.days[dayIndex];
  if (!day || dayIndex < 0 || dayIndex >= 5) return weekState;
  if (starIndex < 0 || starIndex >= day.s.length) return weekState;
  day.s[starIndex] = day.s[starIndex] ? 0 : 1;
  return weekState;
}

/** Carica la settimana da storage o ne crea una nuova se assente. */
export function loadOrCreateWeek(storage, weekKey) {
  const key = storage.weekStorageKey(weekKey);
  const res = storage.readJson(key);
  if (!res.ok) {
    return { ok: false, errorCode: res.errorCode, week: createBlankWeek(weekKey) };
  }
  if (res.missing || !res.data) {
    return { ok: true, week: createBlankWeek(weekKey), created: true };
  }
  return { ok: true, week: res.data, created: false };
}

export function saveWeek(storage, weekState) {
  const key = storage.weekStorageKey(weekState.weekKey);
  return storage.writeJson(key, weekState);
}

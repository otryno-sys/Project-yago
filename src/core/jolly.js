import { DEFAULT_SETTINGS } from './config.js';

/**
 * Gestione gettoni Jolly (Decisione D3):
 * - Il consumo avviene SOLO dopo la finestra di grazia di 10 secondi.
 * - Impedisce doppi consumi e superamento del limite giornaliero.
 * - Consente correzione dall'Area Adulti.
 */

export function getJollyStatus(dayState, settings = DEFAULT_SETTINGS) {
  const total = Math.max(0, Math.floor(settings?.jn ?? DEFAULT_SETTINGS.jn));
  const used = Math.max(0, Math.floor(dayState?.j ?? 0));
  const remaining = Math.max(0, total - used);
  return {
    total,
    used,
    remaining,
    canUse: remaining > 0,
  };
}

/**
 * Consuma 1 gettone Jolly per il giorno indicato, senza mai superare il massimo configurato.
 */
export function commitJollyConsumption(weekState, dayIndex, settings = DEFAULT_SETTINGS) {
  const day = weekState?.days?.[dayIndex];
  if (!day) return { ok: false, used: 0 };
  const status = getJollyStatus(day, settings);
  if (!status.canUse) {
    return { ok: false, used: status.used };
  }
  day.j = status.used + 1;
  return { ok: true, used: day.j };
}

/**
 * Correzione Area Adulti: restituisce 1 gettone Jolly consumato per errore (minimo 0).
 */
export function restoreOneJolly(weekState, dayIndex) {
  const day = weekState?.days?.[dayIndex];
  if (!day) return { ok: false, used: 0 };
  const current = Math.max(0, Math.floor(day.j || 0));
  if (current === 0) return { ok: false, used: 0 };
  day.j = current - 1;
  return { ok: true, used: day.j };
}

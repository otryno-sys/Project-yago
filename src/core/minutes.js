import { DEFAULT_SETTINGS } from './config.js';
import { computeDailySwitchAllowance } from './rewards.js';

/**
 * Gestione del saldo minuti Switch giornaliero:
 * distingue sempre minuti guadagnati, utilizzati e residui.
 * Impedisce avvii multipli infiniti e minuti gratuiti da sessioni interrotte.
 */

export function getDailySwitchBalance(dayIndex, weekState, settings = DEFAULT_SETTINGS) {
  const allowance = computeDailySwitchAllowance(dayIndex, weekState, settings);
  const dayState = weekState?.days?.[dayIndex];

  const earnedSeconds = Math.max(0, Math.round(allowance.earnedMinutes * 60));
  const usedSeconds = Math.max(0, Math.floor(dayState?.switchUsedSeconds || 0));
  const remainingSeconds = Math.max(0, earnedSeconds - usedSeconds);

  return {
    ...allowance,
    earnedSeconds,
    usedSeconds,
    remainingSeconds,
    usedMinutes: Math.floor(usedSeconds / 60),
    remainingMinutesCeil: Math.ceil(remainingSeconds / 60),
    canStart: remainingSeconds > 0,
    exhausted: earnedSeconds > 0 && remainingSeconds === 0,
  };
}

/**
 * Registra secondi di Switch effettivamente fruiti nel giorno specificato.
 * Non accetta valori negativi o NaN.
 */
export function recordSwitchUsage(weekState, dayIndex, deltaSeconds) {
  const day = weekState?.days?.[dayIndex];
  if (!day) return 0;
  const safeDelta = Number.isFinite(deltaSeconds) ? Math.max(0, Math.round(deltaSeconds)) : 0;
  if (safeDelta === 0) return day.switchUsedSeconds || 0;
  day.switchUsedSeconds = Math.max(0, Math.floor(day.switchUsedSeconds || 0)) + safeDelta;
  return day.switchUsedSeconds;
}

/**
 * Consente all'Area Adulti di azzerare i minuti Switch usati del giorno (es. avvio accidentale).
 */
export function resetDailySwitchUsage(weekState, dayIndex) {
  const day = weekState?.days?.[dayIndex];
  if (!day) return;
  day.switchUsedSeconds = 0;
  day.dn.ric = false;
}

/** Formatta secondi in formato leggibile MM:SS o "X min". */
export function formatDurationCompact(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  if (secs === 0) return `${mins} min`;
  if (mins === 0) return `${secs} sec`;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

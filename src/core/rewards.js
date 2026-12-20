import {
  DEFAULT_SETTINGS,
  MAX_WEEKLY_EXTRA_MINUTES,
  MAX_WEEKLY_STARS,
  STAR_POINTS,
  formatMinutesLabel,
} from './config.js';
import { isMissionComplete } from './missions.js';

/**
 * Sistema delle ricompense: calcolo stelle settimanali e quota giornaliera Switch.
 */

export function computeWeeklyStars(weekState) {
  let stars = 0;
  let extraMinutes = 0;
  for (let dayIndex = 0; dayIndex < 5; dayIndex++) {
    const day = weekState?.days?.[dayIndex];
    if (!day || !Array.isArray(day.s)) continue;
    for (let j = 0; j < STAR_POINTS.length; j++) {
      if (day.s[j]) {
        stars += 1;
        extraMinutes += STAR_POINTS[j];
      }
    }
  }
  return {
    stars,
    extraMinutes,
    maxStars: MAX_WEEKLY_STARS,
    maxExtraMinutes: MAX_WEEKLY_EXTRA_MINUTES,
    allStarsEarned: stars === MAX_WEEKLY_STARS,
  };
}

/**
 * Calcola i minuti Switch spettanti per il giorno specificato.
 * - Lun–Ven (D1): settings.sw se completati BLOCCO GIOCHI + PREPARAZIONE, altrimenti settings.red.
 * - Sabato: settings.sw se completati COMPITI + SCOUT, altrimenti settings.red.
 * - Domenica (D2): settings.all se tutte le 20 stelle sono accese, altrimenti i minuti
 *   guadagnati dalle stelle (sempre utilizzabili senza prerequisiti extra la domenica).
 */
export function computeDailySwitchAllowance(dayIndex, weekState, settings = DEFAULT_SETTINGS) {
  const starsSummary = computeWeeklyStars(weekState);
  const dayState = weekState?.days?.[dayIndex];

  if (dayIndex === 6) {
    const earnedMinutes = starsSummary.allStarsEarned
      ? settings.all
      : starsSummary.extraMinutes;
    return {
      earnedMinutes,
      missionComplete: true,
      isSunday: true,
      allStarsEarned: starsSummary.allStarsEarned,
      starsSummary,
    };
  }

  const missionComplete = isMissionComplete(dayIndex, dayState);
  const earnedMinutes = missionComplete ? settings.sw : settings.red;
  return {
    earnedMinutes,
    missionComplete,
    isSunday: false,
    allStarsEarned: starsSummary.allStarsEarned,
    starsSummary,
  };
}

/** Testo descrittivo per la riga RICOMPENSA! coerente con i parametri correnti. */
export function getSwitchCardText(dayIndex, allowance, settings = DEFAULT_SETTINGS) {
  if (dayIndex === 6) {
    if (allowance.allStarsEarned) {
      return `Tutte le stelle raccolte: ${formatMinutesLabel(settings.all)} di Switch pronta!`;
    }
    if (allowance.earnedMinutes > 0) {
      return `Minuti guadagnati in settimana: ${formatMinutesLabel(allowance.earnedMinutes)} di Switch pronta!`;
    }
    return 'Nessun minuto extra guadagnato questa settimana con le stelle.';
  }

  if (allowance.missionComplete) {
    return `${formatMinutesLabel(settings.sw)} di SWITCH sbloccata!`;
  }
  return `${formatMinutesLabel(settings.red)} di SWITCH (completa la missione per sbloccare ${formatMinutesLabel(settings.sw)})`;
}

/** Testo dinamico per la card riepilogativa delle stelle settimanali. */
export function getWeeklyStarsMessage(starsSummary, settings = DEFAULT_SETTINGS) {
  const bonusLabel = formatMinutesLabel(settings.all);
  if (starsSummary.allStarsEarned) {
    return `Ho colorato tutte le stelle: domenica ${bonusLabel} di Switch!`;
  }
  return `Se le coloro tutte, domenica gioco ${bonusLabel}. Se ne manca anche solo una, domenica gioco comunque i minuti che ho guadagnato.`;
}

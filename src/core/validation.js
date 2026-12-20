import { DEFAULT_SETTINGS, SETTINGS_LIMITS, STAR_POINTS } from './config.js';

/**
 * Validazione rigorosa dei parametri dell'Area Adulti e delle strutture dati.
 * Non accetta NaN, valori negativi, decimali o fuori range.
 */

export function parseStrictInteger(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) return null;
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n)) return null;
    return n;
  }
  return null;
}

/**
 * Valida un oggetto impostazioni completo (usato al salvataggio nell'Area Adulti).
 * Restituisce { ok: boolean, value?: object, errors: Record<string, string> }.
 */
export function validateSettings(input) {
  const errors = {};
  const value = {};

  if (!input || typeof input !== 'object') {
    return { ok: false, errors: { _form: 'Impostazioni non valide.' } };
  }

  for (const [key, rule] of Object.entries(SETTINGS_LIMITS)) {
    const parsed = parseStrictInteger(input[key]);
    if (parsed === null) {
      errors[key] = `${rule.label}: inserisci un numero intero valido.`;
      continue;
    }
    if (parsed < rule.min || parsed > rule.max) {
      errors[key] = `${rule.label}: deve essere compreso tra ${rule.min} e ${rule.max}.`;
      continue;
    }
    value[key] = parsed;
  }

  if (
    errors.sw === undefined &&
    errors.red === undefined &&
    value.red > value.sw
  ) {
    errors.red = `I minuti con missione non completa (${value.red}) non possono superare quelli con missione completa (${value.sw}).`;
  }

  const ok = Object.keys(errors).length === 0;
  return ok ? { ok: true, value, errors: {} } : { ok: false, errors };
}

/**
 * Sanitizza impostazioni esistenti (es. da storage legacy o parziale),
 * sostituendo eventuali valori corrotti (NaN, null, fuori range) con i default sicuri
 * e registrando eventuali correzioni.
 */
export function sanitizeSettings(raw) {
  const result = { ...DEFAULT_SETTINGS };
  const warnings = [];

  if (!raw || typeof raw !== 'object') {
    return { settings: result, warnings: ['Impostazioni assenti o non valide: usati i valori predefiniti.'] };
  }

  for (const [key, rule] of Object.entries(SETTINGS_LIMITS)) {
    if (raw[key] === undefined) continue;
    const parsed = parseStrictInteger(raw[key]);
    if (parsed === null || parsed < rule.min || parsed > rule.max) {
      warnings.push(`Parametro "${key}" non valido (${String(raw[key])}): ripristinato a ${DEFAULT_SETTINGS[key]}.`);
      result[key] = DEFAULT_SETTINGS[key];
    } else {
      result[key] = parsed;
    }
  }

  if (result.red > result.sw) {
    warnings.push(`Parametro "red" (${result.red}) maggiore di "sw" (${result.sw}): ridotto a ${result.sw}.`);
    result.red = result.sw;
  }

  return { settings: result, warnings };
}

export function isValidPinFormat(pin) {
  return typeof pin === 'string' && /^\d{4}$/.test(pin);
}

/** Crea una struttura giorno vuota in schema v2. */
export function createBlankDay() {
  return {
    dn: {},
    j: 0,
    s: STAR_POINTS.map(() => 0),
    switchUsedSeconds: 0,
  };
}

/** Crea una struttura settimana vuota (7 giorni, Lun..Dom) in schema v2. */
export function createBlankWeek(weekKey) {
  return {
    weekKey,
    days: Array.from({ length: 7 }, () => createBlankDay()),
  };
}

/** Verifica coerenza strutturale di un oggetto giorno v2. */
export function isValidDayState(day) {
  if (!day || typeof day !== 'object') return false;
  if (!day.dn || typeof day.dn !== 'object' || Array.isArray(day.dn)) return false;
  if (!Number.isInteger(day.j) || day.j < 0) return false;
  if (!Array.isArray(day.s) || day.s.length !== STAR_POINTS.length) return false;
  if (!day.s.every((v) => v === 0 || v === 1)) return false;
  if (!Number.isInteger(day.switchUsedSeconds) || day.switchUsedSeconds < 0) return false;
  return true;
}

/** Verifica coerenza strutturale di un oggetto settimana v2. */
export function isValidWeekState(week) {
  if (!week || typeof week !== 'object') return false;
  if (typeof week.weekKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(week.weekKey)) return false;
  if (!Array.isArray(week.days) || week.days.length !== 7) return false;
  return week.days.every(isValidDayState);
}

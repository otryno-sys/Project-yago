import { DEFAULT_SETTINGS, SCHEMA_VERSION, STAR_POINTS, STORAGE_KEYS } from '../core/config.js';
import { createPinRecord } from '../core/auth.js';
import { computeDailySwitchAllowance } from '../core/rewards.js';
import {
  createBlankDay,
  isValidPinFormat,
  isValidWeekState,
  sanitizeSettings,
} from '../core/validation.js';

/**
 * Migrazione versionata, idempotente e NON distruttiva dai dati del prototipo v1
 * ('ys' e 'ywYYYY-M-D') allo schema v2 ('yago_meta', 'yago_settings', 'yago_week_YYYY-MM-DD').
 *
 * Regole di sicurezza:
 * - Le chiavi originali ('ys', 'yw...') NON vengono mai modificate né eliminate.
 * - Se un dato legacy è corrotto o non migrabile con certezza, viene conservato intatto
 *   e viene registrato un avviso esplicito in yago_meta.migrationWarnings.
 * - La migrazione viene eseguita una sola volta (idempotenza garantita da schemaVersion).
 */

const LEGACY_WEEK_RE = /^yw(\d{4})-(\d{1,2})-(\d{1,2})$/;

export function normalizeLegacyWeekKey(legacyKey) {
  const m = LEGACY_WEEK_RE.exec(legacyKey);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // Verifica che la data esista davvero nel calendario
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function migrateLegacyDay(rawDay, dayIndex, warnings, legacyKey) {
  const out = createBlankDay();
  if (!rawDay || typeof rawDay !== 'object') {
    warnings.push(`${legacyKey}: giorno ${dayIndex} mancante o non valido, inizializzato vuoto.`);
    return out;
  }

  // Attività completate (dn)
  if (rawDay.dn && typeof rawDay.dn === 'object' && !Array.isArray(rawDay.dn)) {
    for (const [actId, done] of Object.entries(rawDay.dn)) {
      if (typeof done === 'boolean') {
        out.dn[actId] = done;
      } else if (done) {
        out.dn[actId] = true;
      }
    }
  }

  // Jolly usati (j)
  if (typeof rawDay.j === 'number' && Number.isFinite(rawDay.j) && rawDay.j >= 0) {
    out.j = Math.floor(rawDay.j);
  } else if (rawDay.j !== undefined && rawDay.j !== 0) {
    warnings.push(`${legacyKey}: valore Jolly non valido al giorno ${dayIndex} (${String(rawDay.j)}), impostato a 0.`);
  }

  // Stelle serali (s)
  if (Array.isArray(rawDay.s)) {
    out.s = STAR_POINTS.map((_, idx) => (rawDay.s[idx] ? 1 : 0));
  } else if (rawDay.s !== undefined) {
    warnings.push(`${legacyKey}: array stelle non valido al giorno ${dayIndex}, impostato a [0,0,0,0].`);
  }

  return out;
}

/**
 * Esegue la migrazione da v1 a v2 se non già effettuata.
 * @param {ReturnType<import('./storage.js').createStorage>} storage
 * @param {() => number} nowFn
 */
export function runMigrationIfNeeded(storage, nowFn = () => Date.now()) {
  const metaRes = storage.readJson(STORAGE_KEYS.META);
  if (!metaRes.ok) {
    return {
      ok: false,
      migrated: false,
      errorCode: metaRes.errorCode,
      warnings: ['Impossibile leggere i metadati dello schema dati.'],
      migratedWeeks: [],
    };
  }

  // Idempotenza: se schemaVersion >= SCHEMA_VERSION non riesegue la migrazione
  if (metaRes.data && metaRes.data.schemaVersion >= SCHEMA_VERSION) {
    return {
      ok: true,
      migrated: false,
      alreadyUpToDate: true,
      warnings: Array.isArray(metaRes.data.migrationWarnings) ? metaRes.data.migrationWarnings : [],
      migratedWeeks: [],
    };
  }

  const keysRes = storage.listKeys();
  if (!keysRes.ok) {
    return {
      ok: false,
      migrated: false,
      errorCode: keysRes.errorCode,
      warnings: ['Impossibile elencare le chiavi dello storage.'],
      migratedWeeks: [],
    };
  }

  const allKeys = keysRes.data;
  const hasLegacySettings = allKeys.includes(STORAGE_KEYS.LEGACY_SETTINGS);
  const legacyWeekKeys = allKeys.filter((k) => LEGACY_WEEK_RE.test(k));
  const hasLegacyData = hasLegacySettings || legacyWeekKeys.length > 0;

  const warnings = [];
  const migratedWeeks = [];
  const skippedKeys = [];

  // 1. Migrazione impostazioni ('ys' -> 'yago_settings')
  let settingsForMigration = { ...DEFAULT_SETTINGS };
  const existingV2Settings = storage.readJson(STORAGE_KEYS.SETTINGS);
  if (existingV2Settings.ok && !existingV2Settings.missing && existingV2Settings.data) {
    settingsForMigration = sanitizeSettings(existingV2Settings.data).settings;
  } else if (existingV2Settings.ok && existingV2Settings.missing) {
    let settingsToSave = { ...DEFAULT_SETTINGS };

    if (hasLegacySettings) {
      const legacySettingsRes = storage.readJson(STORAGE_KEYS.LEGACY_SETTINGS);
      if (!legacySettingsRes.ok) {
        warnings.push(
          `Chiave legacy "${STORAGE_KEYS.LEGACY_SETTINGS}" corrotta: conservata intatta, usate impostazioni predefinite.`
        );
        skippedKeys.push(STORAGE_KEYS.LEGACY_SETTINGS);
      } else if (legacySettingsRes.data && typeof legacySettingsRes.data === 'object') {
        const sanitized = sanitizeSettings(legacySettingsRes.data);
        settingsToSave = { ...sanitized.settings };
        warnings.push(...sanitized.warnings);

        // Migrazione PIN legacy (se valido 4 cifre) in hash con salt
        const rawPin = legacySettingsRes.data.pin;
        if (typeof rawPin === 'string' && rawPin.length > 0) {
          if (isValidPinFormat(rawPin)) {
            Object.assign(settingsToSave, createPinRecord(rawPin));
          } else {
            warnings.push('PIN legacy in formato non valido: non migrato.');
          }
        }
      }
    }

    settingsForMigration = { ...settingsToSave };
    const saveSetRes = storage.writeJson(STORAGE_KEYS.SETTINGS, settingsToSave);
    if (!saveSetRes.ok) {
      return {
        ok: false,
        migrated: false,
        errorCode: saveSetRes.errorCode,
        warnings: [...warnings, 'Impossibile salvare le impostazioni migrate.'],
        migratedWeeks,
      };
    }
  }

  // 2. Migrazione settimane ('ywYYYY-M-D' -> 'yago_week_YYYY-MM-DD')
  for (const legacyKey of legacyWeekKeys) {
    const normalizedWeekKey = normalizeLegacyWeekKey(legacyKey);
    if (!normalizedWeekKey) {
      warnings.push(`Chiave settimana legacy "${legacyKey}" con data non valida: conservata intatta e non migrata.`);
      skippedKeys.push(legacyKey);
      continue;
    }

    const targetKey = storage.weekStorageKey(normalizedWeekKey);
    const existingTarget = storage.readJson(targetKey);
    if (existingTarget.ok && !existingTarget.missing) {
      // Non sovrascrive dati v2 già presenti
      continue;
    }

    const legacyWeekRes = storage.readJson(legacyKey);
    if (!legacyWeekRes.ok) {
      warnings.push(`Chiave settimana legacy "${legacyKey}" corrotta: conservata intatta e non migrata.`);
      skippedKeys.push(legacyKey);
      continue;
    }

    const rawWeek = legacyWeekRes.data;
    if (!rawWeek || typeof rawWeek !== 'object' || !Array.isArray(rawWeek.d) || rawWeek.d.length !== 7) {
      warnings.push(`Chiave settimana legacy "${legacyKey}" con struttura inattesa: conservata intatta e non migrata.`);
      skippedKeys.push(legacyKey);
      continue;
    }

    const migratedWeek = {
      weekKey: normalizedWeekKey,
      days: rawWeek.d.map((rawDay, idx) => migrateLegacyDay(rawDay, idx, warnings, legacyKey)),
    };

    // VER-02: se nel prototipo v1 la ricompensa Switch del giorno risultava già completata
    // (dn.ric === true), contabilizza la quota di quel giorno come già utilizzata così da
    // impedire un secondo avvio nella giornata migrata senza alterare gli altri dati.
    for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
      const day = migratedWeek.days[dayIndex];
      if (day.dn.ric === true) {
        const allowance = computeDailySwitchAllowance(dayIndex, migratedWeek, settingsForMigration);
        day.switchUsedSeconds = Math.max(0, Math.round(allowance.earnedMinutes * 60));
      }
    }

    if (!isValidWeekState(migratedWeek)) {
      warnings.push(`Migrazione incoerente per "${legacyKey}": chiave sorgente conservata intatta.`);
      skippedKeys.push(legacyKey);
      continue;
    }

    const saveWeekRes = storage.writeJson(targetKey, migratedWeek);
    if (!saveWeekRes.ok) {
      return {
        ok: false,
        migrated: false,
        errorCode: saveWeekRes.errorCode,
        warnings: [...warnings, `Impossibile salvare la settimana migrata ${normalizedWeekKey}.`],
        migratedWeeks,
      };
    }

    migratedWeeks.push(normalizedWeekKey);
  }

  // 3. Salva metadati v2 (segna migrazione completata)
  const nowIso = new Date(nowFn()).toISOString();
  const meta = {
    schemaVersion: SCHEMA_VERSION,
    migratedFromLegacy: hasLegacyData,
    migratedAt: nowIso,
    lastUpdatedAt: nowIso,
    migratedWeeks,
    skippedLegacyKeys: skippedKeys,
    migrationWarnings: warnings,
  };

  const saveMetaRes = storage.writeJson(STORAGE_KEYS.META, meta);
  if (!saveMetaRes.ok) {
    return {
      ok: false,
      migrated: false,
      errorCode: saveMetaRes.errorCode,
      warnings: [...warnings, 'Impossibile salvare i metadati di migrazione.'],
      migratedWeeks,
    };
  }

  return {
    ok: true,
    migrated: hasLegacyData,
    alreadyUpToDate: false,
    warnings,
    migratedWeeks,
    skippedKeys,
  };
}

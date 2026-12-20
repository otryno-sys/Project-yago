import { STORAGE_KEYS } from '../core/config.js';

/**
 * Wrapper resiliente sopra localStorage (o Storage iniettabile per i test).
 * Non sopprime silenziosamente gli errori: restituisce sempre { ok, data?, errorCode?, error? }.
 */

export const STORAGE_ERRORS = Object.freeze({
  UNAVAILABLE: 'STORAGE_UNAVAILABLE',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  CORRUPTED_JSON: 'CORRUPTED_JSON',
  WRITE_FAILED: 'WRITE_FAILED',
  READ_FAILED: 'READ_FAILED',
});

function isQuotaError(err) {
  if (!err) return false;
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014
  );
}

/**
 * Crea un adattatore storage.
 * @param {Storage | null} backend - default: globalThis.localStorage
 */
export function createStorage(backend = null) {
  const getBackend = () => {
    if (backend) return backend;
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  };

  function isAvailable() {
    const b = getBackend();
    if (!b) return false;
    try {
      const probe = '__yago_probe__';
      b.setItem(probe, '1');
      b.removeItem(probe);
      return true;
    } catch {
      return false;
    }
  }

  function getRaw(key) {
    const b = getBackend();
    if (!b) return { ok: false, errorCode: STORAGE_ERRORS.UNAVAILABLE };
    try {
      return { ok: true, data: b.getItem(key) };
    } catch (error) {
      return { ok: false, errorCode: STORAGE_ERRORS.READ_FAILED, error };
    }
  }

  function readJson(key) {
    const rawRes = getRaw(key);
    if (!rawRes.ok) return rawRes;
    if (rawRes.data === null || rawRes.data === undefined) {
      return { ok: true, data: null, missing: true };
    }
    try {
      return { ok: true, data: JSON.parse(rawRes.data), missing: false };
    } catch (error) {
      return {
        ok: false,
        errorCode: STORAGE_ERRORS.CORRUPTED_JSON,
        raw: rawRes.data,
        error,
      };
    }
  }

  function writeJson(key, value) {
    const b = getBackend();
    if (!b) return { ok: false, errorCode: STORAGE_ERRORS.UNAVAILABLE };
    try {
      b.setItem(key, JSON.stringify(value));
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        errorCode: isQuotaError(error)
          ? STORAGE_ERRORS.QUOTA_EXCEEDED
          : STORAGE_ERRORS.WRITE_FAILED,
        error,
      };
    }
  }

  function remove(key) {
    const b = getBackend();
    if (!b) return { ok: false, errorCode: STORAGE_ERRORS.UNAVAILABLE };
    try {
      b.removeItem(key);
      return { ok: true };
    } catch (error) {
      return { ok: false, errorCode: STORAGE_ERRORS.WRITE_FAILED, error };
    }
  }

  function listKeys() {
    const b = getBackend();
    if (!b) return { ok: false, errorCode: STORAGE_ERRORS.UNAVAILABLE, data: [] };
    try {
      const keys = [];
      for (let i = 0; i < b.length; i++) {
        const k = b.key(i);
        if (typeof k === 'string') keys.push(k);
      }
      return { ok: true, data: keys };
    } catch (error) {
      return { ok: false, errorCode: STORAGE_ERRORS.READ_FAILED, data: [], error };
    }
  }

  function weekStorageKey(weekKey) {
    return `${STORAGE_KEYS.WEEK_PREFIX}${weekKey}`;
  }

  return {
    isAvailable,
    getRaw,
    readJson,
    writeJson,
    remove,
    listKeys,
    weekStorageKey,
  };
}

/**
 * Storage in memoria per test automatici e simulazione di errori (quota, corruzione, ecc.).
 */
export function createMemoryStorage(initialEntries = {}, hooks = {}) {
  const map = new Map(Object.entries(initialEntries));
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k) {
      if (hooks.onGetItem) hooks.onGetItem(k);
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      if (hooks.onSetItem) hooks.onSetItem(k, v);
      map.set(String(k), String(v));
    },
    removeItem(k) {
      if (hooks.onRemoveItem) hooks.onRemoveItem(k);
      map.delete(k);
    },
    clear() {
      map.clear();
    },
    _dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

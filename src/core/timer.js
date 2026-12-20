import { JOLLY_GRACE_SECONDS, STORAGE_KEYS } from './config.js';

/**
 * Motore Timer persistente basato su timestamp (risolve BUG-05, BUG-06, BUG-07, BUG-10, VER-01, VER-04).
 *
 * Stati possibili:
 * - 'running': timer in corso, basato su endAt = timestamp assoluto ms.
 * - 'paused': timer in pausa, memorizza pausedRemainingMs.
 * - 'finished': timer scaduto, in attesa di conferma ("Fatto ✔" / "Chiudi").
 *
 * Garanzie:
 * - Resiste a chiusura/riapertura e standby del dispositivo.
 * - Impedisce doppio tap / avvii sovrapposti.
 * - Protezione contro salti indietro dell'orologio di sistema (VER-01):
 *   traccia `lastSeenAt` e clampa sempre `remainingMs <= totalSeconds * 1000`
 *   e `graceMs <= graceSeconds * 1000`, così il tempo residuo non può mai aumentare.
 *   Limite noto dell'orologio civile: se l'app è chiusa e l'orologio viene spostato
 *   indietro durante la chiusura, il tempo trascorso a app chiusa non è misurabile
 *   dal solo orologio civile; `lastSeenAt` garantisce comunque che il residuo non
 *   cresca mai oltre l'ultimo valore osservato.
 * - Per Switch: contabilizza esattamente i secondi fruiti (con Math.ceil su >0 ms,
 *   nessun doppio conteggio, nessun minuto gratis).
 * - Per Jolly (D3): finestra di grazia di 10 s con annullamento; consumo effettivo solo dopo la finestra.
 */

let timerSeq = 0;

function shortRandHex() {
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint8Array(2);
    globalThis.crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
}

export function createTimerController({
  storage,
  clock = () => Date.now(),
  platform,
  onCommitSwitchSeconds = () => {},
  onCommitJolly = () => {},
  onMarkActivityDone = () => {},
  onStateChange = () => {},
}) {
  let state = null;

  function persist() {
    if (!storage) return;
    if (state) {
      storage.writeJson(STORAGE_KEYS.ACTIVE_TIMER, state);
    } else {
      storage.remove(STORAGE_KEYS.ACTIVE_TIMER);
    }
  }

  /**
   * Rileva eventuali salti indietro dell'orologio di sistema (o timestamp corrotti)
   * e riallinea `endAt` / `graceEndAt` affinché il residuo non aumenti mai.
   */
  function guardClockRollback(now) {
    if (!state || state.status !== 'running') return false;
    let adjusted = false;
    const maxTotalMs = state.totalSeconds * 1000;
    const maxGraceMs = (state.graceSeconds || 0) * 1000;

    if (typeof state.lastSeenAt === 'number' && Number.isFinite(state.lastSeenAt)) {
      if (now < state.lastSeenAt) {
        const rollbackMs = state.lastSeenAt - now;
        if (typeof state.endAt === 'number') {
          state.endAt -= rollbackMs;
        }
        if (state.type === 'jolly' && !state.jollyCommitted && typeof state.graceEndAt === 'number') {
          state.graceEndAt -= rollbackMs;
        }
        state.lastSeenAt = now;
        adjusted = true;
      } else if (now > state.lastSeenAt) {
        state.lastSeenAt = now;
      }
    } else {
      state.lastSeenAt = now;
      adjusted = true;
    }

    // Clamp assoluto di sicurezza: il residuo non può mai superare la durata originale
    if (typeof state.endAt === 'number' && state.endAt - now > maxTotalMs) {
      state.endAt = now + maxTotalMs;
      adjusted = true;
    }
    if (
      state.type === 'jolly' &&
      !state.jollyCommitted &&
      typeof state.graceEndAt === 'number' &&
      state.graceEndAt - now > maxGraceMs
    ) {
      state.graceEndAt = now + maxGraceMs;
      adjusted = true;
    }

    return adjusted;
  }

  function getSnapshot(now = clock()) {
    if (!state) return null;

    const totalMs = state.totalSeconds * 1000;
    const effectiveNow =
      typeof state.lastSeenAt === 'number' && Number.isFinite(state.lastSeenAt)
        ? Math.max(now, state.lastSeenAt)
        : now;

    let remainingMs = 0;
    if (state.status === 'running') {
      remainingMs = Math.min(totalMs, Math.max(0, state.endAt - effectiveNow));
    } else if (state.status === 'paused') {
      remainingMs = Math.min(totalMs, Math.max(0, state.pausedRemainingMs || 0));
    } else {
      remainingMs = 0;
    }

    const remainingSeconds = Math.ceil(remainingMs / 1000);
    const progressPct = totalMs > 0
      ? Math.min(100, Math.max(0, ((totalMs - remainingMs) / totalMs) * 100))
      : 100;

    let graceRemainingSeconds = 0;
    let canCancelGrace = false;
    if (state.type === 'jolly' && !state.jollyCommitted && state.status !== 'finished') {
      const maxGraceMs = (state.graceSeconds || 0) * 1000;
      const graceMs = state.status === 'paused'
        ? Math.min(maxGraceMs, Math.max(0, state.pausedGraceRemainingMs || 0))
        : Math.min(maxGraceMs, Math.max(0, (state.graceEndAt || 0) - effectiveNow));
      graceRemainingSeconds = Math.ceil(graceMs / 1000);
      canCancelGrace = graceMs > 0;
    }

    return {
      ...state,
      remainingMs,
      remainingSeconds,
      progressPct,
      graceRemainingSeconds,
      canCancelGrace,
    };
  }

  function notify(now = clock()) {
    onStateChange(getSnapshot(now));
  }

  function commitJollyIfDue(now) {
    if (!state || state.type !== 'jolly' || state.jollyCommitted) return false;
    if (state.status === 'running' && now >= state.graceEndAt) {
      state.jollyCommitted = true;
      persist();
      onCommitJolly(state.weekKey, state.dayIndex);
      return true;
    }
    return false;
  }

  function commitSwitchDelta(secondsToTotal) {
    if (!state || state.type !== 'switch') return 0;
    const clampedTotal = Math.min(state.totalSeconds, Math.max(0, Math.round(secondsToTotal)));
    const delta = Math.max(0, clampedTotal - (state.countedSeconds || 0));
    if (delta > 0) {
      state.countedSeconds = (state.countedSeconds || 0) + delta;
      persist();
      onCommitSwitchSeconds(state.weekKey, state.dayIndex, delta);
    }
    return delta;
  }

  function evaluate(now = clock()) {
    if (!state || state.status !== 'running') {
      return getSnapshot(now);
    }

    let changed = false;

    // 0. Protezione da salti indietro dell'orologio + aggiornamento lastSeenAt
    if (guardClockRollback(now)) {
      persist();
      changed = true;
    } else if (now - (state.lastPersistedAt || 0) >= 5000) {
      // Aggiorna periodicamente lastSeenAt in storage così sopravvive a chiusure improvvise
      state.lastPersistedAt = now;
      persist();
    }

    // 1. Verifica scadenza finestra di grazia Jolly (D3)
    if (commitJollyIfDue(now)) {
      changed = true;
    }

    const totalMs = state.totalSeconds * 1000;
    const remainingMs = Math.min(totalMs, Math.max(0, state.endAt - now));
    const remainingSeconds = Math.ceil(remainingMs / 1000);

    // 2. Avviso intermedio (es. 5 minuti prima della fine Switch)
    if (
      state.warnAtSeconds > 0 &&
      !state.warned &&
      state.totalSeconds > state.warnAtSeconds &&
      remainingSeconds <= state.warnAtSeconds &&
      remainingSeconds > 0
    ) {
      state.warned = true;
      changed = true;
      persist();
      platform?.beep?.(2);
      platform?.vibrate?.();
    }

    // 3. Scadenza naturale del timer
    if (remainingMs <= 0) {
      state.status = 'finished';
      if (state.type === 'jolly' && !state.jollyCommitted) {
        state.jollyCommitted = true;
        onCommitJolly(state.weekKey, state.dayIndex);
      }
      if (state.type === 'switch') {
        commitSwitchDelta(state.totalSeconds);
      }
      persist();
      platform?.releaseWakeLock?.();
      platform?.beep?.(state.endBeeps || 4);
      platform?.vibrate?.();
      changed = true;
    }

    const snap = getSnapshot(now);
    if (changed) notify(now);
    return snap;
  }

  function start(options) {
    const now = clock();

    // Protezione contro doppio tap / avvii multipli sovrapposti
    if (state && (state.status === 'running' || state.status === 'paused')) {
      return { ok: false, reason: 'TIMER_ALREADY_ACTIVE', snapshot: getSnapshot(now) };
    }

    const totalSeconds = Math.floor(Number(options?.totalSeconds));
    if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
      return { ok: false, reason: 'INVALID_DURATION' };
    }

    const type = options.type || 'activity';
    const graceSeconds =
      type === 'jolly'
        ? Math.min(options.graceSeconds ?? JOLLY_GRACE_SECONDS, totalSeconds)
        : 0;

    timerSeq += 1;
    state = {
      id: `t_${now}_${String(timerSeq).padStart(3, '0')}_${shortRandHex()}`,
      type,
      weekKey: options.weekKey,
      dayIndex: options.dayIndex,
      activityId: options.activityId || null,
      label: options.label || 'Timer',
      totalSeconds,
      warnAtSeconds: Number(options.warnAtSeconds) || 0,
      warnMessage: options.warnMessage || '',
      endMessage: options.endMessage || 'Tempo finito!',
      endBeeps: Number(options.endBeeps) || 4,
      status: 'running',
      startedAt: now,
      lastSeenAt: now,
      lastPersistedAt: now,
      endAt: now + totalSeconds * 1000,
      pausedRemainingMs: null,
      pausedGraceRemainingMs: null,
      warned: false,
      countedSeconds: 0,
      graceSeconds,
      graceEndAt: type === 'jolly' ? now + graceSeconds * 1000 : null,
      jollyCommitted: false,
    };

    persist();
    platform?.unlockAudio?.();
    platform?.acquireWakeLock?.();
    notify(now);
    return { ok: true, snapshot: getSnapshot(now) };
  }

  function pause() {
    const now = clock();
    if (!state || state.status !== 'running') {
      return { ok: false, reason: 'NOT_RUNNING' };
    }
    evaluate(now);
    if (!state || state.status !== 'running') {
      return { ok: false, reason: 'ALREADY_FINISHED' };
    }

    const totalMs = state.totalSeconds * 1000;
    const maxGraceMs = (state.graceSeconds || 0) * 1000;

    state.pausedRemainingMs = Math.min(totalMs, Math.max(0, state.endAt - now));
    if (state.type === 'jolly' && !state.jollyCommitted && state.graceEndAt != null) {
      state.pausedGraceRemainingMs = Math.min(maxGraceMs, Math.max(0, state.graceEndAt - now));
    }
    state.status = 'paused';
    state.endAt = null;
    state.lastSeenAt = now;
    state.lastPersistedAt = now;
    persist();
    platform?.releaseWakeLock?.();
    notify(now);
    return { ok: true, snapshot: getSnapshot(now) };
  }

  function resume() {
    const now = clock();
    if (!state || state.status !== 'paused') {
      return { ok: false, reason: 'NOT_PAUSED' };
    }

    const totalMs = state.totalSeconds * 1000;
    const maxGraceMs = (state.graceSeconds || 0) * 1000;
    const safeRem = Math.min(totalMs, Math.max(0, state.pausedRemainingMs || 0));

    state.endAt = now + safeRem;
    if (state.type === 'jolly' && !state.jollyCommitted && state.pausedGraceRemainingMs != null) {
      const safeGrace = Math.min(maxGraceMs, Math.max(0, state.pausedGraceRemainingMs));
      state.graceEndAt = now + safeGrace;
    }
    state.pausedRemainingMs = null;
    state.pausedGraceRemainingMs = null;
    state.lastSeenAt = now;
    state.lastPersistedAt = now;
    state.status = 'running';
    persist();
    platform?.acquireWakeLock?.();
    notify(now);
    return { ok: true, snapshot: getSnapshot(now) };
  }

  /**
   * Annulla un Jolly entro la finestra di grazia di 10 s (Decisione D3) senza consumare gettoni.
   */
  function cancelJollyGrace() {
    const now = clock();
    if (!state || state.type !== 'jolly') {
      return { ok: false, reason: 'NOT_JOLLY' };
    }
    if (state.status === 'running') {
      evaluate(now);
    }
    if (!state || state.jollyCommitted || state.status === 'finished') {
      return { ok: false, reason: 'GRACE_EXPIRED', snapshot: getSnapshot(now) };
    }

    state = null;
    persist();
    platform?.releaseWakeLock?.();
    notify(now);
    return { ok: true, cancelled: true };
  }

  /**
   * Arresto confermato della sessione attiva.
   * Per la Switch scala i secondi effettivamente trascorsi (Math.ceil su >0 ms, VER-04)
   * così da non regalare mai minuti gratuiti.
   */
  function stop() {
    const now = clock();
    if (!state) return { ok: false, reason: 'NO_TIMER' };

    if (state.status === 'running') {
      evaluate(now);
    }

    const jollyCancelledDuringGrace = Boolean(
      state && state.type === 'jolly' && !state.jollyCommitted && state.status !== 'finished'
    );

    let committedSwitchSeconds = 0;
    if (state && state.type === 'switch' && state.status !== 'finished') {
      const totalMs = state.totalSeconds * 1000;
      const remainingMs =
        state.status === 'paused'
          ? Math.min(totalMs, Math.max(0, state.pausedRemainingMs || 0))
          : Math.min(totalMs, Math.max(0, (state.endAt || now) - now));
      const elapsedMs = Math.max(0, totalMs - remainingMs);
      const elapsedSeconds =
        elapsedMs > 0 ? Math.min(state.totalSeconds, Math.ceil(elapsedMs / 1000)) : 0;
      committedSwitchSeconds = commitSwitchDelta(elapsedSeconds);
    }

    state = null;
    persist();
    platform?.releaseWakeLock?.();
    notify(now);
    return { ok: true, committedSwitchSeconds, jollyCancelledDuringGrace };
  }

  /**
   * Chiude un timer completato; se markDone=true marca l'attività come completata.
   */
  function completeAndClose(markDone = true) {
    const now = clock();
    if (!state) return { ok: false, reason: 'NO_TIMER' };

    if (state.status === 'running') {
      evaluate(now);
    }

    const finishedState = state;
    state = null;
    persist();
    platform?.releaseWakeLock?.();

    if (markDone && finishedState.activityId) {
      onMarkActivityDone(finishedState.weekKey, finishedState.dayIndex, finishedState.activityId);
    }

    notify(now);
    return { ok: true };
  }

  /**
   * Ricostruisce lo stato del timer alla riapertura dell'applicazione.
   */
  function restore() {
    const now = clock();
    if (!storage) return null;
    const res = storage.readJson(STORAGE_KEYS.ACTIVE_TIMER);
    if (!res.ok || res.missing || !res.data) {
      state = null;
      return null;
    }

    const saved = res.data;
    if (!saved || typeof saved !== 'object' || !saved.totalSeconds || saved.totalSeconds <= 0) {
      storage.remove(STORAGE_KEYS.ACTIVE_TIMER);
      state = null;
      return null;
    }

    state = saved;
    const snap = evaluate(now);
    if (state && state.status === 'running') {
      platform?.acquireWakeLock?.();
    }
    notify(now);
    return snap;
  }

  /**
   * Gestisce ritorno in primo piano / risveglio dallo standby (visibilitychange / pageshow).
   */
  function handleVisibilityChange(isVisible) {
    if (!isVisible || !state) return getSnapshot();
    const now = clock();
    const snap = evaluate(now);
    if (state && state.status === 'running') {
      platform?.acquireWakeLock?.();
    }
    notify(now);
    return snap;
  }

  return {
    start,
    evaluate,
    pause,
    resume,
    cancelJollyGrace,
    stop,
    completeAndClose,
    restore,
    handleVisibilityChange,
    getSnapshot,
    isActive: () => Boolean(state),
  };
}

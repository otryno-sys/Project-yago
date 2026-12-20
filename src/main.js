import {
  DEFAULT_SETTINGS,
  STAR_LABELS,
  STAR_POINTS,
  STORAGE_KEYS,
  SWITCH_WARNING_SECONDS,
} from './core/config.js';
import {
  getDayIndex,
  getDayPlan,
  getWeekKey,
  loadOrCreateWeek,
  markActivityDone,
  saveWeek,
  toggleActivity,
  toggleStar,
} from './core/missions.js';
import {
  formatDurationCompact,
  getDailySwitchBalance,
  recordSwitchUsage,
  resetDailySwitchUsage,
} from './core/minutes.js';
import { commitJollyConsumption, getJollyStatus, restoreOneJolly } from './core/jolly.js';
import { createBlankWeek, sanitizeSettings } from './core/validation.js';
import { createTimerController } from './core/timer.js';
import {
  HISTORY_EVENT_TYPES,
  createHistoryLogger,
  listWeeklySummaries,
} from './core/history.js';
import { createStorage } from './data/storage.js';
import { runMigrationIfNeeded } from './data/migration.js';
import { createBrowserPlatform } from './platform/platform.js';
import { renderMainView, renderTabs, renderTitle } from './ui/mainView.js';
import { createTimerView } from './ui/timerView.js';
import { createAdultView } from './ui/adultView.js';

/**
 * Bootstrap dell'applicazione modulare Missione Yago (Fase 3).
 */
export function bootApp() {
  const h1El = document.querySelector('#h1');
  const tabsEl = document.querySelector('#tabs');
  const mainEl = document.querySelector('#main');
  const overlayEl = document.querySelector('#ov');
  const modalEl = document.querySelector('#md');
  const adultBtn = document.querySelector('#adult-btn');

  const storage = createStorage();
  const platform = createBrowserPlatform();

  let storageWarning = '';
  let migrationWarnings = [];

  // 1. Verifica disponibilità storage e migrazione non distruttiva v1 -> v2
  if (!storage.isAvailable()) {
    storageWarning = 'Archiviazione locale non disponibile: i progressi non verranno salvati alla chiusura.';
  } else {
    const mig = runMigrationIfNeeded(storage);
    if (!mig.ok) {
      storageWarning = 'Attenzione: problema durante la migrazione dei dati esistenti. I dati originali sono stati conservati.';
    }
    if (mig.warnings && mig.warnings.length > 0) {
      migrationWarnings = mig.warnings;
    }
  }

  // 2. Caricamento impostazioni v2
  let settings = { ...DEFAULT_SETTINGS };
  const settingsRes = storage.readJson(STORAGE_KEYS.SETTINGS);
  if (settingsRes.ok && settingsRes.data) {
    const sanitized = sanitizeSettings(settingsRes.data);
    settings = { ...sanitized.settings };
    if (settingsRes.data.pinHash && settingsRes.data.pinSalt) {
      settings.pinHash = settingsRes.data.pinHash;
      settings.pinSalt = settingsRes.data.pinSalt;
    }
  } else if (!settingsRes.ok) {
    storageWarning = 'Impossibile leggere le impostazioni salvate: usati i valori predefiniti.';
  }

  // 3. Stato settimana e giorno corrente
  let todayWeekKey = getWeekKey();
  let todayDayIndex = getDayIndex();
  let currentDayIndex = todayDayIndex;
  let weekState = loadWeekSafe(todayWeekKey);

  function loadWeekSafe(weekKey) {
    const res = loadOrCreateWeek(storage, weekKey);
    if (!res.ok) {
      storageWarning = 'Attenzione: impossibile leggere i dati della settimana corrente. Dati originali non sovrascritti.';
    }
    return res.week;
  }

  function persistWeek(targetWeek = weekState) {
    const res = saveWeek(storage, targetWeek);
    if (!res.ok) {
      storageWarning = 'Attenzione: impossibile salvare i progressi (memoria piena o archiviazione bloccata).';
    }
  }

  function persistSettings(nextSettings) {
    settings = nextSettings;
    const res = storage.writeJson(STORAGE_KEYS.SETTINGS, settings);
    if (!res.ok) {
      storageWarning = 'Attenzione: impossibile salvare le impostazioni.';
    }
  }

  /** Aggiorna una specifica settimana (anche diversa da quella visualizzata, es. dopo mezzanotte). */
  function mutateWeekByKey(targetWeekKey, mutator) {
    if (targetWeekKey === weekState.weekKey) {
      mutator(weekState);
      persistWeek(weekState);
    } else {
      const other = loadWeekSafe(targetWeekKey);
      mutator(other);
      persistWeek(other);
    }
  }

  /** Controlla cambio giorno / cambio settimana se la pagina resta aperta oltre la mezzanotte. */
  function syncCalendarIfNeeded() {
    const nowWeekKey = getWeekKey();
    const nowDayIndex = getDayIndex();
    let changed = false;

    if (nowWeekKey !== todayWeekKey) {
      todayWeekKey = nowWeekKey;
      todayDayIndex = nowDayIndex;
      currentDayIndex = nowDayIndex;
      weekState = loadWeekSafe(todayWeekKey);
      changed = true;
    } else if (nowDayIndex !== todayDayIndex) {
      const wasOnToday = currentDayIndex === todayDayIndex;
      todayDayIndex = nowDayIndex;
      if (wasOnToday) {
        currentDayIndex = nowDayIndex;
        changed = true;
      }
    }
    return changed;
  }

  // 4. Storico eventi (centralizzato) + Timer View + Controller persistente
  const historyLogger = createHistoryLogger({ storage });
  const timerView = createTimerView(overlayEl);
  let tickInterval = null;

  function getActivityLabel(dayIdx, actId) {
    const act = getDayPlan(dayIdx).find((r) => r.id === actId);
    return act ? act.l : actId;
  }

  const timerController = createTimerController({
    storage,
    platform,
    onCommitSwitchSeconds: (wk, dayIdx, deltaSeconds) => {
      let totalUsed = 0;
      mutateWeekByKey(wk, (w) => {
        totalUsed = recordSwitchUsage(w, dayIdx, deltaSeconds);
      });
      if (deltaSeconds > 0) {
        const snap = timerController.getSnapshot();
        historyLogger.record({
          type: HISTORY_EVENT_TYPES.SWITCH_USED,
          weekKey: wk,
          dayIndex: dayIdx,
          summary: `Switch usata: ${formatDurationCompact(deltaSeconds)} (totale giorno: ${formatDurationCompact(totalUsed)})`,
          meta: { deltaSeconds, totalUsedSeconds: totalUsed },
          dedupeKey: snap?.id ? `switch:${snap.id}:${totalUsed}` : undefined,
        });
      }
      renderAll();
    },
    onCommitJolly: (wk, dayIdx) => {
      let committed = false;
      let usedCount = 0;
      mutateWeekByKey(wk, (w) => {
        const res = commitJollyConsumption(w, dayIdx, settings);
        committed = res.ok;
        usedCount = res.used;
      });
      if (committed) {
        const snap = timerController.getSnapshot();
        historyLogger.record({
          type: HISTORY_EVENT_TYPES.JOLLY_USED,
          weekKey: wk,
          dayIndex: dayIdx,
          summary: `Jolly usato (${usedCount}/${settings.jn})`,
          meta: { usedCount, totalAllowed: settings.jn },
          dedupeKey: snap?.id ? `jolly:${snap.id}` : undefined,
        });
      }
      renderAll();
    },
    onMarkActivityDone: (wk, dayIdx, actId) => {
      let wasAlreadyDone = false;
      mutateWeekByKey(wk, (w) => {
        wasAlreadyDone = Boolean(w.days[dayIdx]?.dn?.[actId]);
        markActivityDone(w, dayIdx, actId, true);
      });
      if (!wasAlreadyDone) {
        historyLogger.record({
          type: HISTORY_EVENT_TYPES.ACTIVITY_COMPLETED,
          weekKey: wk,
          dayIndex: dayIdx,
          summary: `Attività completata (timer): ${getActivityLabel(dayIdx, actId)}`,
          meta: { activityId: actId, source: 'timer' },
        });
      }
      renderAll();
    },
    onStateChange: (snapshot) => {
      timerView.render(snapshot);
      syncTickLoop(snapshot);
    },
  });

  function syncTickLoop(snapshot) {
    if (snapshot && snapshot.status === 'running') {
      if (!tickInterval) {
        tickInterval = setInterval(() => {
          const snap = timerController.evaluate();
          timerView.render(snap);
        }, 250);
      }
    } else if (tickInterval) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
  }

  // 5. Area Adulti (unica porta di accesso allo Storico)
  const adultView = createAdultView(modalEl, {
    getState: () => ({
      settings,
      weekState,
      currentDayIndex,
      migrationWarnings,
    }),
    getHistoryData: () => ({
      historyState: historyLogger.getGroupedByDay(),
      weeklySummaries: listWeeklySummaries(storage, settings),
    }),
    onSaveSettings: (nextSettings) => {
      const numericChanged = ['sw', 'red', 'all', 'jp', 'jn'].some(
        (k) => settings[k] !== nextSettings[k]
      );
      persistSettings(nextSettings);
      if (numericChanged) {
        historyLogger.record({
          type: HISTORY_EVENT_TYPES.ADULT_SETTINGS_UPDATED,
          weekKey: weekState.weekKey,
          dayIndex: currentDayIndex,
          summary: `Impostazioni aggiornate (Switch ${nextSettings.sw}/${nextSettings.red} min, Dom ${nextSettings.all} min, Jolly ${nextSettings.jn}×${nextSettings.jp} min)`,
          meta: {
            sw: nextSettings.sw,
            red: nextSettings.red,
            all: nextSettings.all,
            jp: nextSettings.jp,
            jn: nextSettings.jn,
          },
        });
      }
      renderAll();
    },
    onRestoreJolly: () => {
      const res = restoreOneJolly(weekState, currentDayIndex);
      persistWeek(weekState);
      if (res.ok) {
        historyLogger.record({
          type: HISTORY_EVENT_TYPES.ADULT_RESTORE_JOLLY,
          weekKey: weekState.weekKey,
          dayIndex: currentDayIndex,
          summary: `Area Adulti: restituito 1 Jolly (usati: ${res.used}/${settings.jn})`,
          meta: { usedAfter: res.used },
        });
      }
      renderAll();
    },
    onResetDaySwitch: () => {
      const previousUsedSeconds = weekState.days[currentDayIndex]?.switchUsedSeconds || 0;
      resetDailySwitchUsage(weekState, currentDayIndex);
      persistWeek(weekState);
      if (previousUsedSeconds > 0) {
        historyLogger.record({
          type: HISTORY_EVENT_TYPES.ADULT_RESET_DAY_SWITCH,
          weekKey: weekState.weekKey,
          dayIndex: currentDayIndex,
          summary: `Area Adulti: azzerati minuti Switch del giorno (erano ${formatDurationCompact(previousUsedSeconds)})`,
          meta: { previousUsedSeconds },
        });
      }
      renderAll();
    },
    onResetWeek: () => {
      const wk = weekState.weekKey;
      weekState = createBlankWeek(wk);
      persistWeek(weekState);
      // Lo storico NON viene mai cancellato all'azzeramento settimana; l'evento viene registrato
      historyLogger.record({
        type: HISTORY_EVENT_TYPES.ADULT_RESET_WEEK,
        weekKey: wk,
        dayIndex: currentDayIndex,
        summary: `Area Adulti: azzerata la settimana corrente (${wk})`,
        meta: { weekKey: wk },
      });
      renderAll();
    },
    onClose: () => {
      renderAll();
    },
  });

  // 6. Render generale
  function renderAll() {
    syncCalendarIfNeeded();
    renderTabs(tabsEl, currentDayIndex);
    renderMainView(mainEl, {
      weekState,
      currentDayIndex,
      settings,
      storageWarning,
    });
  }

  // 7. Event listeners delegati
  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="select-day"]');
    if (!btn) return;
    currentDayIndex = Number(btn.dataset.day);
    renderAll();
  });

  mainEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.action;

    syncCalendarIfNeeded();

    if (action === 'toggle-activity') {
      const actId = btn.dataset.id;
      toggleActivity(weekState, currentDayIndex, actId);
      const isNowDone = Boolean(weekState.days[currentDayIndex]?.dn?.[actId]);
      persistWeek(weekState);
      const label = getActivityLabel(currentDayIndex, actId);
      historyLogger.record({
        type: isNowDone
          ? HISTORY_EVENT_TYPES.ACTIVITY_COMPLETED
          : HISTORY_EVENT_TYPES.ACTIVITY_UNCHECKED,
        weekKey: weekState.weekKey,
        dayIndex: currentDayIndex,
        summary: isNowDone
          ? `Attività completata: ${label}`
          : `Spunta rimossa: ${label}`,
        meta: { activityId: actId, source: 'manual' },
      });
      renderAll();
    } else if (action === 'toggle-star') {
      const starIdx = Number(btn.dataset.star);
      toggleStar(weekState, currentDayIndex, starIdx);
      const isNowOn = Boolean(weekState.days[currentDayIndex]?.s?.[starIdx]);
      persistWeek(weekState);
      const pts = STAR_POINTS[starIdx] || 0;
      const starLabel = STAR_LABELS[starIdx] || `Stella ${starIdx + 1}`;
      historyLogger.record({
        type: isNowOn ? HISTORY_EVENT_TYPES.STAR_EARNED : HISTORY_EVENT_TYPES.STAR_REMOVED,
        weekKey: weekState.weekKey,
        dayIndex: currentDayIndex,
        summary: isNowOn
          ? `Stella assegnata (+${pts} min): ${starLabel}`
          : `Stella rimossa (-${pts} min): ${starLabel}`,
        meta: { starIndex: starIdx, minutesDelta: isNowOn ? pts : -pts },
      });
      renderAll();
    } else if (action === 'start-activity-timer') {
      const act = getDayPlan(currentDayIndex).find((r) => r.id === btn.dataset.id);
      if (!act || !act.tm) return;
      timerController.start({
        type: 'activity',
        weekKey: weekState.weekKey,
        dayIndex: currentDayIndex,
        activityId: act.id,
        label: act.l,
        totalSeconds: act.tm,
        endMessage: 'Tempo finito! Hai finito?',
        endBeeps: 4,
      });
    } else if (action === 'start-switch') {
      const balance = getDailySwitchBalance(currentDayIndex, weekState, settings);
      if (!balance.canStart) return;
      timerController.start({
        type: 'switch',
        weekKey: weekState.weekKey,
        dayIndex: currentDayIndex,
        activityId: 'ric',
        label: 'Switch',
        totalSeconds: balance.remainingSeconds,
        warnAtSeconds: SWITCH_WARNING_SECONDS,
        warnMessage: 'Mancano 5 minuti: salvo la partita!',
        endMessage: 'Tempo finito! Spengo sereno e consegno la Switch alla mamma.',
        endBeeps: 5,
      });
    } else if (action === 'start-jolly') {
      const jolly = getJollyStatus(weekState.days[currentDayIndex], settings);
      if (!jolly.canUse) return;
      timerController.start({
        type: 'jolly',
        weekKey: weekState.weekKey,
        dayIndex: currentDayIndex,
        label: 'Pausa Jolly',
        totalSeconds: settings.jp * 60,
        endMessage: 'Pausa finita! Ricomincio con calma.',
        endBeeps: 4,
      });
    }
  });

  overlayEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-timer-action]');
    if (!btn) return;
    const action = btn.dataset.timerAction;

    if (action === 'pause') {
      timerController.pause();
    } else if (action === 'resume') {
      timerController.resume();
    } else if (action === 'cancel-jolly') {
      const snapBefore = timerController.getSnapshot();
      const cancelRes = timerController.cancelJollyGrace();
      if (cancelRes.ok && cancelRes.cancelled) {
        historyLogger.record({
          type: HISTORY_EVENT_TYPES.JOLLY_CANCELLED,
          weekKey: snapBefore?.weekKey || weekState.weekKey,
          dayIndex: Number.isInteger(snapBefore?.dayIndex) ? snapBefore.dayIndex : currentDayIndex,
          summary: 'Jolly annullato entro la finestra di grazia (0 gettoni consumati)',
          meta: {},
          dedupeKey: snapBefore?.id ? `jolly-cancel:${snapBefore.id}` : undefined,
        });
      }
      renderAll();
    } else if (action === 'ask-stop') {
      timerView.setConfirmingStop(true);
      timerView.render(timerController.getSnapshot());
    } else if (action === 'abort-stop') {
      timerView.setConfirmingStop(false);
      timerView.render(timerController.getSnapshot());
    } else if (action === 'confirm-stop') {
      const snapBefore = timerController.getSnapshot();
      const stopRes = timerController.stop();
      if (stopRes.ok && stopRes.jollyCancelledDuringGrace) {
        historyLogger.record({
          type: HISTORY_EVENT_TYPES.JOLLY_CANCELLED,
          weekKey: snapBefore?.weekKey || weekState.weekKey,
          dayIndex: Number.isInteger(snapBefore?.dayIndex) ? snapBefore.dayIndex : currentDayIndex,
          summary: 'Jolly annullato entro la finestra di grazia (0 gettoni consumati)',
          meta: { via: 'stop' },
          dedupeKey: snapBefore?.id ? `jolly-cancel:${snapBefore.id}` : undefined,
        });
      }
      renderAll();
    } else if (action === 'complete-done') {
      timerController.completeAndClose(true);
      renderAll();
    } else if (action === 'complete-close') {
      timerController.completeAndClose(false);
      renderAll();
    }
  });

  adultBtn.addEventListener('click', () => adultView.open());

  // 8. Gestione standby / ritorno in primo piano / cambio giorno
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (syncCalendarIfNeeded()) {
        renderAll();
      }
      timerController.handleVisibilityChange(true);
    }
  });

  window.addEventListener('pageshow', () => {
    if (syncCalendarIfNeeded()) {
      renderAll();
    }
    timerController.handleVisibilityChange(true);
  });

  setInterval(() => {
    if (syncCalendarIfNeeded()) {
      renderAll();
    }
  }, 60_000);

  // 9. Primo render + eventuale ripristino timer persistito (VER-03: allinea il tab al giorno della sessione)
  renderTitle(h1El);
  const restoredTimer = timerController.restore();
  if (
    restoredTimer &&
    restoredTimer.weekKey === weekState.weekKey &&
    Number.isInteger(restoredTimer.dayIndex) &&
    restoredTimer.dayIndex >= 0 &&
    restoredTimer.dayIndex < 7
  ) {
    currentDayIndex = restoredTimer.dayIndex;
  }
  renderAll();
  if (restoredTimer) {
    timerView.render(restoredTimer);
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootApp);
  } else {
    bootApp();
  }
}

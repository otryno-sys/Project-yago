import {
  DEFAULT_SETTINGS,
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
  getDailySwitchBalance,
  recordSwitchUsage,
  resetDailySwitchUsage,
} from './core/minutes.js';
import { commitJollyConsumption, getJollyStatus, restoreOneJolly } from './core/jolly.js';
import { createBlankWeek, sanitizeSettings } from './core/validation.js';
import { createTimerController } from './core/timer.js';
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

  // 4. Timer View + Controller persistente
  const timerView = createTimerView(overlayEl);
  let tickInterval = null;

  const timerController = createTimerController({
    storage,
    platform,
    onCommitSwitchSeconds: (wk, dayIdx, deltaSeconds) => {
      mutateWeekByKey(wk, (w) => recordSwitchUsage(w, dayIdx, deltaSeconds));
      renderAll();
    },
    onCommitJolly: (wk, dayIdx) => {
      mutateWeekByKey(wk, (w) => commitJollyConsumption(w, dayIdx, settings));
      renderAll();
    },
    onMarkActivityDone: (wk, dayIdx, actId) => {
      mutateWeekByKey(wk, (w) => markActivityDone(w, dayIdx, actId, true));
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

  // 5. Area Adulti
  const adultView = createAdultView(modalEl, {
    getState: () => ({
      settings,
      weekState,
      currentDayIndex,
      migrationWarnings,
    }),
    onSaveSettings: (nextSettings) => {
      persistSettings(nextSettings);
      renderAll();
    },
    onRestoreJolly: () => {
      restoreOneJolly(weekState, currentDayIndex);
      persistWeek(weekState);
      renderAll();
    },
    onResetDaySwitch: () => {
      resetDailySwitchUsage(weekState, currentDayIndex);
      persistWeek(weekState);
      renderAll();
    },
    onResetWeek: () => {
      weekState = createBlankWeek(weekState.weekKey);
      persistWeek(weekState);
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
      toggleActivity(weekState, currentDayIndex, btn.dataset.id);
      persistWeek(weekState);
      renderAll();
    } else if (action === 'toggle-star') {
      toggleStar(weekState, currentDayIndex, Number(btn.dataset.star));
      persistWeek(weekState);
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
      timerController.cancelJollyGrace();
      renderAll();
    } else if (action === 'ask-stop') {
      timerView.setConfirmingStop(true);
      timerView.render(timerController.getSnapshot());
    } else if (action === 'abort-stop') {
      timerView.setConfirmingStop(false);
      timerView.render(timerController.getSnapshot());
    } else if (action === 'confirm-stop') {
      timerController.stop();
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

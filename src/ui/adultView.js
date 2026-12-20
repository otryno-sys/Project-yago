import { DAY_NAMES, SETTINGS_LIMITS } from '../core/config.js';
import {
  hasPinConfigured,
  prepareNewPin,
  preparePinChange,
  verifyPin,
} from '../core/auth.js';
import { validateSettings } from '../core/validation.js';
import { getJollyStatus } from '../core/jolly.js';
import { formatDurationCompact, getDailySwitchBalance } from '../core/minutes.js';
import { renderHistoryViewHtml } from './historyView.js';

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Vista Area Adulti (PIN sicuro, validazione rigorosa, correzioni giornaliere,
 * conferme per operazioni distruttive).
 */
export function createAdultView(modalEl, callbacks) {
  let resetConfirm = false;
  let switchResetConfirm = false;

  function close() {
    resetConfirm = false;
    switchResetConfirm = false;
    modalEl.hidden = true;
    modalEl.innerHTML = '';
  }

  function showBox(html) {
    modalEl.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`;
    modalEl.hidden = false;
    const firstInput = modalEl.querySelector('input');
    if (firstInput) setTimeout(() => firstInput.focus(), 40);
  }

  function openEntry(settings) {
    if (hasPinConfigured(settings)) {
      openPinPrompt(settings);
    } else {
      openPinSetup(settings, false);
    }
  }

  function openPinPrompt(settings, errorMsg = '') {
    showBox(`
      <h2>Solo adulti</h2>
      <p>Scrivi il PIN di 4 numeri</p>
      <form id="adult-pin-form" autocomplete="off">
        <input id="pn" name="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" required>
        <p id="pe" class="er">${escapeHtml(errorMsg)}</p>
        <button type="submit" class="go">OK</button>
        <button type="button" class="go g" data-adult-action="close">Annulla</button>
      </form>
    `);

    const form = modalEl.querySelector('#adult-pin-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const value = modalEl.querySelector('#pn').value.trim();
      if (verifyPin(value, settings)) {
        openPanel();
      } else {
        openPinPrompt(settings, 'PIN sbagliato');
      }
    });
  }

  function openPinSetup(settings, isChange, errorMsg = '') {
    const title = isChange ? 'Cambia PIN' : 'Crea il PIN';
    const subtitle = isChange
      ? 'Inserisci e conferma il nuovo PIN (4 numeri). Annullando il vecchio PIN resta attivo.'
      : '4 numeri, solo per gli adulti (inseriscilo due volte per sicurezza).';

    showBox(`
      <h2>${title}</h2>
      <p>${subtitle}</p>
      <form id="adult-pin-setup-form" autocomplete="off">
        <label>Nuovo PIN (4 cifre)
          <input id="pn1" type="password" inputmode="numeric" maxlength="4" autocomplete="off" required>
        </label>
        <label>Conferma PIN
          <input id="pn2" type="password" inputmode="numeric" maxlength="4" autocomplete="off" required>
        </label>
        <p id="pe" class="er">${escapeHtml(errorMsg)}</p>
        <button type="submit" class="go ok">Salva PIN</button>
        <button type="button" class="go g" data-adult-action="${isChange ? 'back-panel' : 'close'}">Annulla</button>
      </form>
    `);

    const form = modalEl.querySelector('#adult-pin-setup-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const p1 = modalEl.querySelector('#pn1').value.trim();
      const p2 = modalEl.querySelector('#pn2').value.trim();

      if (isChange) {
        const res = preparePinChange(settings, p1, p2);
        if (!res.ok) {
          openPinSetup(settings, true, res.error);
          return;
        }
        callbacks.onSaveSettings(res.settings);
        openPanel('PIN aggiornato correttamente.');
      } else {
        const res = prepareNewPin(p1, p2);
        if (!res.ok) {
          openPinSetup(settings, false, res.error);
          return;
        }
        callbacks.onSaveSettings({
          ...settings,
          pinSalt: res.record.pinSalt,
          pinHash: res.record.pinHash,
        });
        openPanel('PIN creato correttamente.');
      }
    });
  }

  function openPanel(statusMessage = '', errors = {}, draftValues = null) {
    const { settings, weekState, currentDayIndex, migrationWarnings } = callbacks.getState();
    const values = draftValues || settings;
    const dayName = DAY_NAMES[currentDayIndex] || 'Oggi';
    const jolly = getJollyStatus(weekState.days[currentDayIndex], settings);
    const balance = getDailySwitchBalance(currentDayIndex, weekState, settings);

    const fieldsHtml = Object.entries(SETTINGS_LIMITS)
      .map(([key, rule]) => {
        const err = errors[key] ? `<span class="field-err">${escapeHtml(errors[key])}</span>` : '';
        return `
          <label>${escapeHtml(rule.label)} (${rule.min}–${rule.max})
            <input name="${key}" type="number" inputmode="numeric" min="${rule.min}" max="${rule.max}" step="1" value="${escapeHtml(values[key])}" required>
            ${err}
          </label>
        `;
      })
      .join('');

    const warningsHtml =
      migrationWarnings && migrationWarnings.length > 0
        ? `<div class="adult-section"><h3>Avvisi migrazione dati</h3><p class="sm">${migrationWarnings.map(escapeHtml).join('<br>')}</p></div>`
        : '';

    showBox(`
      <h2>Area adulti</h2>
      ${statusMessage ? `<p class="ok-msg">${escapeHtml(statusMessage)}</p>` : ''}
      <form id="adult-settings-form" novalidate>
        ${fieldsHtml}
        <button type="submit" class="go ok">Salva impostazioni</button>
      </form>

      <hr>

      <div class="adult-section">
        <h3>Correzioni rapide – ${escapeHtml(dayName)}</h3>
        <p class="sm">Jolly usati: ${jolly.used} / ${jolly.total} · Switch usata: ${formatDurationCompact(balance.usedSeconds)}</p>
        <button type="button" class="go jl" ${jolly.used > 0 ? '' : 'disabled'} data-adult-action="restore-jolly">Restituisci 1 Jolly</button>
        <button type="button" class="go warn" ${balance.usedSeconds > 0 ? '' : 'disabled'} data-adult-action="reset-day-switch">${switchResetConfirm ? 'Conferma azzera Switch oggi' : 'Azzera Switch oggi'}</button>
      </div>

      ${warningsHtml}

      <div class="adult-section">
        <h3>Storico e gestione</h3>
        <button type="button" class="go" data-adult-action="open-history">📜 Storico attività</button>
        <button type="button" class="go g" data-adult-action="reset-week">${resetConfirm ? 'Tocca ancora per confermare azzeramento settimana' : 'Azzera la settimana corrente'}</button>
        <button type="button" class="go g" data-adult-action="change-pin">Cambia PIN</button>
      </div>

      <button type="button" class="go" data-adult-action="close">Chiudi</button>
    `);

    const form = modalEl.querySelector('#adult-settings-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const formData = new FormData(form);
      const draft = {};
      for (const key of Object.keys(SETTINGS_LIMITS)) {
        draft[key] = formData.get(key);
      }
      const validated = validateSettings(draft);
      if (!validated.ok) {
        openPanel('', validated.errors, draft);
        return;
      }
      const nextSettings = {
        ...settings,
        ...validated.value,
      };
      callbacks.onSaveSettings(nextSettings);
      resetConfirm = false;
      switchResetConfirm = false;
      openPanel('Impostazioni salvate!');
    });
  }

  function openHistory() {
    const data = callbacks.getHistoryData();
    showBox(renderHistoryViewHtml(data));
  }

  modalEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-adult-action]');
    if (!btn) return;
    const action = btn.dataset.adultAction;
    const { settings } = callbacks.getState();

    if (action === 'close') {
      close();
      callbacks.onClose();
    } else if (action === 'back-panel') {
      openPanel();
    } else if (action === 'open-history') {
      openHistory();
    } else if (action === 'change-pin') {
      openPinSetup(settings, true);
    } else if (action === 'restore-jolly') {
      callbacks.onRestoreJolly();
      openPanel('1 gettone Jolly restituito per il giorno selezionato.');
    } else if (action === 'reset-day-switch') {
      if (switchResetConfirm) {
        switchResetConfirm = false;
        callbacks.onResetDaySwitch();
        openPanel('Minuti Switch del giorno azzerati.');
      } else {
        switchResetConfirm = true;
        openPanel();
      }
    } else if (action === 'reset-week') {
      if (resetConfirm) {
        resetConfirm = false;
        callbacks.onResetWeek();
        close();
        callbacks.onClose();
      } else {
        resetConfirm = true;
        openPanel();
      }
    }
  });

  return {
    open: () => openEntry(callbacks.getState().settings),
    close,
  };
}

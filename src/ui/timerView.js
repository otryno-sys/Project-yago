/**
 * Vista modale del Timer (countdown, barra progresso, pausa/ripresa,
 * finestra di grazia 10s per Jolly con Annulla, Stop con doppia conferma).
 */

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function createTimerView(overlayEl) {
  const titleEl = overlayEl.querySelector('#ot');
  const timeEl = overlayEl.querySelector('#tm');
  const barEl = overlayEl.querySelector('#bi');
  const graceEl = overlayEl.querySelector('#og');
  const msgEl = overlayEl.querySelector('#om');
  const buttonsEl = overlayEl.querySelector('#ob');

  let confirmingStop = false;
  let lastLayoutKey = '';

  function resetStopConfirmation() {
    confirmingStop = false;
    lastLayoutKey = '';
  }

  function render(snapshot) {
    if (!snapshot) {
      overlayEl.hidden = true;
      resetStopConfirmation();
      return;
    }

    overlayEl.hidden = false;
    titleEl.textContent = snapshot.label;
    timeEl.textContent = formatClock(snapshot.remainingSeconds);
    barEl.style.width = `${snapshot.progressPct.toFixed(2)}%`;

    // Banner finestra di grazia Jolly (D3)
    if (snapshot.canCancelGrace) {
      graceEl.hidden = false;
      graceEl.textContent = `Puoi ancora annullare senza usare il Jolly (${snapshot.graceRemainingSeconds} s)`;
    } else {
      graceEl.hidden = true;
      graceEl.textContent = '';
    }

    // Messaggio avviso / pausa / fine
    if (snapshot.status === 'finished') {
      msgEl.textContent = snapshot.endMessage;
    } else if (snapshot.status === 'paused') {
      msgEl.textContent = 'Timer in pausa';
    } else if (snapshot.warned && snapshot.warnMessage) {
      msgEl.textContent = snapshot.warnMessage;
    } else {
      msgEl.textContent = '';
    }

    // Ricostruisce i pulsanti solo quando cambia lo stato logico (evita flicker durante il tick)
    const layoutKey = `${snapshot.status}|${snapshot.canCancelGrace}|${confirmingStop}|${Boolean(snapshot.activityId)}`;
    if (layoutKey === lastLayoutKey) return;
    lastLayoutKey = layoutKey;

    if (snapshot.status === 'finished') {
      buttonsEl.innerHTML =
        (snapshot.activityId
          ? '<button type="button" class="go ok" data-timer-action="complete-done">Fatto ✔</button>'
          : '') +
        '<button type="button" class="go g" data-timer-action="complete-close">Chiudi</button>';
      return;
    }

    const parts = [];
    if (snapshot.canCancelGrace) {
      parts.push('<button type="button" class="go warn" data-timer-action="cancel-jolly">Annulla Jolly</button>');
    }
    if (snapshot.status === 'running') {
      parts.push('<button type="button" class="go" data-timer-action="pause">Pausa</button>');
    } else if (snapshot.status === 'paused') {
      parts.push('<button type="button" class="go ok" data-timer-action="resume">Riprendi</button>');
    }

    if (confirmingStop) {
      parts.push('<button type="button" class="go sw" data-timer-action="confirm-stop">Conferma Stop</button>');
      parts.push('<button type="button" class="go g" data-timer-action="abort-stop">Continua</button>');
    } else {
      parts.push('<button type="button" class="go g" data-timer-action="ask-stop">Stop</button>');
    }

    buttonsEl.innerHTML = parts.join('');
  }

  function setConfirmingStop(val) {
    confirmingStop = Boolean(val);
    lastLayoutKey = '';
  }

  return {
    render,
    setConfirmingStop,
    resetStopConfirmation,
  };
}

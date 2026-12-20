import { formatItalianDate } from '../core/history.js';
import { formatDurationCompact } from '../core/minutes.js';

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Vista Storico (accessibile ESCLUSIVAMENTE dall'Area Adulti protetta da PIN).
 * Presenta riepiloghi settimanali sereni e la cronologia eventi raggruppata per giorno,
 * con gli eventi più recenti in evidenza.
 */
export function renderHistoryViewHtml({ historyState, weeklySummaries = [] }) {
  let alertHtml = '';
  if (historyState.corrupted) {
    alertHtml =
      '<div class="banner" role="alert">Impossibile leggere i dati dello storico (file locale corrotto conservato intatto).</div>';
  } else if (historyState.skippedCount > 0) {
    alertHtml =
      `<div class="banner" role="status">Alcune voci incomplete nello storico (${historyState.skippedCount}) sono state ignorate senza modificare i dati.</div>`;
  }

  // Riepiloghi settimanali (dalle settimane v2 salvate, senza inventare eventi)
  let weeksHtml = '';
  if (weeklySummaries.length > 0) {
    const items = weeklySummaries
      .map((w) => {
        const weekLabel = formatItalianDate(w.weekKey);
        return `
          <div class="hist-week">
            <b>Settimana dal ${escapeHtml(weekLabel)}</b>
            <div class="sm">
              Missioni completate: ${w.completedMissionDays}/6 ·
              Stelle: ${w.stars}/${w.maxStars} (+${w.extraMinutes} min) ·
              Switch usata: ${escapeHtml(formatDurationCompact(w.totalSwitchUsedSeconds))} ·
              Jolly usati: ${w.totalJollyUsed}
            </div>
          </div>
        `;
      })
      .join('');

    weeksHtml = `
      <div class="adult-section">
        <h3>Riepilogo settimane</h3>
        ${items}
      </div>
    `;
  }

  // Cronologia eventi raggruppati per giorno (più recenti prima)
  let eventsHtml = '';
  if (!historyState.groups || historyState.groups.length === 0) {
    eventsHtml = '<p class="sm hist-empty">Nessun evento registrato nello storico.</p>';
  } else {
    eventsHtml = historyState.groups
      .map((group) => {
        const rows = group.events
          .map((ev) => {
            const dayTag = ev.dayLabel ? `<span class="hist-tag">${escapeHtml(ev.dayLabel)}</span>` : '';
            return `
              <li class="hist-item">
                <span class="hist-time">${escapeHtml(ev.timeLabel)}</span>
                <span class="hist-text">${escapeHtml(ev.summary)}</span>
                ${dayTag}
              </li>
            `;
          })
          .join('');

        return `
          <div class="hist-day">
            <h4>${escapeHtml(group.label)}</h4>
            <ul class="hist-list">${rows}</ul>
          </div>
        `;
      })
      .join('');
  }

  return `
    <h2>Storico attività</h2>
    <p class="sm">Consultabile solo dagli adulti. I dati restano sul dispositivo.</p>
    ${alertHtml}
    ${weeksHtml}
    <div class="adult-section">
      <h3>Cronologia eventi</h3>
      ${eventsHtml}
    </div>
    <button type="button" class="go g" data-adult-action="back-panel">← Area adulti</button>
    <button type="button" class="go" data-adult-action="close">Chiudi</button>
  `;
}

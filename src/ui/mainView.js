import {
  COLORS,
  DAY_COLORS,
  DAYS,
  STAR_LABELS,
  STAR_POINTS,
  getDayHeader,
} from '../core/config.js';
import { getDayPlan } from '../core/missions.js';
import { getSwitchCardText, getWeeklyStarsMessage } from '../core/rewards.js';
import { formatDurationCompact, getDailySwitchBalance } from '../core/minutes.js';
import { getJollyStatus } from '../core/jolly.js';

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderTitle(h1El) {
  const palette = ['#FF6B6B', '#FF9F45', '#F5B700', '#4CBB6E', '#4D96FF', '#9B5DE5'];
  h1El.innerHTML = [...'LA MIA MISSIONE']
    .map((ch, i) => `<span style="color:${palette[i % palette.length]}">${ch}</span>`)
    .join('');
}

export function renderTabs(tabsEl, currentDayIndex) {
  tabsEl.innerHTML = DAYS.map((name, i) => {
    const color = i === 1 || i === 2 ? COLORS.DARK : COLORS.WHITE;
    const active = i === currentDayIndex ? ' on' : '';
    return `<button type="button" class="tb${active}" style="background:${DAY_COLORS[i]};color:${color}" data-action="select-day" data-day="${i}" aria-pressed="${i === currentDayIndex}">${name}</button>`;
  }).join('');
}

export function renderMainView(mainEl, {
  weekState,
  currentDayIndex,
  settings,
  storageWarning,
}) {
  const dayState = weekState.days[currentDayIndex];
  const plan = getDayPlan(currentDayIndex);
  const balance = getDailySwitchBalance(currentDayIndex, weekState, settings);
  const jolly = getJollyStatus(dayState, settings);
  const stars = balance.starsSummary;

  let html = '';

  if (storageWarning) {
    html += `<div class="banner" role="alert">${escapeHtml(storageWarning)}</div>`;
  }

  html += `<div class="hd">${escapeHtml(getDayHeader(currentDayIndex, settings))}</div>`;

  for (const act of plan) {
    let actionHtml = '';
    let description = act.x;

    if (act.tm) {
      actionHtml = `<button type="button" class="go" data-action="start-activity-timer" data-id="${act.id}">▶ Timer ${act.tm / 60} min</button>`;
    }

    if (act.sw) {
      description = getSwitchCardText(currentDayIndex, balance, settings);
      const btnLabel = balance.canStart
        ? `▶ Switch (${formatDurationCompact(balance.remainingSeconds)} rimasti)`
        : balance.exhausted
          ? '✔ Tempo Switch terminato oggi'
          : 'Switch 0 min';

      const balanceDetails =
        balance.earnedMinutes > 0
          ? `Guadagnati: ${balance.earnedMinutes} min · Usati: ${formatDurationCompact(balance.usedSeconds)} · Rimasti: ${formatDurationCompact(balance.remainingSeconds)}`
          : 'Nessun minuto disponibile per oggi';

      actionHtml = `
        <button type="button" class="go sw" ${balance.canStart ? '' : 'disabled'} data-action="start-switch">${escapeHtml(btnLabel)}</button>
        <div class="sm">${escapeHtml(balanceDetails)}</div>
      `;
    }

    const checked = Boolean(dayState.dn[act.id]);
    html += `
      <div class="row" style="background:${act.p}">
        <div class="rt">
          <b class="pill" style="background:${act.c};color:${act.tc}">${escapeHtml(act.l)}</b>
          <span class="tx">${escapeHtml(description)}</span>
          ${actionHtml}
        </div>
        <button type="button" class="ck${checked ? ' on' : ''}" style="--c:${act.c}" data-action="toggle-activity" data-id="${act.id}" aria-label="${escapeHtml(act.l)}" aria-pressed="${checked}">✓</button>
      </div>
    `;
  }

  // Card Jolly
  const dots = Array.from({ length: jolly.total }, (_, i) =>
    `<i class="${i < jolly.remaining ? '' : 'u'}"></i>`
  ).join('');

  html += `
    <div class="card" style="border-color:#9B5DE5;background:#F3EBFF">
      <b class="ct" style="color:#7B3FC4">Il gettone Jolly</b>
      Se mi sento stanco o arrabbiato dico "Jolly!"
      <div class="tk" aria-label="Jolly rimasti: ${jolly.remaining} su ${jolly.total}">${dots}</div>
      <button type="button" class="go jl" ${jolly.canUse ? '' : 'disabled'} data-action="start-jolly">Uso un Jolly (${settings.jp} min)</button>
    </div>
  `;

  // Bonus della sera (solo Lun–Ven)
  if (currentDayIndex < 5) {
    const starRows = STAR_LABELS.map((label, j) => {
      const on = Boolean(dayState.s[j]);
      return `
        <div class="sr">
          <button type="button" class="star${on ? ' on' : ''}" data-action="toggle-star" data-star="${j}" aria-label="${escapeHtml(label)}" aria-pressed="${on}">★</button>
          <span>${escapeHtml(label)}</span>
          <b class="pt">+${STAR_POINTS[j]}</b>
        </div>
      `;
    }).join('');

    html += `
      <div class="card" style="border-color:#F5B700;background:#FFF8DC">
        <b class="ct" style="color:#C2410C">Bonus della sera: tocca la stella se hai vinto!</b>
        ${starRows}
      </div>
    `;
  }

  // Riepilogo stelle della settimana
  html += `
    <div class="card" style="border-color:#4CBB6E;background:#E7F8EC">
      <b class="ct" style="color:#1E7B45">Le mie stelle della settimana</b>
      <div class="big">${stars.stars} / ${stars.maxStars} stelle: ${stars.extraMinutes} / ${stars.maxExtraMinutes} minuti extra</div>
      ${escapeHtml(getWeeklyStarsMessage(stars, settings))}
    </div>
  `;

  mainEl.innerHTML = html;
}

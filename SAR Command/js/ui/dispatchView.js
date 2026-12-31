import {
  CONFIG,
  WEATHER_TYPES,
  isSevereWeather,
  getFieldGearStats,
  formatDuration,
  formatReportHours,
  formatMoney
} from '../config.js';
import {
  state,
  getMaxDispatchMissions,
  populateDispatchBoard,
  topUpDispatchBoard,
  ensureDispatchMapPositions,
  saveGame,
  getGearLevel
} from '../state.js';
import {
  renderWorldMapCanvas
} from '../renderers/worldMapCanvas.js';
import {
  showToast
} from './shared.js';
import {
  renderHqHub
} from './hubScreens.js';

/* =======================================================
   DISPATCH REGIONAL WORLD MAP & REPORT INSPECTOR
   ======================================================= */
/**
 * Spends $50 once per dispatch cycle to generate a fresh set of incident reports.
 */
export function refreshDispatchMissions() {
  if (!state.commanderState) return;
  const cost = CONFIG.DISPATCH_REFRESH_COST || 50;

  if (state.commanderState.dispatchRefreshedThisCycle) {
    showToast('Dispatch board already refreshed this cycle.');
    return;
  }
  if (state.commanderState.money < cost) {
    showToast(`Insufficient funds ($${cost} required to refresh missions).`);
    return;
  }

  state.commanderState.money -= cost;
  state.commanderState.dispatchRefreshedThisCycle = true;
  state.selectedReportId = null;
  const overlayEl = document.getElementById('dispatch-report-overlay');
  if (overlayEl) overlayEl.classList.add('hidden');
  populateDispatchBoard();
  saveGame(false);
  renderDispatchBoard();
  renderHqHub();
  showToast(`Dispatch board refreshed (-$${cost}).`);
}

/**
 * Selects an emergency pin on the Regional World Map and opens its Mission Report Overlay.
 */
export function openDispatchReport(reportId) {
  const rep = state.dispatchReports.find((r) => r.id === reportId);
  if (!rep) return;
  state.selectedReportId = reportId;
  renderDispatchBoard();
}

/**
 * Closes the Mission Report Overlay and returns focus to the Regional World Map.
 */
export function closeDispatchReport() {
  state.selectedReportId = null;
  const overlayEl = document.getElementById('dispatch-report-overlay');
  if (overlayEl) overlayEl.classList.add('hidden');
  const pinsEl = document.getElementById('world-map-pins');
  if (pinsEl) {
    pinsEl.querySelectorAll('.world-pin-selected').forEach((el) => el.classList.remove('world-pin-selected'));
  }
  renderWorldMapCanvas();
}

/**
 * Populates and displays the focused Mission Report Overlay for the selected map pin.
 */
export function renderDispatchReportOverlay(rep) {
  const overlayEl = document.getElementById('dispatch-report-overlay');
  const contentEl = document.getElementById('disp-overlay-content');
  if (!overlayEl || !contentEl || !rep) return;

  const urgencyStyles = {
    low: 'bg-emerald-950/80 text-emerald-300 border-emerald-600/70',
    medium: 'bg-amber-950/80 text-amber-300 border-amber-600/70',
    high: 'bg-rose-950/80 text-rose-300 border-rose-600/70'
  };
  const urgencyLabels = { low: 'EASY', medium: 'MEDIUM', high: 'HARD' };
  const intelVal = Math.max(0, Math.min(10, Number(rep.intel) || 0));
  const intelBadgeClass = intelVal >= 6
    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
    : intelVal >= 1
      ? 'bg-amber-950/70 text-amber-300 border-amber-700/60'
      : 'bg-slate-800/80 text-slate-400 border-slate-700';

  const patients = Array.isArray(rep.patients) && rep.patients.length > 0
    ? rep.patients
    : [{ name: rep.victimName, severity: rep.severity, maxMinutes: rep.maxMinutes ?? ((rep.maxHours ?? 12) * 60) }];
  const patCount = patients.length;
  const timeBadgeText = patCount > 1 && rep.longestMinutes && rep.longestMinutes !== rep.maxMinutes
    ? `${formatReportHours(rep.maxMinutes).replace(' HRS', '')}–${formatReportHours(rep.longestMinutes)}`
    : formatReportHours(rep.maxMinutes ?? ((rep.maxHours ?? 12) * 60));

  const curWx = (typeof rep.initialWeather === 'string' && WEATHER_TYPES.find((w) => w.id === rep.initialWeather))
    || rep.currentWeather
    || WEATHER_TYPES[0];
  const fcWx = rep.forecastWeather || WEATHER_TYPES[1];
  const isStormActive = isSevereWeather(rep.initialWeather || curWx);

  const patientsHtml = patCount === 1
    ? `
      <div class="grid grid-cols-2 gap-x-2 gap-y-1">
        <div>
          <span class="text-[9px] font-mono-tac uppercase text-slate-500 block">Patient</span>
          <span class="text-xs font-semibold text-slate-100">${patients[0].name}</span>
        </div>
        <div>
          <span class="text-[9px] font-mono-tac uppercase text-slate-500 block">Condition</span>
          <span class="text-xs font-semibold text-amber-300">${patients[0].severity}</span>
        </div>
      </div>
    `
    : `
      <div class="space-y-1">
        <span class="text-[9px] font-mono-tac uppercase text-purple-300 font-bold block">Patients (${patCount} Casualties)</span>
        ${patients.map((p) => `
          <div class="flex items-center justify-between gap-2 text-[11px] bg-[#0c1116] border border-slate-800/80 rounded-lg px-2 py-1">
            <span class="font-semibold text-slate-100 truncate">${p.name}</span>
            <span class="text-amber-300 font-medium truncate">${p.severity}</span>
            <span class="font-mono-tac text-[10px] text-rose-300 shrink-0">${formatReportHours(p.maxMinutes)}</span>
          </div>
        `).join('')}
      </div>
    `;

  const hlLvl = getGearLevel('headlamps');
  const hlStats = getFieldGearStats('headlamps', hlLvl);
  const hlSearchPct = Math.round(hlStats.nightSearchPenalty * 100);
  const hlRiskPct = Math.round(hlStats.nightRiskPenalty * 100);
  const hlTravelPct = Math.round(hlStats.nightTravelPenalty * 100);
  const nightStakesHtml = rep.isNight
    ? `
      <div class="bg-indigo-950/60 border border-indigo-400/60 rounded-xl p-2.5 space-y-1">
        <div class="flex items-center justify-between gap-2 text-[9px] font-mono-tac uppercase font-extrabold">
          <span class="text-indigo-200">&#127769; Night Ops Stakes</span>
          <span class="${hlLvl >= 1 ? 'text-emerald-300' : 'text-amber-300'}">${hlLvl >= 1 ? `🔦 Headlamps Lv.${hlLvl}` : 'No Headlamps'}</span>
        </div>
        <div class="text-[10px] font-mono-tac text-indigo-100/90 leading-snug">
          ${hlLvl >= 1
            ? `Darkness Mitigated (-${hlStats.mitigationPct}%): -${hlSearchPct}% Search, +${hlRiskPct}% Risk, ${hlTravelPct > 0 ? `+${hlTravelPct}% Travel.` : 'Normal Travel.'}`
            : 'Darkness: -35% Search (+1 Diff), +50% Risk, +15% Travel.'}
        </div>
        <div class="text-[10px] font-mono-tac leading-snug flex flex-wrap gap-x-2 gap-y-0.5">
          <span class="text-emerald-300 font-bold">Win: +40% Pay, +1 Inf, +2 Standing</span>
          <span class="text-rose-300 font-bold">Fail: -50% Pay, -2 Standing, -1 Inf, +50% Fines</span>
        </div>
      </div>
    `
    : '';

  contentEl.innerHTML = `
    <div class="space-y-1.5">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <h3 class="text-base font-extrabold text-white leading-tight">${rep.type}</h3>
            ${isStormActive ? '<span class="text-[9px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded bg-rose-950/90 text-amber-200 border border-amber-400/75">&#9928;&#65039; STORM ACTIVE</span>' : ''}
            ${rep.isNight ? '<span class="text-[9px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded bg-indigo-950/95 text-indigo-200 border border-indigo-400/80">&#127769; NIGHT OPS</span>' : ''}
            ${rep.isRegional ? '<span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-purple-950/90 text-purple-300 border border-purple-500/70">REGIONAL</span>' : ''}
            ${patCount > 1 ? '<span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-rose-950/90 text-rose-300 border border-rose-500/70">MULTI</span>' : ''}
            ${rep.isTutorial ? '<span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950/90 text-emerald-300 border border-emerald-600/70">STARTER CALL</span>' : ''}
          </div>
          <p class="text-xs text-slate-400 mt-0.5">${rep.location}</p>
        </div>
        <span class="text-[9px] font-mono-tac font-bold px-2 py-0.5 rounded-lg border shrink-0 ${urgencyStyles[rep.urgency] || urgencyStyles.medium}">
          ${urgencyLabels[rep.urgency] || 'ACTIVE'}
        </span>
      </div>
    </div>

    ${nightStakesHtml}

    <div class="bg-[#11161c] border border-slate-800 rounded-xl p-2.5 space-y-2 text-xs">
      ${patientsHtml}
      <div class="grid grid-cols-2 gap-x-2 gap-y-1.5 pt-2 border-t border-slate-800/80">
        <div>
          <span class="text-[9px] font-mono-tac uppercase text-slate-500 block">Search Limit</span>
          <span class="font-mono-tac font-bold text-amber-300">${timeBadgeText}</span>
        </div>
        <div>
          <span class="text-[9px] font-mono-tac uppercase text-slate-500 block">HQ &rarr; Trailhead</span>
          <span class="font-mono-tac font-bold text-sky-300">${formatDuration(rep.hqToTrailheadMinutes ?? Math.round((rep.hqToTrailheadHours ?? 1) * 60))}</span>
        </div>
        <div>
          <span class="text-[9px] font-mono-tac uppercase text-slate-500 block">Search Grid</span>
          <span class="font-mono-tac text-slate-200">${rep.gridSize}x${rep.gridSize} (${rep.gridSize * rep.gridSize} Quads)</span>
        </div>
        <div>
          <span class="text-[9px] font-mono-tac uppercase text-slate-500 block">Starting Intel</span>
          <span class="inline-block text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${intelBadgeClass}">${intelVal}/10</span>
        </div>
        <div class="col-span-2 flex items-center justify-between pt-1.5 border-t border-slate-800/80">
          <span class="text-[9px] font-mono-tac uppercase text-slate-500">Terrain Difficulty / Risk</span>
          <span class="font-mono-tac text-slate-200 font-semibold">D:${rep.diffRange[0]}-${rep.diffRange[1]} &bull; R:${rep.riskRange[0]}-${rep.riskRange[1]}</span>
        </div>
      </div>
    </div>

    <div class="bg-[#11161c] border ${isStormActive ? 'border-amber-500/65' : 'border-slate-800'} rounded-xl p-2.5 space-y-1">
      <div class="flex items-center justify-between text-[9px] font-mono-tac uppercase ${isStormActive ? 'text-amber-300' : 'text-sky-400'} font-bold">
        <span>${isStormActive ? 'Weather Forecast — Storm Active' : 'Weather Forecast'}</span>
        <span class="text-slate-500">NOAA Regional</span>
      </div>
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-semibold text-white">${curWx.icon} ${curWx.name}</span>
        <span class="text-slate-500 font-mono-tac">&rarr;</span>
        <span class="font-semibold text-amber-200">${fcWx.icon} ${fcWx.name}</span>
      </div>
      <div class="text-[10px] font-mono-tac text-slate-400">
        Now: ${curWx.effectText} &bull; Shift: ${fcWx.effectText}
      </div>
    </div>

    <div class="flex items-center justify-between text-xs font-mono-tac bg-[#11161c] border border-slate-800 rounded-xl px-3 py-2">
      <span class="text-emerald-400 font-bold">Success: $${rep.successPay} <span class="text-amber-400">(+${rep.influenceReward} Inf)</span></span>
      <span class="text-rose-400 font-bold">Fail: $${rep.failPay}</span>
    </div>
  `;

  overlayEl.classList.remove('hidden');
}

/**
 * Renders the Dispatch Regional World Map, pulsing ! pins, once-per-cycle $50 refresh button,
 * and Mission Report Overlay if a pin is currently selected.
 */
export function renderDispatchBoard() {
  if (!state.commanderState) return;
  topUpDispatchBoard();
  ensureDispatchMapPositions();

  document.getElementById('disp-town-name').textContent = state.commanderState.townName;
  document.getElementById('disp-station-name').textContent = state.commanderState.station.name;
  const dispMoneyEl = document.getElementById('disp-money');
  dispMoneyEl.textContent = formatMoney(state.commanderState.money);
  dispMoneyEl.className = `text-xs font-mono-tac font-bold mt-0.5 ${state.commanderState.money < 0 ? 'text-rose-400' : 'text-emerald-400'}`;
  document.getElementById('disp-influence').textContent = state.commanderState.influence;
  document.getElementById('disp-roster-count').textContent =
    `${state.commanderState.roster.length}/${state.commanderState.station.maxVolunteers} Crew Ready`;

  const hqNameEl = document.getElementById('world-map-hq-name');
  if (hqNameEl) hqNameEl.textContent = state.commanderState.townName;

  const callCount = state.dispatchReports.length;
  const promptEl = document.getElementById('disp-map-prompt');
  if (promptEl) {
    promptEl.textContent = `${callCount} Active Call${callCount === 1 ? '' : 's'} — Tap a ! marker to inspect`;
  }

  // Once-per-cycle $50 Dispatch Refresh button state
  const refreshBtn = document.getElementById('btn-dispatch-refresh');
  if (refreshBtn) {
    const cost = CONFIG.DISPATCH_REFRESH_COST || 50;
    const used = Boolean(state.commanderState.dispatchRefreshedThisCycle);
    const canAfford = state.commanderState.money >= cost;
    refreshBtn.disabled = used || !canAfford;
    if (used) {
      refreshBtn.textContent = 'Refreshed — Select a Mission';
      refreshBtn.className = 'btn-secondary w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider flex items-center justify-center gap-1.5 opacity-60';
    } else if (!canAfford) {
      refreshBtn.textContent = `Refresh Missions ($${cost}) — Need ${formatMoney(cost - state.commanderState.money)} More`;
      refreshBtn.className = 'btn-secondary w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider flex items-center justify-center gap-1.5 opacity-60';
    } else {
      refreshBtn.textContent = `Refresh Missions ($${cost})`;
      refreshBtn.className = 'btn-secondary w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider text-amber-300 border-amber-500/50 hover:bg-slate-800 flex items-center justify-center gap-1.5';
    }
  }

  // Render Pulsing Emergency ! Pins on World Map
  const pinsContainer = document.getElementById('world-map-pins');
  if (pinsContainer) {
    pinsContainer.innerHTML = '';
    state.dispatchReports.forEach((rep) => {
      if (!rep?.mapPos) return;
      const patCount = Array.isArray(rep.patients) ? rep.patients.length : 1;
      const isSelected = state.selectedReportId === rep.id;
      const isHigh = rep.urgency === 'high' || rep.isRegional;
      const isMed = !isHigh && rep.urgency === 'medium';

      const dotCls = isHigh
        ? 'bg-rose-600 border-rose-200 text-white shadow-[0_0_12px_rgba(244,63,94,0.85)]'
        : isMed
          ? 'bg-amber-500 border-amber-100 text-slate-950 shadow-[0_0_12px_rgba(245,158,11,0.8)]'
          : 'bg-emerald-500 border-emerald-100 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.75)]';

      const pillBorder = isSelected
        ? 'border-sky-400 text-sky-200'
        : rep.isNight
          ? 'border-indigo-400/90 text-indigo-100'
          : isHigh
            ? 'border-rose-500/80 text-rose-100'
            : isMed
              ? 'border-amber-500/80 text-amber-100'
              : 'border-emerald-500/80 text-emerald-100';

      const miniTags = [];
      if (rep.isNight) {
        miniTags.push('<span class="px-1 py-0.2 rounded bg-indigo-950/95 border border-indigo-400/90 text-[8px] font-mono-tac font-extrabold text-indigo-200 leading-tight shadow">&#127769; NIGHT</span>');
      }
      if (rep.isRegional) {
        miniTags.push('<span class="px-1 py-0.2 rounded bg-purple-950/95 border border-purple-400/80 text-[8px] font-mono-tac font-extrabold text-purple-200 leading-tight shadow">REGIONAL</span>');
      } else if (patCount > 1) {
        miniTags.push('<span class="px-1 py-0.2 rounded bg-rose-950/95 border border-rose-400/80 text-[8px] font-mono-tac font-extrabold text-rose-200 leading-tight shadow">MULTI</span>');
      }
      const miniTag = miniTags.length > 0
        ? `<span class="flex items-center gap-0.5 mb-0.5">${miniTags.join('')}</span>`
        : '';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.reportId = rep.id;
      btn.setAttribute('aria-label', `Inspect ${rep.isNight ? 'Night Operation ' : ''}${rep.type} at ${rep.location}`);
      btn.className = `world-pin-btn pointer-events-auto ${isSelected ? 'world-pin-selected' : ''}`;
      btn.style.left = `${(rep.mapPos.x * 100).toFixed(1)}%`;
      btn.style.top = `${(rep.mapPos.y * 100).toFixed(1)}%`;
      btn.innerHTML = `
        ${miniTag}
        <span class="world-pin-dot w-7 h-7 rounded-full border-2 flex items-center justify-center font-mono-tac font-black text-sm leading-none ${dotCls} ${rep.isNight ? 'world-pin-night' : ''} ${isSelected ? 'ring-2 ring-sky-300 ring-offset-1 ring-offset-slate-950' : ''}">!</span>
        <span class="mt-0.5 px-1.5 py-0.5 rounded bg-slate-950/90 border ${pillBorder} text-[9px] font-mono-tac font-bold leading-none max-w-[104px] truncate shadow-md">${rep.type}</span>
      `;
      pinsContainer.appendChild(btn);
    });
  }

  renderWorldMapCanvas();

  // Keep Mission Report Overlay synchronized if a pin is selected
  const selectedRep = state.selectedReportId
    ? state.dispatchReports.find((r) => r.id === state.selectedReportId)
    : null;
  const overlayEl = document.getElementById('dispatch-report-overlay');
  if (selectedRep) {
    renderDispatchReportOverlay(selectedRep);
  } else {
    state.selectedReportId = null;
    if (overlayEl) overlayEl.classList.add('hidden');
  }
}

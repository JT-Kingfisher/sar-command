import {
  CONFIG,
  SCREENS,
  HQ_TIERS,
  EQUIPMENT_CATALOG,
  SPECIALIST_TEMPLATES,
  WEATHER_TYPES,
  COUNTY_AGENCIES,
  CARRY_TIERS,
  LITTER_TEAM_BONUSES,
  PATIENT_INTEL_COLORS,
  TERRAIN_META,
  getCommanderRank,
  getStaminaTier,
  getCrewCombinedRating,
  getSectorRatingLabel,
  inferGenderFromName,
  formatClockHHMM,
  formatDuration,
  formatReportHours,
  formatMoney
} from './config.js';
import {
  state,
  createSpecialistCandidate,
  generateHireableCandidates,
  createVolunteerCandidate,
  generateVolunteerCandidates,
  getMaxDispatchMissions,
  populateDispatchBoard,
  topUpDispatchBoard,
  ensureDispatchMapPositions,
  saveGame,
  loadSavedGame,
  hasEquipment,
  createDefaultSettings,
  getMissionPace,
  getWeatherAlertsEnabled,
  getDefaultOperationMode,
  getMatureContentEnabled,
  getUsedVehicleBays
} from './state.js';
import {
  buildAssignmentPreview,
  getMostUrgentMissingPatient,
  getMostUrgentActivePatient,
  hasPendingCrewTasks,
  getEffectiveVolunteerStats,
  getSectorModifiers
} from './mapEngine.js';
import {
  renderSearchMapCanvas,
  renderNightLightingOverlay,
  renderExtractionOverlay,
  renderTrailheadCanvas
} from './renderers/searchMapCanvas.js';
import {
  renderStagingCanvas,
  startHqAnimation,
  stopHqAnimation,
  renderHqCompoundCanvas
} from './renderers/hqCanvas.js';
import {
  renderWorldMapCanvas,
  startWorldMapAnimation,
  stopWorldMapAnimation
} from './renderers/worldMapCanvas.js';
import {
  copyPlaytestReport,
  downloadPlaytestReport
} from './playtestReport.js';

/* =======================================================
   UI RENDERING FUNCTIONS
   ======================================================= */
export function showScreen(screenId) {
  SCREENS.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== screenId);
  });
  if (screenId === 'screen-hq') {
    startHqAnimation();
  } else {
    stopHqAnimation();
  }
  if (screenId === 'screen-dispatch') {
    startWorldMapAnimation();
  } else {
    stopWorldMapAnimation();
  }
}

export function showToast(msg, tone = 'default') {
  const el = document.getElementById('toast');
  const toneClasses = {
    default: 'bg-slate-900/95 border border-amber-500/60 text-amber-300',
    emerald: 'bg-emerald-950/95 border border-emerald-400/75 text-emerald-200',
    slate:   'bg-slate-900/95 border border-slate-500/75 text-slate-200',
    amber:   'bg-amber-950/95 border border-amber-500/75 text-amber-200',
    rose:    'bg-rose-950/95 border border-rose-500/75 text-rose-200'
  };
  el.className = `${toneClasses[tone] || toneClasses.default} text-xs font-mono-tac px-3.5 py-2 rounded-xl shadow-lg`;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 2400);
}

export function refreshStartScreen() {
  const saved = loadSavedGame();
  const btnLoad = document.getElementById('btn-load-game');
  const sub = document.getElementById('load-btn-sub');

  if (saved) {
    btnLoad.disabled = false;
    sub.textContent = `Cmdr. ${saved.commanderName} • ${saved.townName} (${formatMoney(saved.money)})`;
    sub.classList.remove('text-slate-400');
    sub.classList.add('text-emerald-400');
  } else {
    btnLoad.disabled = true;
    sub.textContent = 'No Save Found';
    sub.classList.remove('text-emerald-400');
    sub.classList.add('text-slate-400');
  }
}

export function renderIntroDifficulty() {
  const isHard = state.pendingDifficulty === 'hard';
  const btnEasy = document.getElementById('btn-diff-easy');
  const btnHard = document.getElementById('btn-diff-hard');
  const tagEl = document.getElementById('intro-diff-tag');
  const bulletsEl = document.getElementById('intro-diff-bullets');
  const infStoryEl = document.getElementById('story-starting-influence');

  if (btnEasy && btnHard) {
    btnEasy.className = !isHard
      ? 'py-2.5 px-3 rounded-xl text-xs font-mono-tac font-extrabold uppercase tracking-wider border bg-emerald-950/80 border-emerald-400 text-emerald-200 active:scale-[0.98] transition'
      : 'py-2.5 px-3 rounded-xl text-xs font-mono-tac font-extrabold uppercase tracking-wider border bg-[#0f141a] border-slate-700 text-slate-400 active:scale-[0.98] transition';
    btnHard.className = isHard
      ? 'py-2.5 px-3 rounded-xl text-xs font-mono-tac font-extrabold uppercase tracking-wider border bg-rose-950/85 border-rose-400 text-rose-200 active:scale-[0.98] transition'
      : 'py-2.5 px-3 rounded-xl text-xs font-mono-tac font-extrabold uppercase tracking-wider border bg-[#0f141a] border-slate-700 text-slate-400 active:scale-[0.98] transition';
  }
  if (tagEl) {
    tagEl.textContent = isHard ? 'HARD MODE' : 'EASY MODE';
    tagEl.className = isHard
      ? 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded bg-rose-950/85 text-rose-200 border border-rose-500/60'
      : 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-600/60';
  }
  if (infStoryEl) {
    infStoryEl.textContent = isHard ? '0 Influence' : '2 Influence';
  }
  if (bulletsEl) {
    bulletsEl.innerHTML = isHard
      ? `
        <li>Full county emergencies from Mission 1 (no easy starter calls).</li>
        <li>Start with <strong class="text-rose-300">0 Influence</strong> &amp; <strong class="text-sky-300">3/15</strong> Agency Standing (15 = Victory).</li>
        <li><strong>No Grace Rule:</strong> 1st failure immediately applies Strike 1, Standing -1, and penalties.</li>
      `
      : `
        <li>Starter tutorial calls on Mission 1 for a clean warm-up.</li>
        <li>Start with <strong class="text-amber-300">2 Influence</strong> &amp; <strong class="text-sky-300">3/15</strong> Agency Standing (15 = Victory).</li>
        <li><strong>First-Failure Grace:</strong> 1st failed call costs -1 Standing only (no strike or fine).</li>
      `;
  }
}

export function renderHqHub() {
  if (!state.commanderState) return;
  document.getElementById('hq-town-name').textContent = state.commanderState.townName;
  document.getElementById('hq-station-name').textContent = state.commanderState.station.name;

  const isHard = state.commanderState.difficulty === 'hard';
  const diffBadge = document.getElementById('hq-difficulty-badge');
  if (diffBadge) {
    diffBadge.textContent = isHard ? 'HARD' : 'EASY';
    diffBadge.className = isHard
      ? 'text-[8px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded border bg-rose-950/85 text-rose-300 border-rose-600/70 shrink-0'
      : 'text-[8px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded border bg-emerald-950/80 text-emerald-300 border-emerald-700/60 shrink-0';
  }

  const hqMoneyEl = document.getElementById('hq-money');
  hqMoneyEl.textContent = formatMoney(state.commanderState.money);
  hqMoneyEl.className = `text-xs font-mono-tac font-bold mt-0.5 ${state.commanderState.money < 0 ? 'text-rose-400' : 'text-emerald-400'}`;
  document.getElementById('hq-influence').textContent = state.commanderState.influence;

  const rank = getCommanderRank(state.commanderState.influence);
  state.commanderState.rank = rank.title;
  const rankBadge = document.getElementById('hq-rank-badge');
  if (rankBadge) {
    rankBadge.textContent = rank.title;
    rankBadge.className = `text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${rank.badgeClass}`;
  }

  const radioBadge = document.getElementById('hq-radio-badge');
  if (radioBadge) {
    radioBadge.textContent = `${state.commanderState.roster.length}/${state.commanderState.station.maxVolunteers} Crew`;
  }
  topUpDispatchBoard();
  const compBadge = document.getElementById('hq-computer-badge');
  if (compBadge) {
    const count = state.dispatchReports.length;
    compBadge.textContent = `${count} Report${count === 1 ? '' : 's'}`;
  }

  // SAR Agency Standing (0-15) compact HQ bar + active bonus / victory / critical warning tag
  const maxStand = CONFIG.AGENCY_STANDING_MAX ?? 15;
  const standing = Number.isFinite(Number(state.commanderState.agencyStanding))
    ? Math.max(0, Math.min(maxStand, Math.round(Number(state.commanderState.agencyStanding))))
    : (CONFIG.AGENCY_STANDING_START ?? 3);
  const hqStandVal = document.getElementById('hq-standing-val');
  const hqStandBar = document.getElementById('hq-standing-bar');
  const hqStandBonus = document.getElementById('hq-standing-bonus');
  if (hqStandVal) {
    hqStandVal.textContent = `${standing}/${maxStand}`;
    hqStandVal.className = standing <= 1
      ? 'text-[11px] font-mono-tac font-extrabold text-rose-400 animate-pulse shrink-0'
      : standing >= maxStand
        ? 'text-[11px] font-mono-tac font-extrabold text-yellow-300 shrink-0'
        : standing >= 10
          ? 'text-[11px] font-mono-tac font-extrabold text-amber-300 shrink-0'
          : standing >= 8
            ? 'text-[11px] font-mono-tac font-extrabold text-emerald-300 shrink-0'
            : 'text-[11px] font-mono-tac font-extrabold text-sky-300 shrink-0';
  }
  if (hqStandBar) {
    hqStandBar.style.width = `${Math.min(100, (standing / maxStand) * 100).toFixed(1)}%`;
    hqStandBar.className = standing <= 1
      ? 'h-full rounded-full bg-rose-500 transition-all'
      : standing >= maxStand
        ? 'h-full rounded-full bg-yellow-300 transition-all'
        : standing >= 10
          ? 'h-full rounded-full bg-amber-400 transition-all'
          : standing >= 8
            ? 'h-full rounded-full bg-emerald-400 transition-all'
            : 'h-full rounded-full bg-sky-400/85 transition-all';
  }
  if (hqStandBonus) {
    if (standing >= maxStand) {
      hqStandBonus.textContent = '★ VICTOR • +10% ALL';
      hqStandBonus.className = 'text-[8px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded border bg-yellow-950/90 text-yellow-200 border-yellow-400/80 shrink-0';
    } else if (standing >= 10) {
      hqStandBonus.textContent = '+10% STATS & PAY';
      hqStandBonus.className = 'text-[8px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded border bg-amber-950/90 text-amber-300 border-amber-500/70 shrink-0';
    } else if (standing >= 8) {
      hqStandBonus.textContent = '+10% STATS';
      hqStandBonus.className = 'text-[8px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded border bg-emerald-950/90 text-emerald-300 border-emerald-500/70 shrink-0';
    } else if (standing <= 1) {
      hqStandBonus.textContent = 'AT RISK';
      hqStandBonus.className = 'text-[8px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded border bg-rose-950/90 text-rose-300 border-rose-500/70 animate-pulse shrink-0';
    } else {
      hqStandBonus.className = 'hidden';
    }
  }

  // Agency Oversight Standing / Strike Warning Pill
  const strikes = state.commanderState.consecutiveFailures || 0;
  const maxStrikes = CONFIG.MAX_CONSECUTIVE_FAILURES || 4;
  const strikePill = document.getElementById('hq-strike-pill');
  const strikeDot = document.getElementById('hq-strike-dot');
  const strikeText = document.getElementById('hq-strike-text');
  const inspectHint = document.getElementById('hq-inspect-hint');
  if (strikePill && strikeDot && strikeText) {
    if (strikes > 0) {
      const isCritical = strikes >= 3;
      strikePill.className = isCritical
        ? 'inline-flex items-center gap-1.5 text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-rose-950/85 border-rose-500/70 text-rose-200 shrink-0'
        : 'inline-flex items-center gap-1.5 text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-amber-950/85 border-amber-500/65 text-amber-300 shrink-0';
      strikeDot.className = isCritical
        ? 'w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse'
        : 'w-1.5 h-1.5 rounded-full bg-amber-400';
      strikeText.textContent = isCritical
        ? `FINAL WARNING: ${strikes}/${maxStrikes} STRIKES`
        : `AGENCY WARNING: ${strikes}/${maxStrikes} STRIKES`;
      if (inspectHint) inspectHint.classList.add('hidden');
    } else {
      strikePill.classList.add('hidden');
      if (inspectHint) inspectHint.classList.remove('hidden');
    }
  }

  renderLoadoutStrip('hq-loadout-strip', false);
  renderHqCompoundCanvas();
}

/**
 * Renders a compact owned-equipment & vehicle icon/pill strip into the target container.
 */
export function renderLoadoutStrip(containerId, hideWhenEmpty = false) {
  const el = document.getElementById(containerId);
  if (!el || !state.commanderState) return;

  const badgeMeta = {
    vhf_radios:      { icon: '📻', label: 'VHF Radios' },
    trauma_med_kits: { icon: '🩹', label: 'Med Kits' },
    headlamps:       { icon: '🔦', label: 'Headlamps' },
    climbing_rig:    { icon: '🧗', label: 'Climbing Rig' },
    trail_atv:       { icon: '🛻', label: '4x4 ATV' },
    thermal_drone:   { icon: '🛸', label: 'Thermal Drone' },
    command_truck:   { icon: '🚒', label: '4WD Truck' }
  };

  const ownedItems = EQUIPMENT_CATALOG.filter((item) => hasEquipment(item.id));
  const bays = state.commanderState.station?.vehicleBays || 0;
  const usedBays = getUsedVehicleBays();

  if (ownedItems.length === 0) {
    if (hideWhenEmpty) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    el.classList.remove('hidden');
    el.innerHTML = `
      <span class="text-[9px] font-mono-tac uppercase tracking-wider text-slate-500">Loadout:</span>
      <span class="text-[10px] font-mono-tac text-slate-400">No Gear or Vehicles</span>
      <span class="ml-auto text-[9px] font-mono-tac text-slate-500">Bays ${usedBays}/${bays}</span>
    `;
    return;
  }

  el.classList.remove('hidden');
  const pills = ownedItems.map((item) => {
    const meta = badgeMeta[item.id] || { icon: '⚙️', label: item.name };
    const style = item.usesBay
      ? 'bg-sky-950/80 text-sky-300 border-sky-700/60'
      : 'bg-amber-950/70 text-amber-300 border-amber-700/60';
    return `<span title="${item.name}: ${item.effectTag}" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${style}"><span>${meta.icon}</span><span>${meta.label}</span></span>`;
  }).join('');

  el.innerHTML = `
    <span class="text-[9px] font-mono-tac uppercase tracking-wider text-slate-500 mr-0.5">Active:</span>
    ${pills}
  `;
}

/**
 * Renders the Crew Roster screen with capacity badge, active crew cards (with Dismiss),
 * and tabbed recruitment for Local Volunteers (default) and Paid Employees.
 */
export function renderCrewRoster() {
  if (!state.commanderState) return;
  if (state.volunteerCandidates.length === 0) {
    generateVolunteerCandidates();
  }
  if (state.hireableCandidates.length === 0) {
    generateHireableCandidates();
  }

  const activeTab = state.rosterTab === 'employees' ? 'employees' : 'volunteers';
  state.rosterTab = activeTab;

  const crewCount = state.commanderState.roster.length;
  const maxCrew = state.commanderState.station.maxVolunteers || 2;
  const badgeEl = document.getElementById('roster-capacity-badge');
  if (badgeEl) {
    badgeEl.textContent = `${crewCount}/${maxCrew} Crew`;
  }
  const fundsEl = document.getElementById('roster-funds-badge');
  if (fundsEl) {
    fundsEl.textContent = formatMoney(state.commanderState.money);
    fundsEl.className = `text-[11px] font-mono-tac font-bold px-2 py-1 rounded-lg bg-[#0f141a] border border-slate-700 ${state.commanderState.money < 0 ? 'text-rose-400' : 'text-emerald-400'}`;
  }

  const refreshBtn = document.getElementById('btn-refresh-candidates');
  if (refreshBtn) {
    const refreshCost = CONFIG.ROSTER_REFRESH_COST || 100;
    const canAffordRefresh = state.commanderState.money >= refreshCost;
    refreshBtn.textContent = `Refresh ($${refreshCost})`;
    refreshBtn.disabled = !canAffordRefresh;
    refreshBtn.className = canAffordRefresh
      ? 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/50 active:scale-95 transition'
      : 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-slate-900 text-slate-500 border border-slate-800 opacity-50 cursor-not-allowed';
  }

  const tabVolBtn = document.getElementById('btn-roster-tab-volunteers');
  const tabEmpBtn = document.getElementById('btn-roster-tab-employees');
  if (tabVolBtn && tabEmpBtn) {
    tabVolBtn.className = activeTab === 'volunteers'
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-bold uppercase tracking-wider bg-emerald-500 text-slate-950 shadow transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-bold uppercase tracking-wider text-slate-400 hover:text-slate-200 transition';
    tabEmpBtn.className = activeTab === 'employees'
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-bold uppercase tracking-wider bg-sky-500 text-slate-950 shadow transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-bold uppercase tracking-wider text-slate-400 hover:text-slate-200 transition';
  }

  const recTitle = document.getElementById('roster-recruit-title');
  const recSub = document.getElementById('roster-recruit-sub');
  if (recTitle && recSub) {
    if (activeTab === 'employees') {
      recTitle.textContent = 'Recruit Paid Employees';
      recSub.textContent = 'Trained SAR specialists (3–5 stats)';
    } else {
      recTitle.textContent = 'Recruit Local Volunteers';
      recSub.textContent = 'Community responders (1–3 stats) • Low onboarding fee';
    }
  }

  const buildStatRow = (label, value, fillClass) => {
    const clamped = Math.max(1, Math.min(5, value || 1));
    let segs = '';
    for (let i = 1; i <= 5; i++) {
      segs += `<span class="h-1.5 flex-1 rounded-xs ${i <= clamped ? fillClass : 'bg-slate-800'}"></span>`;
    }
    return `
      <div class="flex items-center gap-2 text-[10px] font-mono-tac">
        <span class="w-8 text-slate-400 font-bold">${label}</span>
        <div class="flex-1 flex items-center gap-1">${segs}</div>
        <span class="w-5 text-right text-slate-200 font-bold">${clamped}/5</span>
      </div>
    `;
  };

  const buildStaminaRow = (maxStamina) => {
    const clamped = Math.max(3, Math.min(8, Math.round(Number(maxStamina) || 4)));
    const tier = getStaminaTier(clamped);
    const shortTier = tier === 'Medium' ? 'Med' : tier;
    const fillClass = tier === 'High' ? 'bg-emerald-400' : tier === 'Medium' ? 'bg-amber-400' : 'bg-orange-400';
    const textClass = tier === 'High' ? 'text-emerald-300' : tier === 'Medium' ? 'text-amber-300' : 'text-orange-300';
    const pct = Math.round((clamped / 8) * 100);
    return `
      <div class="flex items-center gap-2 text-[10px] font-mono-tac">
        <span class="w-8 text-slate-400 font-bold">STM</span>
        <div class="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div class="h-full ${fillClass} rounded-full" style="width:${pct}%"></div>
        </div>
        <span class="text-right font-bold ${textClass} shrink-0">${clamped} (${shortTier})</span>
      </div>
    `;
  };

  const listEl = document.getElementById('roster-personnel-list');
  if (listEl) {
    listEl.innerHTML = '';
    const canDismiss = state.commanderState.roster.length > 1;
    const sortedRoster = [...state.commanderState.roster].sort((a, b) => {
      const diff = getCrewCombinedRating(b) - getCrewCombinedRating(a);
      if (diff !== 0) return diff;
      return (a.name || '').localeCompare(b.name || '');
    });

    sortedRoster.forEach((member) => {
      const isEmp = member.type === 'employee';
      const stats = member.stats || {};
      const roleText = isEmp ? `${member.role || 'SAR Specialist'} • Paid Employee` : 'Local Volunteer';
      const card = document.createElement('article');
      card.className = 'bg-[#19212a] border border-slate-700/80 rounded-2xl p-3.5 space-y-2.5 shadow-md';
      card.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <h3 class="text-sm font-extrabold text-white truncate">${member.name}</h3>
              ${isEmp ? '<span class="text-[8px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-sky-950/90 text-sky-300 border border-sky-700/70 shrink-0">PRO</span>' : ''}
            </div>
            <p class="text-[10px] font-mono-tac ${isEmp ? 'text-sky-400' : 'text-emerald-400'} truncate">
              ${roleText}
            </p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span class="text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-emerald-950/70 text-emerald-300 border border-emerald-700/60">
              Ready
            </span>
            <button type="button" data-dismiss-id="${member.id}" ${canDismiss ? '' : 'disabled'} class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded-md border ${canDismiss ? 'text-rose-300 bg-rose-950/40 border-rose-800/70 active:scale-95' : 'text-slate-500 bg-slate-900 border-slate-800 opacity-50 cursor-not-allowed'}">
              Dismiss
            </button>
          </div>
        </div>
        <div class="bg-[#11161c] border border-slate-800 rounded-xl p-2.5 space-y-1.5">
          ${buildStatRow('TRV', stats.travelSpeed ?? 1, 'bg-sky-400')}
          ${buildStatRow('SRC', stats.searchSpeed ?? 1, 'bg-amber-400')}
          ${buildStatRow('CAP', stats.capability ?? 1, 'bg-emerald-400')}
          ${buildStaminaRow(member.maxStamina ?? (isEmp ? 6 : 4))}
        </div>
      `;
      listEl.appendChild(card);
    });
  }

  const candEl = document.getElementById('roster-candidates-list');
  if (candEl) {
    candEl.innerHTML = '';
    const hasSlot = crewCount < maxCrew;
    const pool = activeTab === 'employees' ? state.hireableCandidates : state.volunteerCandidates;
    const hireType = activeTab === 'employees' ? 'employee' : 'volunteer';

    pool.forEach((cand) => {
      const canAfford = state.commanderState.money >= cand.cost;
      let btnHtml = '';
      if (!hasSlot) {
        btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Roster Full (${crewCount}/${maxCrew}) &mdash; Upgrade HQ or Dismiss</button>`;
      } else if (!canAfford) {
        const needed = cand.cost - state.commanderState.money;
        btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Need $${needed.toLocaleString()} More</button>`;
      } else if (hireType === 'volunteer') {
        btnHtml = `<button type="button" data-hire-id="${cand.id}" data-hire-type="volunteer" class="btn-primary w-full py-2.5 rounded-xl text-xs uppercase tracking-wider">Onboard Volunteer &mdash; $${cand.cost.toLocaleString()}</button>`;
      } else {
        btnHtml = `<button type="button" data-hire-id="${cand.id}" data-hire-type="employee" class="btn-primary w-full py-2.5 rounded-xl text-xs uppercase tracking-wider">Hire ${cand.role} &mdash; $${cand.cost.toLocaleString()}</button>`;
      }

      const subtitle = hireType === 'volunteer'
        ? `Local Volunteer &bull; ${cand.background || 'Community Responder'}`
        : `${cand.role} &bull; ${cand.specialty}`;
      const subColor = hireType === 'volunteer' ? 'text-emerald-400' : 'text-sky-400';

      const card = document.createElement('article');
      card.className = `bg-[#11161c] border ${hasSlot && canAfford ? (hireType === 'volunteer' ? 'border-emerald-500/50' : 'border-amber-500/50') : 'border-slate-800'} rounded-xl p-3 space-y-2`;
      card.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-extrabold text-white truncate">${cand.name}</div>
            <div class="text-[10px] font-mono-tac ${subColor}">${subtitle}</div>
          </div>
          <span class="text-[11px] font-mono-tac font-bold px-2 py-0.5 rounded bg-[#0f141a] text-emerald-400 border border-slate-700 shrink-0">
            $${cand.cost.toLocaleString()}
          </span>
        </div>
        <div class="space-y-1">
          ${buildStatRow('TRV', cand.stats.travelSpeed, 'bg-sky-400')}
          ${buildStatRow('SRC', cand.stats.searchSpeed, 'bg-amber-400')}
          ${buildStatRow('CAP', cand.stats.capability, 'bg-emerald-400')}
          ${buildStaminaRow(cand.maxStamina ?? (hireType === 'employee' ? 6 : 4))}
        </div>
        ${btnHtml}
      `;
      candEl.appendChild(card);
    });
  }
}

/**
 * Onboards a Local Volunteer or hires a Paid SAR Specialist if funds and crew capacity allow.
 */
export function hireCandidate(candId, hireType = 'employee') {
  if (!state.commanderState) return;
  const isVolunteer = hireType === 'volunteer';
  const pool = isVolunteer ? state.volunteerCandidates : state.hireableCandidates;
  const idx = pool.findIndex((c) => c.id === candId);
  if (idx === -1) return;
  const cand = pool[idx];

  const maxCrew = state.commanderState.station.maxVolunteers || 2;
  if (state.commanderState.roster.length >= maxCrew) {
    showToast('Crew roster is full. Upgrade HQ or dismiss a member.');
    return;
  }
  if (state.commanderState.money < cand.cost) {
    showToast(`Insufficient funds ($${cand.cost.toLocaleString()} required).`);
    return;
  }

  state.commanderState.money -= cand.cost;

  const hiredMaxStm = Math.max(3, Math.min(8, Math.round(Number(cand.maxStamina) || (isVolunteer ? 4 : 6))));

  const hiredGender = (cand.gender === 'male' || cand.gender === 'female')
    ? cand.gender
    : inferGenderFromName(cand.name);

  if (isVolunteer) {
    state.commanderState.roster.push({
      id: 'vol-' + Math.random().toString(36).slice(2, 9),
      name: cand.name,
      gender: hiredGender,
      type: 'volunteer',
      status: 'ready',
      rtbReason: null,
      assignedTileId: null,
      location: 'HQ',
      transitRemaining: 0,
      transitTotal: 0,
      transitStaminaCost: 0,
      hqLegHours: 0,
      routeWaypoints: [],
      maxStamina: hiredMaxStm,
      staminaTier: getStaminaTier(hiredMaxStm),
      currentStamina: hiredMaxStm,
      restMinutesRemaining: 0,
      restType: null,
      restResumeTileId: null,
      stats: { ...cand.stats }
    });
    state.volunteerCandidates.splice(idx, 1, createVolunteerCandidate());
  } else {
    state.commanderState.roster.push({
      id: 'emp-' + Math.random().toString(36).slice(2, 9),
      name: cand.name,
      gender: hiredGender,
      type: 'employee',
      role: cand.role,
      specialty: cand.specialty,
      status: 'ready',
      rtbReason: null,
      assignedTileId: null,
      location: 'HQ',
      transitRemaining: 0,
      transitTotal: 0,
      transitStaminaCost: 0,
      hqLegHours: 0,
      routeWaypoints: [],
      maxStamina: hiredMaxStm,
      staminaTier: getStaminaTier(hiredMaxStm),
      currentStamina: hiredMaxStm,
      restMinutesRemaining: 0,
      restType: null,
      restResumeTileId: null,
      stats: { ...cand.stats }
    });
    const tpl = SPECIALIST_TEMPLATES.find((t) => t.role === cand.role) || SPECIALIST_TEMPLATES[0];
    state.hireableCandidates.splice(idx, 1, createSpecialistCandidate(tpl));
  }

  saveGame(false);
  renderCrewRoster();
  renderHqHub();
  showToast(isVolunteer ? `Onboarded ${cand.name} (Local Volunteer)!` : `Hired ${cand.name} (${cand.role})!`);
}

/**
 * Opens the $100 Crew Roster candidate refresh confirmation modal.
 */
export function requestRosterRefresh() {
  if (!state.commanderState) return;
  const cost = CONFIG.ROSTER_REFRESH_COST || 100;
  if (state.commanderState.money < cost) {
    showToast(`Insufficient funds ($${cost} required to refresh candidates).`);
    return;
  }
  const poolLabel = document.getElementById('roster-refresh-pool-label');
  if (poolLabel) {
    poolLabel.textContent = state.rosterTab === 'employees' ? 'Paid Employees' : 'Local Volunteers';
  }
  document.getElementById('modal-roster-refresh').classList.remove('hidden');
}

/**
 * Confirms the $100 candidate refresh, deducts funds, regenerates the active pool, and auto-saves.
 */
export function confirmRosterRefresh() {
  document.getElementById('modal-roster-refresh').classList.add('hidden');
  if (!state.commanderState) return;
  const cost = CONFIG.ROSTER_REFRESH_COST || 100;
  if (state.commanderState.money < cost) {
    showToast(`Insufficient funds ($${cost} required to refresh candidates).`);
    return;
  }

  state.commanderState.money -= cost;
  const isEmployees = state.rosterTab === 'employees';
  if (isEmployees) {
    generateHireableCandidates();
  } else {
    generateVolunteerCandidates();
  }
  saveGame(false);
  renderCrewRoster();
  renderHqHub();
  showToast(isEmployees
    ? `New SAR specialist candidates available (-$${cost}).`
    : `New local volunteer applicants available (-$${cost}).`);
}

/**
 * Opens the custom dismissal confirmation modal (prevents dismissing last crew member).
 */
export function requestDismissCrew(memberId) {
  if (!state.commanderState || state.commanderState.roster.length <= 1) {
    showToast('You cannot dismiss your last remaining crew member.');
    return;
  }
  const member = state.commanderState.roster.find((m) => m.id === memberId);
  if (!member) return;

  state.pendingDismissId = memberId;
  document.getElementById('dismiss-member-name').textContent = member.name;
  document.getElementById('dismiss-member-role').textContent =
    member.type === 'employee' ? (member.role || 'Paid Employee') : 'Local Volunteer';
  document.getElementById('modal-dismiss').classList.remove('hidden');
}

/**
 * Confirms dismissal of the selected crew member and auto-saves.
 */
export function confirmDismissCrew() {
  if (!state.commanderState || !state.pendingDismissId || state.commanderState.roster.length <= 1) {
    state.pendingDismissId = null;
    document.getElementById('modal-dismiss').classList.add('hidden');
    return;
  }
  const idx = state.commanderState.roster.findIndex((m) => m.id === state.pendingDismissId);
  if (idx !== -1) {
    const removed = state.commanderState.roster.splice(idx, 1)[0];
    saveGame(false);
    showToast(`Dismissed ${removed.name} from roster.`);
  }
  state.pendingDismissId = null;
  document.getElementById('modal-dismiss').classList.add('hidden');
  renderCrewRoster();
  renderHqHub();
}

export function renderUpgradesScreen() {
  const station = state.commanderState.station || { name: 'Small Operations Shack', level: 1, maxVolunteers: 2, vehicleBays: 0 };
  const bays = typeof station.vehicleBays === 'number' ? station.vehicleBays : 0;
  const usedBays = getUsedVehicleBays();
  const upgMoneyEl = document.getElementById('upgrades-money');
  upgMoneyEl.textContent = formatMoney(state.commanderState.money);
  upgMoneyEl.className = `text-xs font-mono-tac font-bold mt-0.5 ${state.commanderState.money < 0 ? 'text-rose-400' : 'text-emerald-400'}`;
  document.getElementById('upgrades-station-name').textContent = station.name;
  document.getElementById('upgrades-station-level').textContent = `Level ${station.level}`;
  document.getElementById('upgrades-crew-cap').textContent = `${station.maxVolunteers} Crew • ${getMaxDispatchMissions()} Active Calls`;
  document.getElementById('upgrades-vehicle-bays').textContent = `${usedBays}/${bays} Bay${bays === 1 ? '' : 's'} Used`;

  const baysBadge = document.getElementById('upgrades-bays-badge');
  if (baysBadge) {
    baysBadge.textContent = `${usedBays}/${bays} Bay${bays === 1 ? '' : 's'} Used`;
  }

  const listEl = document.getElementById('upgrades-hq-tiers-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  // Render Levels 2, 3, and 4 sequentially
  HQ_TIERS.filter((t) => t.level > 1).forEach((tier) => {
    const isOwned = station.level >= tier.level;
    const isNext = tier.level === station.level + 1;
    const canAfford = state.commanderState.money >= tier.cost;

    let badgeHtml = '';
    let buttonHtml = '';
    let cardBorder = 'border-slate-800';

    if (isOwned) {
      cardBorder = 'border-emerald-700/60';
      badgeHtml = `<span class="text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-700/60 shrink-0">Owned</span>`;
      buttonHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider text-emerald-400">Upgraded &#10003;</button>`;
    } else if (isNext) {
      cardBorder = canAfford ? 'border-amber-500/60' : 'border-slate-700/80';
      badgeHtml = `<span class="text-[11px] font-mono-tac font-bold px-2 py-0.5 rounded bg-[#0f141a] text-emerald-400 border border-slate-700 shrink-0">$${tier.cost.toLocaleString()}</span>`;
      if (canAfford) {
        buttonHtml = `<button type="button" data-upgrade-level="${tier.level}" class="btn-primary w-full py-2.5 rounded-xl text-xs uppercase tracking-wider">Upgrade to Level ${tier.level} &mdash; $${tier.cost.toLocaleString()}</button>`;
      } else {
        const needed = tier.cost - state.commanderState.money;
        buttonHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Need $${needed.toLocaleString()} More</button>`;
      }
    } else {
      badgeHtml = `<span class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 shrink-0">$${tier.cost.toLocaleString()}</span>`;
      buttonHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Requires Level ${tier.level - 1} HQ</button>`;
    }

    const card = document.createElement('article');
    card.className = `bg-[#141b22] border ${cardBorder} rounded-2xl p-3.5 space-y-2.5 ${!isOwned && !isNext ? 'opacity-70' : ''}`;
    card.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-mono-tac uppercase text-amber-400/90 font-bold">Level ${tier.level} HQ Tier</span>
            <span class="text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded bg-sky-950/80 text-sky-300 border border-sky-700/60">${tier.maxMissions} Active Calls</span>
          </div>
          <h4 class="text-sm font-extrabold text-white leading-tight mt-0.5">${tier.name}</h4>
        </div>
        ${badgeHtml}
      </div>
      <p class="text-xs text-slate-400 leading-relaxed">
        <strong class="text-slate-200">Unlocks:</strong> ${tier.unlocksText}
      </p>
      ${buttonHtml}
    `;
    listEl.appendChild(card);
  });

  // Render Purchasable Field Gear & Vehicles
  const equipEl = document.getElementById('upgrades-equipment-list');
  if (!equipEl) return;
  equipEl.innerHTML = '';

  const freeBays = Math.max(0, bays - usedBays);

  EQUIPMENT_CATALOG.forEach((item) => {
    const owned = hasEquipment(item.id);
    const canAfford = state.commanderState.money >= item.cost;
    const needsBay = item.usesBay && freeBays <= 0;

    let cardBorder = 'border-slate-800';
    let priceBadge = `<span class="text-[11px] font-mono-tac font-bold px-2 py-0.5 rounded bg-[#0f141a] text-emerald-400 border border-slate-700 shrink-0">$${item.cost.toLocaleString()}</span>`;
    let btnHtml = '';

    if (owned) {
      cardBorder = 'border-emerald-700/60';
      priceBadge = `<span class="text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-700/60 shrink-0">Owned</span>`;
      btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider text-emerald-400">Active in Field &#10003;</button>`;
    } else if (needsBay) {
      cardBorder = 'border-slate-800';
      const bayMsg = bays === 0 ? 'Requires HQ Level 2+ (Vehicle Bay)' : `No Free Vehicle Bays (${usedBays}/${bays} Used)`;
      btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">${bayMsg}</button>`;
    } else if (!canAfford) {
      const needed = item.cost - state.commanderState.money;
      btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Need $${needed.toLocaleString()} More</button>`;
    } else {
      cardBorder = 'border-amber-500/60';
      btnHtml = `<button type="button" data-buy-equip="${item.id}" class="btn-primary w-full py-2.5 rounded-xl text-xs uppercase tracking-wider">Buy ${item.name} &mdash; $${item.cost.toLocaleString()}</button>`;
    }

    const typeLabel = item.usesBay ? 'Vehicle • Uses 1 Bay' : 'Field Gear • No Bay';
    const typeColor = item.usesBay ? 'text-sky-400' : 'text-amber-400/90';

    const card = document.createElement('article');
    card.className = `bg-[#141b22] border ${cardBorder} rounded-2xl p-3.5 space-y-2`;
    card.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-[10px] font-mono-tac uppercase ${typeColor} font-bold">${typeLabel}</div>
          <h4 class="text-sm font-extrabold text-white leading-tight">${item.name}</h4>
        </div>
        ${priceBadge}
      </div>
      <div class="text-[11px] font-mono-tac font-bold text-emerald-300">${item.effectTag}</div>
      <p class="text-xs text-slate-400 leading-relaxed">${item.description}</p>
      ${btnHtml}
    `;
    equipEl.appendChild(card);
  });
}

/**
 * Purchases a Field Gear upgrade or Vehicle, enforcing funds and Vehicle Bay capacity.
 */
export function purchaseEquipment(itemId) {
  if (!state.commanderState) return;
  const item = EQUIPMENT_CATALOG.find((e) => e.id === itemId);
  if (!item) return;

  if (hasEquipment(item.id)) {
    showToast(`${item.name} is already owned.`);
    return;
  }

  const bays = state.commanderState.station?.vehicleBays || 0;
  if (item.usesBay && getUsedVehicleBays() >= bays) {
    showToast('Not enough Vehicle Bays. Upgrade your HQ first.');
    return;
  }

  if (state.commanderState.money < item.cost) {
    showToast(`Insufficient funds ($${item.cost.toLocaleString()} required).`);
    return;
  }

  if (!state.commanderState.equipment || typeof state.commanderState.equipment !== 'object') {
    state.commanderState.equipment = { atvs: [], drones: [], trucks: [], gear: [] };
  }
  if (!Array.isArray(state.commanderState.equipment[item.storageKey])) {
    state.commanderState.equipment[item.storageKey] = [];
  }

  state.commanderState.money -= item.cost;
  state.commanderState.equipment[item.storageKey].push(item.id);

  saveGame(false);
  renderUpgradesScreen();
  renderHqHub();
  showToast(`Purchased ${item.name}!`);
}

/**
 * Purchases the next sequential HQ facility tier, deducts funds, updates station stats, and auto-saves.
 */
export function purchaseHqUpgrade(targetLevel) {
  if (!state.commanderState || !state.commanderState.station) return;
  const currentLevel = state.commanderState.station.level || 1;
  if (targetLevel !== currentLevel + 1) return;

  const tier = HQ_TIERS.find((t) => t.level === targetLevel);
  if (!tier) return;

  if (state.commanderState.money < tier.cost) {
    showToast(`Insufficient funds ($${tier.cost.toLocaleString()} required).`);
    return;
  }

  state.commanderState.money -= tier.cost;
  state.commanderState.station.level = tier.level;
  state.commanderState.station.name = tier.name;
  state.commanderState.station.maxVolunteers = tier.maxVolunteers;
  state.commanderState.station.vehicleBays = tier.vehicleBays;
  state.commanderState.station.intelBonus = tier.intelBonus;
  if (!Array.isArray(state.commanderState.station.upgrades)) {
    state.commanderState.station.upgrades = [];
  }
  if (!state.commanderState.station.upgrades.includes(tier.name)) {
    state.commanderState.station.upgrades.push(tier.name);
  }

  // Immediately generate newly unlocked Dispatch call slot(s) without erasing existing calls
  const addedCalls = topUpDispatchBoard();

  saveGame(false);
  renderUpgradesScreen();
  renderHqHub();
  showToast(
    addedCalls > 0
      ? `Upgraded HQ to ${tier.name}! (+${addedCalls} Dispatch slot${addedCalls === 1 ? '' : 's'} unlocked)`
      : `Upgraded HQ to ${tier.name}!`
  );
}

/**
 * Renders the County Services Relations screen with current Influence
 * and standing cards for Police, Fire, EMS, and National Guard.
 */
export function renderAgenciesScreen() {
  if (!state.commanderState.agencies || typeof state.commanderState.agencies !== 'object') {
    state.commanderState.agencies = {};
  }
  const defaultKeys = ['police', 'fire', 'ems', 'nationalGuard'];
  defaultKeys.forEach((key) => {
    if (!state.commanderState.agencies[key] || typeof state.commanderState.agencies[key] !== 'object') {
      state.commanderState.agencies[key] = { influence: 0, priority: false };
    }
  });

  const currentInf = state.commanderState.influence || 0;
  const infEl = document.getElementById('agencies-influence');
  if (infEl) infEl.textContent = currentInf;

  const listEl = document.getElementById('agencies-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  COUNTY_AGENCIES.forEach((def) => {
    const agencyData = state.commanderState.agencies[def.key];
    const effectiveInf = Math.max(currentInf, agencyData.influence || 0);
    const pct = Math.min(100, Math.round((effectiveInf / def.threshold) * 100));
    const isUnlocked = Boolean(agencyData.priority) || effectiveInf >= def.threshold;

    let badgeText = 'No Standing';
    let badgeClass = 'bg-slate-800 text-slate-400 border-slate-700';
    let barClass = 'bg-slate-600';
    if (isUnlocked) {
      badgeText = 'Unlocked — Available in Field';
      badgeClass = 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60';
      barClass = 'bg-emerald-400';
    } else if (effectiveInf > 0) {
      badgeText = 'Building Standing';
      badgeClass = 'bg-amber-950/70 text-amber-300 border-amber-700/60';
      barClass = 'bg-amber-400';
    }

    const card = document.createElement('article');
    card.className = `bg-[#19212a] border ${isUnlocked ? 'border-emerald-700/60' : 'border-slate-700/80'} rounded-2xl p-3.5 space-y-3 shadow-md`;
    card.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <h3 class="text-sm font-extrabold text-white leading-tight">${def.name}</h3>
          <p class="text-[11px] font-mono-tac text-slate-400 mt-0.5">${def.role}</p>
        </div>
        <span class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded-md border shrink-0 ${badgeClass}">
          ${badgeText}
        </span>
      </div>

      <div class="space-y-1.5">
        <div class="flex items-center justify-between text-[11px] font-mono-tac">
          <span class="text-slate-400">Standing Progress</span>
          <span class="text-amber-300 font-bold">${effectiveInf} / ${def.threshold} Influence</span>
        </div>
        <div class="h-2 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
          <div class="h-full ${barClass} rounded-full transition-all" style="width:${pct}%"></div>
        </div>
      </div>

      <div class="bg-[#11161c] border border-slate-800 rounded-xl p-2.5 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10px] font-mono-tac uppercase tracking-wider text-slate-300 font-bold">Active Mission Support</span>
          <span class="text-[9px] font-mono-tac uppercase ${isUnlocked ? 'text-emerald-400 font-bold' : 'text-slate-500'}">${def.cooldownLabel}</span>
        </div>
        <p class="text-xs text-slate-400 leading-relaxed">${def.assistance}</p>
      </div>
    `;
    listEl.appendChild(card);
  });
}

/**
 * Renders the Request Agency Support Modal during an active mission.
 */
export function renderAgencySupportModal() {
  if (!state.missionState || !state.commanderState) return;
  const currentInf = state.commanderState.influence || 0;
  const infEl = document.getElementById('agency-support-inf');
  if (infEl) infEl.textContent = `${currentInf} Inf`;

  const listEl = document.getElementById('agency-support-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  const deployedMap = state.missionState.agencySupport || {};

  COUNTY_AGENCIES.forEach((def) => {
    const agencyData = state.commanderState.agencies?.[def.key];
    const effectiveInf = Math.max(currentInf, agencyData?.influence || 0);
    const isUnlocked = Boolean(agencyData?.priority) || effectiveInf >= def.threshold;
    const isDeployed = Boolean(deployedMap[def.key]);

    let statusBadge = '';
    let btnHtml = '';
    let borderCls = 'border-slate-800';

    if (isDeployed) {
      borderCls = 'border-emerald-700/60';
      statusBadge = `<span class="text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-700/60 shrink-0">Deployed &#10003;</span>`;
      btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider text-emerald-400">Active / Used This Mission</button>`;
    } else if (isUnlocked) {
      borderCls = 'border-amber-500/60';
      statusBadge = `<span class="text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-600/60 shrink-0">Ready</span>`;
      btnHtml = `<button type="button" data-deploy-agency="${def.key}" class="btn-primary w-full py-2 rounded-xl text-xs uppercase tracking-wider">Request ${def.name} Support</button>`;
    } else {
      statusBadge = `<span class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 shrink-0">Locked (${effectiveInf}/${def.threshold} Inf)</span>`;
      btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Requires ${def.threshold} Influence</button>`;
    }

    const card = document.createElement('article');
    card.className = `bg-[#11161c] border ${borderCls} rounded-xl p-3 space-y-2 ${!isUnlocked && !isDeployed ? 'opacity-70' : ''}`;
    card.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <h4 class="text-xs font-extrabold text-white leading-tight">${def.name}</h4>
          <p class="text-[10px] font-mono-tac text-slate-400">${def.role}</p>
        </div>
        ${statusBadge}
      </div>
      <p class="text-[11px] text-slate-300 leading-snug">${def.abilityShort}</p>
      ${btnHtml}
    `;
    listEl.appendChild(card);
  });
}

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
  const urgencyLabels = { low: 'LOW URGENCY', medium: 'MED URGENCY', high: 'HIGH URGENCY' };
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

  const curWx = rep.currentWeather || WEATHER_TYPES[0];
  const fcWx = rep.forecastWeather || WEATHER_TYPES[1];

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

  const hasHeadlamps = hasEquipment('headlamps');
  const nightStakesHtml = rep.isNight
    ? `
      <div class="bg-indigo-950/60 border border-indigo-400/60 rounded-xl p-2.5 space-y-1">
        <div class="flex items-center justify-between gap-2 text-[9px] font-mono-tac uppercase font-extrabold">
          <span class="text-indigo-200">&#127769; Night Ops Stakes</span>
          <span class="${hasHeadlamps ? 'text-emerald-300' : 'text-amber-300'}">${hasHeadlamps ? '🔦 Headlamps Active' : 'No Headlamps'}</span>
        </div>
        <div class="text-[10px] font-mono-tac text-indigo-100/90 leading-snug">
          ${hasHeadlamps
            ? 'Darkness Mitigated: -10% Search, +15% Risk, Normal Travel.'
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

    <div class="bg-[#11161c] border border-slate-800 rounded-xl p-2.5 space-y-1">
      <div class="flex items-center justify-between text-[9px] font-mono-tac uppercase text-sky-400 font-bold">
        <span>Weather Forecast</span>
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
      refreshBtn.textContent = `Refresh Missions ($${cost}) — Need $${(cost - state.commanderState.money).toLocaleString()} More`;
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

/**
 * Renders the Active Search Screen (Top bar, 16-bit Map + Grid, HQ Staging, Radio Log, Volunteer Bar).
 */
export function renderSearchScreen() {
  const rep = state.missionState.report;
  const patients = state.missionState.patients || [];
  const isMulti = patients.length > 1;
  const urgentActive = getMostUrgentActivePatient(patients);
  const urgentPat = urgentActive ? urgentActive.patient : getMostUrgentMissingPatient(patients);
  const timerMode = urgentActive ? urgentActive.mode : (state.missionState.activeTimerMode || 'SEARCH');
  const displayRemaining = urgentActive ? urgentActive.remaining : state.missionState.minutesRemaining;
  const displayTotal = urgentActive ? urgentActive.total : Math.max(1, state.missionState.maxMinutes);

  if (isMulti) {
    const rescuedCnt = patients.filter((p) => p.status === 'rescued').length;
    document.getElementById('search-event-title').textContent = `${rep.type} (${rescuedCnt}/${patients.length} Saved)`;
    document.getElementById('search-patient-status').textContent = urgentPat
      ? `${timerMode === 'EXTRACT' ? 'Extract' : 'Urgent'}: ${urgentPat.name} (${urgentPat.severity})`
      : `All patients accounted for`;
  } else {
    document.getElementById('search-event-title').textContent = `${rep.type} — ${rep.victimName}`;
    const single = patients[0];
    if (single && (single.status === 'located' || single.status === 'extracting')) {
      const tLabel = (CARRY_TIERS[single.carryTier] || CARRY_TIERS.assisted).shortLabel;
      document.getElementById('search-patient-status').textContent =
        `${single.status === 'extracting' ? 'Extracting' : 'Stabilized'} • ${tLabel} (${single.carrierIds?.length || 0}/3 Crew)`;
    } else if (single && single.status === 'rescued') {
      document.getElementById('search-patient-status').textContent = `Rescued — Delivered to Trailhead EMS`;
    } else {
      document.getElementById('search-patient-status').textContent = `Condition: ${rep.severity}`;
    }
  }

  const patStrip = document.getElementById('search-patients-strip');
  if (patStrip) {
    if (isMulti) {
      patStrip.classList.remove('hidden');
      patStrip.innerHTML = patients.map((p, idx) => {
        const firstName = p.name.split(' ')[0];
        const cIdx = Number.isInteger(p.colorIndex) ? p.colorIndex % PATIENT_INTEL_COLORS.length : idx % PATIENT_INTEL_COLORS.length;
        const pCol = PATIENT_INTEL_COLORS[cIdx] || PATIENT_INTEL_COLORS[0];
        const dotHtml = `<span class="inline-block w-2 h-2 rounded-full ${pCol.dotClass} shrink-0"></span>`;
        if (p.status === 'rescued') {
          return `<span title="${p.name}: ${p.severity}" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-emerald-950/80 text-emerald-300 border-emerald-700/60">${dotHtml}<span>${firstName}: RESCUED &#10003;</span></span>`;
        }
        if (p.status === 'lost') {
          return `<span title="${p.name}: ${p.severity}" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-rose-950/70 text-rose-400 border-rose-800/60 line-through">${dotHtml}<span>${firstName}: LOST</span></span>`;
        }
        if (p.status === 'located' || p.status === 'extracting') {
          const rem = Math.max(0, p.extractionMinutesRemaining || 0);
          const tot = Math.max(1, p.extractionMinutesTotal || 1);
          const crit = rem <= 60 || rem / tot <= 0.25;
          const style = crit
            ? 'bg-rose-950/85 text-rose-200 border-rose-500/80 timer-critical'
            : `bg-emerald-950/85 text-cyan-200 ${pCol.stripBorder}`;
          return `<span title="${p.name}: ${p.severity} (${(CARRY_TIERS[p.carryTier] || CARRY_TIERS.assisted).label})" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${style}">${dotHtml}<span>${firstName}: EXTRACT ${formatClockHHMM(rem)}</span></span>`;
        }
        const crit = p.minutesRemaining <= 180 || p.minutesRemaining / Math.max(1, p.maxMinutes) <= 0.25;
        const style = crit
          ? 'bg-rose-950/80 text-rose-300 border-rose-600/70 timer-critical'
          : `bg-[#0f141a] ${pCol.textClass} ${pCol.stripBorder}`;
        return `<span title="${p.name}: ${p.severity}" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${style}">${dotHtml}<span>${firstName}: SEARCH ${formatClockHHMM(p.minutesRemaining)}</span></span>`;
      }).join('');
    } else {
      patStrip.classList.add('hidden');
      patStrip.innerHTML = '';
    }
  }

  const nightBadge = document.getElementById('search-night-badge');
  if (nightBadge) {
    nightBadge.classList.toggle('hidden', !state.missionState.isNight);
  }

  renderLoadoutStrip('search-loadout-strip', true);

  // Render 16-bit map once per mission (deterministic seed)
  if (!state.missionState.mapRendered) {
    renderSearchMapCanvas();
    renderTrailheadCanvas();
  }
  // Update lightweight Night Ops darkness tint & moving searcher light pools
  renderNightLightingOverlay();
  // Update Phase 4.7 Patient Extraction routes & medical cross marker overlay
  renderExtractionOverlay();
  // Size the external centered Trailhead quadrant to match 1 grid tile width
  const thWrap = document.getElementById('trailhead-quad-wrapper');
  if (thWrap) {
    thWrap.style.width = `${100 / state.missionState.gridSize}%`;
  }
  // Show volunteers staged at or en route to the Trailhead (green/sky = at TH, yellow = en route)
  const thBadge = document.getElementById('trailhead-vol-badge');
  if (thBadge) {
    const atThCrew = state.commanderState.roster.filter(
      (v) => (v.status === 'ready' || v.status === 'standby' || v.status === 'th_duty') && v.location === 'TH'
    );
    const goingToTh = state.commanderState.roster.filter(
      (v) => (v.status === 'assigned' && v.assignedTileId === 'TH') || v.status === 'returning_th'
    );
    if (atThCrew.length > 0) {
      thBadge.textContent = atThCrew.map((v) => v.name.split(' ')[0].slice(0, 3)).join(',');
      const anyReadyTh = atThCrew.some((v) => v.status === 'ready');
      const anyDutyTh = atThCrew.some((v) => v.status === 'th_duty');
      thBadge.className = anyReadyTh
        ? 'text-[8px] font-mono-tac font-bold bg-emerald-500 text-slate-950 px-1 rounded leading-tight'
        : anyDutyTh
          ? 'text-[8px] font-mono-tac font-bold bg-amber-400 text-slate-950 px-1 rounded leading-tight'
          : 'text-[8px] font-mono-tac font-bold bg-slate-700 text-sky-200 border border-sky-400/70 px-1 rounded leading-tight';
    } else if (goingToTh.length > 0) {
      thBadge.textContent = goingToTh.map((v) => v.name.split(' ')[0].slice(0, 3)).join(',');
      thBadge.className = 'text-[8px] font-mono-tac font-bold bg-yellow-400 text-slate-950 px-1 rounded leading-tight';
    } else {
      thBadge.className = 'hidden text-[8px] font-mono-tac font-bold bg-emerald-500 text-slate-950 px-1 rounded leading-tight';
    }
  }
  // Update 16-bit HQ Staging Area canvas (reflects volunteers at HQ vs in field)
  renderStagingCanvas();

  // Timer styling (HH:MM countdown — switches cleanly between SEARCH and EXTRACT)
  const hrsEl = document.getElementById('search-hours-left');
  const boxEl = document.getElementById('search-timer-box');
  const lblEl = document.getElementById('search-timer-label');
  hrsEl.textContent = formatClockHHMM(displayRemaining);
  const isExtractMode = timerMode === 'EXTRACT';
  const critFloor = isExtractMode ? 60 : 240;
  const isCritical = displayRemaining <= critFloor || displayRemaining / Math.max(1, displayTotal) <= 0.25;
  hrsEl.className = `text-sm font-mono-tac font-extrabold leading-tight ${
    isCritical ? 'text-rose-400 timer-critical' : isExtractMode ? 'text-cyan-300' : 'text-amber-400'
  }`;
  boxEl.className = `bg-[#0f141a] rounded-lg px-2 py-1 text-center min-w-[74px] border ${
    isCritical ? 'border-rose-500/70' : isExtractMode ? 'extract-timer-box border-cyan-400/80' : 'border-amber-500/50'
  }`;
  if (lblEl) {
    lblEl.textContent = isExtractMode ? 'EXTRACT' : 'SEARCH';
    lblEl.className = `text-[9px] font-mono-tac uppercase font-bold leading-none ${
      isCritical ? 'text-rose-300' : isExtractMode ? 'text-emerald-300' : 'text-slate-400'
    }`;
  }

  // Collect directional 5-"x" trail points per intermediate traversed tile
  // (2 from entry side, 1 dead center, 2 toward exit side — handles straight runs & 90° turns)
  const tileById = new Map(state.missionState.tiles.map((t) => [t.id, t]));
  const ARM_POINTS = {
    n: [[50, 10], [50, 30]],
    s: [[50, 90], [50, 70]],
    w: [[10, 50], [30, 50]],
    e: [[90, 50], [70, 50]]
  };
  const getNeighborDir = (currTile, otherId) => {
    if (!currTile || !otherId) return null;
    if (otherId === 'TH' || otherId === 'HQ') return 's';
    const otherTile = tileById.get(otherId);
    if (!otherTile) return null;
    if (otherTile.row < currTile.row) return 'n';
    if (otherTile.row > currTile.row) return 's';
    if (otherTile.col < currTile.col) return 'w';
    if (otherTile.col > currTile.col) return 'e';
    return null;
  };

  const pathPointsByTile = new Map();
  const recordRouteTrail = (wps, startIdx, excludeId = null) => {
    const minLen = startIdx === 0 ? 2 : 3;
    if (!Array.isArray(wps) || wps.length < minLen) return;
    for (let i = startIdx; i < wps.length - 1; i++) {
      const currId = wps[i];
      if (!currId || currId === 'TH' || currId === 'HQ' || currId === excludeId) continue;
      const currTile = tileById.get(currId);
      if (!currTile) continue;

      const fromDir = i > 0 ? getNeighborDir(currTile, wps[i - 1]) : null;
      const toDir = getNeighborDir(currTile, wps[i + 1]);
      if (!pathPointsByTile.has(currId)) {
        pathPointsByTile.set(currId, new Map());
      }
      const ptMap = pathPointsByTile.get(currId);
      const pts = [
        ...(fromDir ? ARM_POINTS[fromDir] : []),
        [50, 50],
        ...(toDir ? ARM_POINTS[toDir] : [])
      ];
      pts.forEach(([x, y]) => ptMap.set(`${x},${y}`, [x, y]));
    }
  };

  if (state.pendingAssignment && Array.isArray(state.pendingAssignment.waypoints)) {
    const startIdx = state.pendingAssignment.isReturnToTh ? 0 : 1;
    recordRouteTrail(state.pendingAssignment.waypoints, startIdx, state.pendingAssignment.tileId);
  }
  state.commanderState.roster.forEach((v) => {
    if (v.status === 'assigned' && v.transitRemaining > 0 && v.assignedTileId && v.assignedTileId !== 'TH') {
      const wps = Array.isArray(v.routeWaypoints) ? v.routeWaypoints : [];
      if (wps.length > 2) {
        const curIdx = wps.indexOf(v.location);
        const startIdx = curIdx > 0 ? curIdx : 1;
        recordRouteTrail(wps, startIdx, v.assignedTileId);
      }
    } else if (v.status === 'returning_th' && v.transitRemaining > 0) {
      const wps = Array.isArray(v.routeWaypoints) ? v.routeWaypoints : [];
      if (wps.length >= 2) {
        const curIdx = wps.indexOf(v.location);
        const startIdx = curIdx >= 0 ? curIdx : 0;
        recordRouteTrail(wps, startIdx, 'TH');
      }
    } else if (v.status === 'assisting_extract' && v.transitRemaining > 0 && v.assignedTileId) {
      const wps = Array.isArray(v.routeWaypoints) ? v.routeWaypoints : [];
      if (wps.length >= 2) {
        const curIdx = wps.indexOf(v.location);
        const startIdx = curIdx >= 0 ? curIdx : 0;
        recordRouteTrail(wps, startIdx, v.assignedTileId);
      }
    }
  });

  const intelValNow = Number(state.missionState.intel) || 0;
  const assumedPatientsByTile = new Map();
  if (intelValNow > 0) {
    patients.forEach((p, idx) => {
      if (!p || p.status !== 'missing') return;
      const aId = p.assumedTileId || (!isMulti ? state.missionState.assumedTileId : null);
      if (!aId) return;
      if (!assumedPatientsByTile.has(aId)) assumedPatientsByTile.set(aId, []);
      const cIdx = Number.isInteger(p.colorIndex) ? p.colorIndex % PATIENT_INTEL_COLORS.length : idx % PATIENT_INTEL_COLORS.length;
      assumedPatientsByTile.get(aId).push({
        patient: p,
        color: PATIENT_INTEL_COLORS[cIdx] || PATIENT_INTEL_COLORS[0]
      });
    });
  }

  // Grid rendering
  const gridEl = document.getElementById('search-grid');
  gridEl.classList.toggle('grid-night-ops', Boolean(state.missionState.isNight));
  gridEl.style.gridTemplateColumns = `repeat(${state.missionState.gridSize}, minmax(0, 1fr))`;
  gridEl.style.gridTemplateRows = `repeat(${state.missionState.gridSize}, minmax(0, 1fr))`;
  gridEl.innerHTML = '';

  state.missionState.tiles.forEach((tile) => {
    const assignedVol = state.commanderState.roster.find((v) => v.assignedTileId === tile.id);
    const carrierVol = state.commanderState.roster.find((v) => v.status === 'extracting' && v.location === tile.id);
    const readyVol = state.commanderState.roster.find((v) => v.status === 'ready' && v.location === tile.id);
    const standbyVol = state.commanderState.roster.find((v) => v.status === 'standby' && v.location === tile.id);
    const patOnTile = patients.find(
      (p) => (p.status === 'located' || p.status === 'extracting') && (p.currentTileId || p.tileId) === tile.id
    );
    const isPreviewTarget = state.pendingAssignment && state.pendingAssignment.tileId === tile.id;
    const isTravelingDest = Boolean(assignedVol && assignedVol.transitRemaining > 0);
    const isInspectedTile = state.inspectedTileId === tile.id;
    const tilePathPoints = !isPreviewTarget ? pathPointsByTile.get(tile.id) : null;
    const assumedMatches = !tile.cleared && !tile.found ? (assumedPatientsByTile.get(tile.id) || []) : [];
    const isAssumedQuad = assumedMatches.length > 0;

    const div = document.createElement('div');
    let cls = 'quad-tile';
    if (patOnTile) cls += patOnTile.status === 'extracting' ? ' tile-patient-extracting' : ' tile-patient-located';
    else if (tile.found) cls += ' tile-found';
    else if (tile.cleared) cls += ' tile-cleared';
    else if (isPreviewTarget) cls += ' tile-preview-target';
    else if (isTravelingDest) cls += ' tile-assigned tile-travel-dest';
    else if (assignedVol) cls += ' tile-assigned';
    if (isAssumedQuad && !isPreviewTarget && !assignedVol) cls += ' tile-assumed';
    if (isInspectedTile && !isPreviewTarget) cls += ' tile-inspected';
    div.className = cls;

    const riskColor = tile.risk >= 4 ? 'text-rose-400' : tile.risk === 3 ? 'text-amber-300' : 'text-emerald-400';

    // Searcher tag colors: yellow = en route, orange = arrived & searching, green = ready for dispatch
    const assignedTagClass = assignedVol && assignedVol.transitRemaining > 0
      ? 'bg-yellow-400 text-slate-950'
      : 'bg-orange-500 text-white';

    // Compact layout for 4x4 vs 5x5 vs 6x6 with high-contrast pill backdrops over 16-bit map
    const isSix = state.missionState.gridSize >= 6;
    const isFive = state.missionState.gridSize >= 5;
    const labelSize = isSix ? 'text-[7px]' : isFive ? 'text-[8px]' : 'text-[9px]';
    const assumedLabelSize = isSix ? 'text-[10px]' : isFive ? 'text-[11px]' : 'text-xs';
    const tagSlice = isSix ? 3 : 4;
    if (isSix) div.style.padding = '2px';

    let coordBadgeHtml = `<span class="${labelSize} font-mono-tac font-bold text-slate-100 bg-slate-950/75 px-0.5 rounded leading-tight">${tile.id}</span>`;
    if (isAssumedQuad) {
      const leadCol = assumedMatches[0].color;
      const tipNames = assumedMatches.map((m) => m.patient.name).join(', ');
      const overlapDotsHtml = assumedMatches.length > 1
        ? `<span class="inline-flex items-center gap-0.5 ml-0.5">${assumedMatches
            .map((m) => `<span class="w-1.5 h-1.5 rounded-full ${m.color.dotClass} border border-slate-950"></span>`)
            .join('')}</span>`
        : '';
      coordBadgeHtml = `<span title="Assumed Sector: ${tipNames} (Intel ${intelValNow}/10)" class="inline-flex items-center ${assumedLabelSize} font-mono-tac font-extrabold ${leadCol.badgeClass} border px-1 py-0.5 rounded leading-none shadow-[0_0_8px_rgba(2,6,23,0.9)]">${tile.id}${overlapDotsHtml}</span>`;
    }

    let pathXHtml = '';
    if (tilePathPoints && tilePathPoints.size > 0) {
      const r = 4.2;
      const linesSvg = Array.from(tilePathPoints.values())
        .map(([cx, cy]) =>
          `<line x1="${cx - r}" y1="${cy - r}" x2="${cx + r}" y2="${cy + r}"></line>` +
          `<line x1="${cx + r}" y1="${cy - r}" x2="${cx - r}" y2="${cy + r}"></line>`
        )
        .join('');
      pathXHtml = `<span class="tile-path-x" aria-hidden="true">
           <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round">
             ${linesSvg}
           </svg>
         </span>`;
    }

    div.innerHTML = `
      ${pathXHtml}
      <div class="flex items-center justify-between w-full gap-0.5 relative z-10">
        ${coordBadgeHtml}
        ${patOnTile
          ? `<span class="${labelSize} font-mono-tac font-extrabold bg-cyan-400 text-slate-950 px-0.5 rounded leading-tight">${patOnTile.status === 'extracting' ? `EXT ${patOnTile.carrierIds?.length || 1}/3` : 'HOLD'}</span>`
          : carrierVol
            ? `<span class="${labelSize} font-mono-tac font-bold bg-cyan-400 text-slate-950 px-0.5 rounded leading-tight">${carrierVol.name.split(' ')[0].slice(0, tagSlice)}</span>`
            : tile.found
              ? `<span class="${labelSize} font-bold text-emerald-300 bg-slate-950/85 px-0.5 rounded">${isSix ? 'SAVED' : 'FOUND'}</span>`
              : tile.cleared
                ? (readyVol
                    ? `<span class="${labelSize} font-mono-tac font-bold bg-emerald-500 text-slate-950 px-0.5 rounded leading-tight">${readyVol.name.split(' ')[0].slice(0, tagSlice)}</span>`
                    : standbyVol
                      ? `<span title="${standbyVol.name} (Standby)" class="${labelSize} font-mono-tac font-bold bg-slate-700/95 text-sky-200 border border-sky-400/70 px-0.5 rounded leading-tight">${standbyVol.name.split(' ')[0].slice(0, tagSlice)}</span>`
                      : '<span class="text-[9px] text-emerald-400 font-bold bg-slate-950/75 px-0.5 rounded leading-tight">&#10003;</span>')
                : assignedVol
                  ? `<span class="${labelSize} font-mono-tac font-bold ${assignedTagClass} px-0.5 rounded leading-tight">${assignedVol.name.split(' ')[0].slice(0, tagSlice)}</span>`
                  : readyVol
                    ? `<span class="${labelSize} font-mono-tac font-bold bg-emerald-500 text-slate-950 px-0.5 rounded leading-tight">${readyVol.name.split(' ')[0].slice(0, tagSlice)}</span>`
                    : standbyVol
                      ? `<span title="${standbyVol.name} (Standby)" class="${labelSize} font-mono-tac font-bold bg-slate-700/95 text-sky-200 border border-sky-400/70 px-0.5 rounded leading-tight">${standbyVol.name.split(' ')[0].slice(0, tagSlice)}</span>`
                      : ''
        }
      </div>

      ${!tile.cleared
        ? `<div class="flex items-center justify-between w-full ${labelSize} font-mono-tac mt-auto relative z-10">
             <span class="text-slate-100 bg-slate-950/75 px-0.5 rounded leading-tight">D:${tile.difficulty}</span>
             <span class="${riskColor} font-bold bg-slate-950/75 px-0.5 rounded leading-tight">R:${tile.risk}</span>
           </div>`
        : `<div class="${labelSize} font-mono-tac text-slate-300 bg-slate-950/70 px-0.5 rounded text-center mx-auto my-auto relative z-10">${isSix ? 'OK' : 'CLEAR'}</div>`
      }

      ${tile.progress > 0 && !tile.cleared
        ? `<div class="w-full h-1 bg-slate-950/80 rounded-full overflow-hidden mt-0.5 relative z-10">
             <div class="h-full bg-amber-400" style="width:${Math.min(100, Math.round(tile.progress))}%"></div>
           </div>`
        : ''
      }
    `;

    div.dataset.tileId = tile.id;
    gridEl.appendChild(div);
  });

  // Field Radio Log
  document.getElementById('search-turn-counter').textContent = `ELAPSED ${formatDuration(state.missionState.minutesElapsed)}`;
  const logEl = document.getElementById('radio-log-lines');
  logEl.innerHTML = state.missionState.radioLog.map((line) => `<div class="truncate">${line}</div>`).join('');

  // Selectable Quadrant / Sector Info Inspector (UI-Driven & Phase 5 Hex-Ready)
  const sectorCard = document.getElementById('sector-info-card');
  const inspectedTile = state.inspectedTileId
    ? state.missionState.tiles.find((t) => t.id === state.inspectedTileId)
    : null;
  if (sectorCard) {
    if (inspectedTile) {
      const isPairedWithPreview = Boolean(
        state.pendingAssignment && state.pendingAssignment.tileId === inspectedTile.id
      );
      sectorCard.className = isPairedWithPreview
        ? 'bg-[#0f1620] border border-sky-500/45 rounded-xl px-2.5 py-2 space-y-1 shadow-md'
        : 'bg-[#0f1620] border border-amber-500/60 rounded-xl p-2.5 space-y-1.5 shadow-lg';

      const terrainTitle = TERRAIN_META[inspectedTile.terrain]?.title || 'Backcountry Sector';
      document.getElementById('sector-info-title').textContent = `${inspectedTile.id} — ${terrainTitle}`;

      const inspectedAssumed = !inspectedTile.cleared && !inspectedTile.found
        ? (assumedPatientsByTile.get(inspectedTile.id) || [])
        : [];
      const assumedBadge = document.getElementById('sector-info-assumed');
      if (assumedBadge) {
        if (inspectedAssumed.length > 0) {
          assumedBadge.classList.remove('hidden');
          assumedBadge.innerHTML = inspectedAssumed.map((m) => {
            const labelTxt = isMulti ? `ASSUMED — ${m.patient.name.split(' ')[0]}` : 'ASSUMED SECTOR';
            return `<span class="inline-flex items-center gap-1 text-[8px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded border ${m.color.pillClass}"><span class="w-1.5 h-1.5 rounded-full ${m.color.dotClass}"></span>${labelTxt}</span>`;
          }).join('');
        } else {
          assumedBadge.classList.add('hidden');
          assumedBadge.innerHTML = '';
        }
      }

      const statusBadge = document.getElementById('sector-info-status');
      if (statusBadge) {
        if (inspectedTile.found) {
          statusBadge.textContent = 'Patient Found ✓';
          statusBadge.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border bg-emerald-950/90 border-emerald-500/70 text-emerald-300';
        } else if (inspectedTile.cleared) {
          statusBadge.textContent = 'Cleared ✓';
          statusBadge.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border bg-emerald-950/75 border-emerald-700/60 text-emerald-300';
        } else if (inspectedTile.progress > 0) {
          statusBadge.textContent = `Searching ${Math.round(inspectedTile.progress)}%`;
          statusBadge.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border bg-amber-950/80 border-amber-500/70 text-amber-300';
        } else {
          statusBadge.textContent = 'Uncleared';
          statusBadge.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border bg-slate-800 border-slate-700 text-slate-300';
        }
      }

      const diffLabel = getSectorRatingLabel(inspectedTile.difficulty);
      const riskLabel = getSectorRatingLabel(inspectedTile.risk);
      const diffCls = inspectedTile.difficulty >= 4 ? 'text-amber-300' : 'text-slate-100';
      const riskCls = inspectedTile.risk >= 4 ? 'text-rose-400' : inspectedTile.risk === 3 ? 'text-amber-300' : 'text-emerald-400';
      const nightDiffNote = state.missionState.isNight && !hasEquipment('headlamps')
        ? ' <span class="text-indigo-300">(+1 Night)</span>'
        : '';
      document.getElementById('sector-info-metrics').innerHTML = `
        <span>Difficulty: <strong class="${diffCls}">${inspectedTile.difficulty}/5 ${diffLabel}</strong>${nightDiffNote}</span>
        <span class="text-slate-600">&bull;</span>
        <span>Crew Risk: <strong class="${riskCls}">${inspectedTile.risk}/5 ${riskLabel}</strong></span>
      `;

      const modsEl = document.getElementById('sector-info-modifiers');
      if (modsEl) {
        const mods = getSectorModifiers(inspectedTile);
        const toneMap = {
          emerald: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60',
          sky: 'bg-sky-950/80 text-sky-300 border-sky-700/60',
          amber: 'bg-amber-950/80 text-amber-300 border-amber-600/60',
          rose: 'bg-rose-950/80 text-rose-300 border-rose-600/60',
          indigo: 'bg-indigo-950/90 text-indigo-200 border-indigo-400/70'
        };
        if (mods.length > 0) {
          modsEl.innerHTML = mods
            .map((m) => `<span class="text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${toneMap[m.tone] || toneMap.emerald}">${m.label}</span>`)
            .join('');
        } else {
          modsEl.innerHTML = '<span class="text-[9px] font-mono-tac text-slate-500">Modifiers: Standard Conditions</span>';
        }
      }

      const sectorPatEl = document.getElementById('sector-info-patient');
      if (sectorPatEl) {
        const patHere = patients.find(
          (p) => (p.status === 'located' || p.status === 'extracting') && (p.currentTileId || p.tileId) === inspectedTile.id
        );
        if (patHere) {
          const tier = CARRY_TIERS[patHere.carryTier] || CARRY_TIERS.assisted;
          const teamSize = Array.isArray(patHere.carrierIds) ? patHere.carrierIds.length : 0;
          const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
          const inFlight = state.commanderState.roster.filter(
            (v) => v.status === 'assisting_extract' && v.assistingPatientId === patHere.id
          ).length;
          const tb = LITTER_TEAM_BONUSES[Math.max(1, Math.min(3, teamSize || 1))] || LITTER_TEAM_BONUSES[1];
          const selVol = state.commanderState.roster.find(
            (v) => v.id === state.selectedVolunteerId && (v.status === 'ready' || v.status === 'standby')
          );
          const readyOnTile = state.commanderState.roster.find(
            (v) => v.status === 'ready' && v.location === inspectedTile.id
          );
          const canAct = state.executionTimer === null;
          let actionBtnHtml = '';
          if (canAct && patHere.status === 'located' && (selVol || readyOnTile)) {
            const leadVol = selVol && selVol.location === inspectedTile.id ? selVol : readyOnTile || selVol;
            const actionType = leadVol.location === inspectedTile.id ? 'begin' : 'assist';
            actionBtnHtml = `<button type="button" data-extract-action="${actionType}" data-patient-id="${patHere.id}" data-vol-id="${leadVol.id}" class="btn-primary w-full py-1.5 px-2 rounded-lg text-[10px] font-mono-tac uppercase tracking-wide">${actionType === 'begin' ? 'Begin Extraction → TH' : `Send ${leadVol.name.split(' ')[0]} to Extract`}</button>`;
          } else if (canAct && patHere.status === 'extracting') {
            const btns = [];
            if (selVol && !patHere.carrierIds.includes(selVol.id) && teamSize + inFlight < maxTeam) {
              btns.push(`<button type="button" data-extract-action="assist" data-patient-id="${patHere.id}" data-vol-id="${selVol.id}" class="py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase bg-cyan-950/90 border border-cyan-400/70 text-cyan-200 active:scale-95">Assist Extract (${selVol.name.split(' ')[0]})</button>`);
            }
            btns.push(`<button type="button" data-extract-action="hold_team" data-patient-id="${patHere.id}" class="btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac uppercase text-slate-200">Stabilize &amp; Hold</button>`);
            actionBtnHtml = `<div class="grid ${btns.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5">${btns.join('')}</div>`;
          }

          sectorPatEl.classList.remove('hidden');
          sectorPatEl.innerHTML = `
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-[11px] font-extrabold text-white truncate">${patHere.name} <span class="text-[9px] font-mono-tac text-amber-300 font-semibold">(${patHere.severity})</span></div>
                <div class="flex items-center gap-1.5 mt-0.5 flex-wrap">
                  <span class="text-[8px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border ${tier.badgeClass}">${tier.label}</span>
                  <span class="text-[9px] font-mono-tac text-cyan-200 font-bold">Litter Team: ${teamSize}/${maxTeam}${inFlight > 0 ? ` (+${inFlight} en route)` : ''}</span>
                </div>
              </div>
              <div class="text-right shrink-0">
                <div class="text-xs font-mono-tac font-extrabold text-cyan-300">${formatClockHHMM(patHere.extractionMinutesRemaining || 0)}</div>
                <div class="text-[8px] font-mono-tac uppercase text-emerald-300">EXTRACT</div>
              </div>
            </div>
            ${patHere.status === 'extracting' ? `<div class="text-[9px] font-mono-tac text-emerald-200">${tb.label} • ETA TH: ~${formatDuration(patHere.extractionEtaMinutes || 0)}</div>` : '<div class="text-[9px] font-mono-tac text-amber-200">Stabilized on sector — timer ticking</div>'}
            ${actionBtnHtml}
          `;
        } else {
          sectorPatEl.classList.add('hidden');
          sectorPatEl.innerHTML = '';
        }
      }

      const crewEl = document.getElementById('sector-info-crew');
      if (crewEl) {
        const sectorCrew = state.commanderState.roster.filter(
          (v) => v.status !== 'injured' && (v.location === inspectedTile.id || v.assignedTileId === inspectedTile.id)
        );
        if (sectorCrew.length > 0) {
          crewEl.innerHTML = '<span class="text-slate-500 uppercase font-bold text-[9px]">Crew:</span> ' + sectorCrew.map((v) => {
            let roleText = 'Ready';
            let pillCls = 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60';
            let unassignHtml = '';
            if (v.status === 'extracting') {
              roleText = `Carrying → TH (${formatDuration(v.transitRemaining || 0)})`;
              pillCls = 'bg-cyan-950/85 text-cyan-200 border-cyan-400/70';
            } else if (v.status === 'assisting_extract') {
              roleText = `Assisting → ${v.assignedTileId} (${formatDuration(v.transitRemaining || 0)})`;
              pillCls = 'bg-emerald-950/85 text-emerald-200 border-emerald-400/70';
            } else if (v.status === 'standby') {
              roleText = 'Standby';
              pillCls = 'bg-slate-800/90 text-sky-200 border-sky-500/60';
            } else if (v.status === 'resting') {
              roleText = `Resting ${formatDuration(v.restMinutesRemaining || 0)}`;
              pillCls = 'bg-sky-950/80 text-sky-300 border-sky-700/60';
            } else if (v.status === 'assigned' && v.assignedTileId === inspectedTile.id) {
              roleText = v.transitRemaining > 0
                ? `En Route (${formatDuration(v.transitRemaining)})`
                : `Searching ${Math.round(inspectedTile.progress)}%`;
              pillCls = v.transitRemaining > 0
                ? 'bg-amber-950/80 text-amber-300 border-amber-600/60'
                : 'bg-orange-950/80 text-orange-300 border-orange-600/60';
              if (state.executionTimer === null) {
                unassignHtml = ` <button type="button" data-unassign-vol="${v.id}" class="ml-1 px-1 py-0.2 rounded bg-slate-900 border border-slate-600 text-[8px] text-slate-200 hover:text-white active:scale-95">Unassign</button>`;
              }
            }
            return `<span class="inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-mono-tac ${pillCls}">${v.name}: ${roleText}${unassignHtml}</span>`;
          }).join('');
        } else {
          crewEl.innerHTML = '<span class="text-slate-500 text-[9px] font-mono-tac">Crew on Sector: None</span>';
        }
      }
    } else {
      sectorCard.classList.add('hidden');
    }
  }

  // Assignment Preview Panel (supports Sector Dispatch, Return to Trailhead, and Extraction / Litter Assist)
  const previewEl = document.getElementById('assignment-preview');
  if (previewEl) {
    if (state.pendingAssignment) {
      previewEl.classList.remove('hidden');
      const isReturnTh = Boolean(state.pendingAssignment.isReturnToTh);
      const isExtractOrder = Boolean(state.pendingAssignment.isExtractionOrder);
      document.getElementById('preview-title').textContent = isExtractOrder
        ? `${state.pendingAssignment.volunteerName} → ${state.pendingAssignment.patientName} (${state.pendingAssignment.tileId})`
        : `${state.pendingAssignment.volunteerName} → ${state.pendingAssignment.tileId}`;
      document.getElementById('preview-route').textContent = isExtractOrder && state.pendingAssignment.extractRouteWaypoints
        ? state.pendingAssignment.extractRouteWaypoints.join(' → ')
        : state.pendingAssignment.waypoints.join(' → ');
      const tStr = formatDuration(state.pendingAssignment.travelMinutes);
      const sStr = formatDuration(state.pendingAssignment.searchMinutes);
      document.getElementById('preview-metrics').innerHTML = isExtractOrder
        ? `
          ${state.pendingAssignment.travelMinutes > 0 ? `<span>Intercept: <strong class="text-sky-300">${tStr}</strong></span><span class="text-slate-500">&bull;</span>` : ''}
          <span>Carry ETA: <strong class="text-cyan-300">${formatDuration(state.pendingAssignment.carryMinutes || 0)}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Team: <strong class="text-emerald-300">${state.pendingAssignment.projectedTeamSize}/3</strong></span>
        `
        : isReturnTh
        ? `
          <span>Return Travel: <strong class="text-sky-300">${tStr}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>On Arrival: <strong class="text-amber-300">${state.pendingAssignment.intelEligible ? '30m TH Duty' : 'Ready @ TH'}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Risk: <strong class="text-emerald-400">Safe</strong></span>
        `
        : `
          <span>Travel: <strong class="text-sky-300">${tStr}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Search: <strong class="text-amber-300">${sStr}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Risk: <strong class="${state.pendingAssignment.riskColor}">${state.pendingAssignment.riskLabel}</strong></span>
        `;

      const confirmBtn = document.getElementById('btn-preview-confirm');
      if (confirmBtn) {
        confirmBtn.textContent = isExtractOrder
          ? (state.pendingAssignment.extractAction === 'begin' ? 'Begin Extraction → TH' : 'Confirm Assist Extract')
          : isReturnTh ? 'Confirm Return to TH' : 'Confirm Dispatch';
      }

      const bonusEl = document.getElementById('preview-bonuses');
      if (bonusEl) {
        const bonuses = state.pendingAssignment.activeBonuses || [];
        if (bonuses.length > 0) {
          bonusEl.classList.remove('hidden');
          bonusEl.innerHTML = bonuses
            .map((b) => `<span class="text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-700/60">${b}</span>`)
            .join('');
        } else {
          bonusEl.classList.add('hidden');
          bonusEl.innerHTML = '';
        }
      }
    } else {
      previewEl.classList.add('hidden');
    }
  }

  // Ready / Standby Crew 2-Row Tactical Action Bar (Row 1: Recovery | Row 2: Return to TH / TH Duty + Standby)
  const idleRestBar = document.getElementById('idle-rest-bar');
  if (idleRestBar) {
    const selectedVol = state.commanderState.roster.find(
      (v) => v.id === state.selectedVolunteerId && (v.status === 'ready' || v.status === 'standby')
    );
    const selMaxStm = selectedVol ? (selectedVol.maxStamina || 4) : 4;
    const selCurStm = selectedVol && Number.isFinite(Number(selectedVol.currentStamina))
      ? Number(selectedVol.currentStamina)
      : selMaxStm;
    const canShowReadyBar = Boolean(
      selectedVol &&
      !state.pendingAssignment &&
      !state.inspectedTileId &&
      state.executionTimer === null
    );
    if (canShowReadyBar) {
      idleRestBar.classList.remove('hidden');
      const locStr = selectedVol.location || 'TH';
      const isAtTh = locStr === 'TH';
      const isOnStandby = selectedVol.status === 'standby';
      document.getElementById('idle-rest-label').textContent = isOnStandby
        ? `Standby — ${selectedVol.name} (${locStr})`
        : `Orders — ${selectedVol.name} (${locStr})`;
      const stmLabel = document.getElementById('idle-rest-stm');
      stmLabel.textContent = `STM ${selCurStm.toFixed(1)}/${selMaxStm}`;
      stmLabel.className = `text-[10px] font-mono-tac font-bold shrink-0 ${
        selCurStm <= 0 ? 'text-rose-400' : selCurStm <= 1.5 ? 'text-amber-300' : 'text-emerald-300'
      }`;

      const isFullStm = selCurStm >= selMaxStm - 0.01;
      const btnQuick = document.getElementById('btn-idle-rest-quick');
      const btnFull = document.getElementById('btn-idle-rest-full');
      if (btnQuick) {
        btnQuick.disabled = isFullStm;
        btnQuick.textContent = isFullStm ? 'Rest 20m (Full STM)' : 'Rest 20m (+1 STM)';
      }
      if (btnFull) {
        btnFull.disabled = isFullStm;
        btnFull.textContent = isFullStm ? 'Full Rest (Max)' : 'Full Rest 1h 30m';
      }

      const ordersRow = document.getElementById('idle-orders-row');
      const btnReturnTh = document.getElementById('btn-idle-return-th');
      const btnStandby = document.getElementById('btn-idle-standby');

      const maxAttempts = CONFIG.TH_DUTY_MAX_ATTEMPTS ?? 2;
      const rosterAll = state.commanderState.roster || [];
      const inFlightDuty = rosterAll.filter(
        (v) => v.id !== selectedVol.id && (v.status === 'th_duty' || (v.status === 'returning_th' && v.returningForThDuty))
      ).length;
      const canThDuty = Boolean(
        !selectedVol.didThIntelDuty &&
        ((state.missionState.thDutyAttempts || 0) + inFlightDuty) < maxAttempts &&
        (state.missionState.intel || 0) < 10
      );

      // If already at TH and TH Duty is unavailable, hide TH Duty so only Standby / Cancel Standby shows cleanly
      const showReturnOrDutyBtn = !isAtTh || canThDuty;
      if (ordersRow) {
        ordersRow.className = showReturnOrDutyBtn ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-1 gap-1.5';
      }
      if (btnReturnTh) {
        btnReturnTh.classList.toggle('hidden', !showReturnOrDutyBtn);
        if (showReturnOrDutyBtn) {
          btnReturnTh.textContent = isAtTh ? 'TH Duty' : 'Return to TH';
          btnReturnTh.className = (isAtTh || canThDuty)
            ? 'btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide text-amber-200 border-amber-500/60 bg-amber-950/35'
            : 'btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide text-slate-200 border-slate-600/70';
        }
      }
      if (btnStandby) {
        if (isOnStandby) {
          btnStandby.textContent = 'Cancel Standby';
          btnStandby.className = 'btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide text-emerald-200 border-emerald-500/60 bg-emerald-950/35';
        } else {
          btnStandby.textContent = 'Standby';
          btnStandby.className = 'btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide text-sky-200 border-sky-500/55 bg-slate-800/80';
        }
      }

      const assistBtn = document.getElementById('btn-idle-assist-extract');
      if (assistBtn) {
        const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
        const needAssistPat = patients.find((p) => {
          if (p.status !== 'located' && p.status !== 'extracting') return false;
          if ((p.carrierIds || []).includes(selectedVol.id)) return false;
          const activeCnt = (p.carrierIds || []).length;
          const inFlightCnt = rosterAll.filter(
            (v) => v.status === 'assisting_extract' && v.assistingPatientId === p.id
          ).length;
          return p.status === 'located' || (activeCnt + inFlightCnt) < maxTeam;
        });
        if (needAssistPat) {
          const isBegin = needAssistPat.status === 'located' && (selectedVol.location || 'TH') === (needAssistPat.currentTileId || needAssistPat.tileId);
          assistBtn.classList.remove('hidden');
          assistBtn.dataset.patientId = needAssistPat.id;
          assistBtn.dataset.extractAction = isBegin ? 'begin' : 'assist';
          assistBtn.textContent = isBegin
            ? `Begin Extraction (${needAssistPat.name.split(' ')[0]}) → TH`
            : `Assist Extract (${needAssistPat.name.split(' ')[0]} @ ${needAssistPat.currentTileId || needAssistPat.tileId})`;
        } else {
          assistBtn.classList.add('hidden');
          assistBtn.dataset.patientId = '';
        }
      }
    } else {
      idleRestBar.classList.add('hidden');
    }
  }

  // Volunteer Bar (non-destructive display sort: highest combined rating top-left, sidelined RTB at bottom)
  const volBar = document.getElementById('search-volunteer-bar');
  volBar.innerHTML = '';

  const sortedMissionCrew = [...state.commanderState.roster].sort((a, b) => {
    const aRtb = a.status === 'injured' ? 1 : 0;
    const bRtb = b.status === 'injured' ? 1 : 0;
    if (aRtb !== bRtb) return aRtb - bRtb;
    const diff = getCrewCombinedRating(b) - getCrewCombinedRating(a);
    if (diff !== 0) return diff;
    return (a.name || '').localeCompare(b.name || '');
  });

  sortedMissionCrew.forEach((vol) => {
    const isSelected = vol.id === state.selectedVolunteerId && (vol.status === 'ready' || vol.status === 'standby');
    const isPulledOutRtb = vol.status === 'injured' && vol.rtbReason === 'pulled_out';
    const statusStyles = {
      ready: 'text-emerald-400',
      assigned: 'text-amber-400',
      resting: 'text-sky-300',
      returning_th: 'text-amber-300',
      th_duty: 'text-amber-300',
      standby: 'text-sky-300',
      extracting: 'text-cyan-300',
      assisting_extract: 'text-emerald-300',
      injured: isPulledOutRtb ? 'text-amber-400' : 'text-rose-400'
    };
    const locLabel = vol.location || 'HQ';
    const assignedTile = vol.assignedTileId && vol.assignedTileId !== 'TH'
      ? state.missionState.tiles.find((t) => t.id === vol.assignedTileId)
      : null;
    const carryingPat = vol.status === 'extracting' && vol.extractingPatientId
      ? patients.find((p) => p.id === vol.extractingPatientId)
      : null;
    const statusLabel =
      vol.status === 'ready' ? `Ready @ ${locLabel}`
      : vol.status === 'standby' ? `Standby @ ${locLabel}`
      : vol.status === 'extracting' ? `Carrying → TH (${formatDuration(carryingPat?.extractionEtaMinutes || vol.transitRemaining || 0)})`
      : vol.status === 'assisting_extract' ? `Assisting → ${vol.assignedTileId || '?'} (${formatDuration(vol.transitRemaining || 0)})`
      : vol.status === 'th_duty' ? `TH Duty ${formatDuration(vol.thDutyRemaining || 0)}`
      : vol.status === 'returning_th' ? `RTB → TH (${formatDuration(vol.transitRemaining || 0)})`
      : vol.status === 'resting'
        ? `Resting ${formatDuration(vol.restMinutesRemaining || 0)}`
      : vol.status === 'assigned'
        ? (vol.assignedTileId === 'TH'
            ? `HQ → TH (${formatDuration(vol.transitRemaining)})`
            : vol.transitRemaining > 0
              ? `Transit → ${vol.assignedTileId} (${formatDuration(vol.transitRemaining)})`
              : `Searching ${vol.assignedTileId} (${assignedTile ? Math.round(assignedTile.progress) : 0}%)`)
      : isPulledOutRtb ? 'Pulled Out - RTB' : 'Injured - RTB';

    const effStats = getEffectiveVolunteerStats(vol);
    const baseTrv = vol.stats?.travelSpeed ?? 1;
    const baseSrc = vol.stats?.searchSpeed ?? 1;
    const baseCap = vol.stats?.capability ?? 1;
    const trvCls = effStats.travelSpeed < baseTrv ? 'text-rose-400' : 'text-slate-200';
    const srcCls = effStats.searchSpeed < baseSrc ? 'text-rose-400' : 'text-slate-200';
    const capCls = effStats.capability < baseCap ? 'text-rose-400' : 'text-slate-200';

    const maxStm = vol.maxStamina || 4;
    const curStm = Number.isFinite(Number(vol.currentStamina)) ? Number(vol.currentStamina) : maxStm;
    const stmPct = Math.max(0, Math.min(100, Math.round((curStm / Math.max(1, maxStm)) * 100)));
    const isExhausted = curStm <= 0 && vol.status !== 'injured';
    const isLowStm = curStm > 0 && curStm <= (CONFIG.STAMINA_LOW_THRESHOLD ?? 1.5);
    const stmBarClass = curStm <= 0 ? 'bg-rose-500' : isLowStm ? 'bg-amber-400' : 'bg-emerald-400';
    const stmTextClass = curStm <= 0 ? 'text-rose-400' : isLowStm ? 'text-amber-300' : 'text-emerald-300';

    const card = document.createElement('button');
    card.type = 'button';
    card.dataset.volId = vol.id;
    card.className = `text-left p-2.5 rounded-xl border transition active:scale-[0.98] ${
      isSelected
        ? 'bg-emerald-950/50 border-emerald-500/80'
        : isPulledOutRtb
          ? 'bg-amber-950/20 border-amber-700/55 opacity-75'
          : vol.status === 'injured'
            ? 'bg-rose-950/20 border-rose-900/50 opacity-70'
            : vol.status === 'extracting'
              ? 'bg-cyan-950/35 border-cyan-400/75'
              : vol.status === 'assisting_extract'
                ? 'bg-emerald-950/35 border-emerald-400/65'
                : vol.status === 'standby'
                  ? 'bg-sky-950/25 border-sky-600/55'
              : vol.status === 'th_duty' || vol.status === 'returning_th'
                ? 'bg-amber-950/30 border-amber-500/60'
                : vol.status === 'resting'
                  ? 'bg-sky-950/35 border-sky-500/60'
                  : isExhausted || vol.injuredInField
                    ? 'bg-amber-950/25 border-rose-600/65'
                    : 'bg-[#11161c] border-slate-700/80'
    }`;
    card.innerHTML = `
      <div class="flex items-center justify-between gap-1">
        <span class="text-xs font-bold text-white truncate">${vol.name}</span>
        <div class="flex items-center gap-1 shrink-0">
          ${carryingPat ? `<span class="text-[8px] font-mono-tac font-bold uppercase px-1 rounded bg-cyan-950/90 text-cyan-200 border border-cyan-400/70">TEAM ${carryingPat.carrierIds?.length || 1}/3</span>` : ''}
          ${vol.type === 'employee' ? '<span class="text-[8px] font-mono-tac font-bold uppercase px-1 rounded bg-sky-950/90 text-sky-300 border border-sky-700/70">PRO</span>' : ''}
          ${isSelected ? '<span class="w-2 h-2 rounded-full bg-emerald-400"></span>' : ''}
        </div>
      </div>
      <div class="flex items-center justify-between gap-1 mt-0.5">
        <span class="text-[10px] font-mono-tac ${statusStyles[vol.status] || 'text-slate-300'} font-semibold truncate">
          ${statusLabel}
        </span>
        <div class="flex items-center gap-1 shrink-0">
          ${isExhausted
            ? '<span class="text-[7px] font-mono-tac font-bold uppercase px-1 py-0.5 rounded bg-rose-600 text-white shrink-0">EXHAUSTED</span>'
            : ''
          }
          ${vol.injuredInField && vol.status !== 'injured'
            ? '<span class="text-[7px] font-mono-tac font-bold uppercase px-1 py-0.5 rounded bg-rose-950/90 text-rose-300 border border-rose-600/60 shrink-0 whitespace-nowrap">Injured (In Field)</span>'
            : ''
          }
        </div>
      </div>
      <div class="mt-1 space-y-0.5">
        <div class="flex items-center justify-between text-[8px] font-mono-tac">
          <span class="text-slate-500 font-bold">STM</span>
          <span class="${stmTextClass} font-bold">${curStm.toFixed(1)}/${maxStm}</span>
        </div>
        <div class="w-full h-1 bg-slate-900 rounded-full overflow-hidden">
          <div class="h-full ${stmBarClass} rounded-full transition-all" style="width:${stmPct}%"></div>
        </div>
      </div>
      <div class="flex items-center gap-1.5 mt-1 pt-1 border-t border-slate-800/80 text-[9px] font-mono-tac text-slate-400">
        <span title="Travel Speed (1-5): Reduces transit time">TRV:<strong class="${trvCls}">${effStats.travelSpeed}</strong></span>
        <span title="Search Speed (1-5): Reduces time to clear a quadrant">SRC:<strong class="${srcCls}">${effStats.searchSpeed}</strong></span>
        <span title="Capability (1-5): Reduces injury chance in high-risk terrain">CAP:<strong class="${capCls}">${effStats.capability}</strong></span>
      </div>
    `;
    volBar.appendChild(card);
  });

  // Standing Orders toggle state
  const standingMode = state.commanderState.standingOrders === 'autosearch' ? 'autosearch' : 'checkin';
  const btnCheckIn = document.getElementById('btn-standing-checkin');
  const btnAutoSearch = document.getElementById('btn-standing-autosearch');
  if (btnCheckIn && btnAutoSearch) {
    btnCheckIn.className = standingMode === 'checkin'
      ? 'px-2 py-1 rounded-md text-[9px] font-mono-tac font-bold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'px-2 py-1 rounded-md text-[9px] font-mono-tac font-bold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnAutoSearch.className = standingMode === 'autosearch'
      ? 'px-2 py-1 rounded-md text-[9px] font-mono-tac font-bold uppercase tracking-wide bg-emerald-400 text-slate-950 transition'
      : 'px-2 py-1 rounded-md text-[9px] font-mono-tac font-bold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }

  // Execute / Split (Assign Idle Crew + Run Anyway) Button State
  const btnExec = document.getElementById('btn-execute-turn');
  const btnRunAnyway = document.getElementById('btn-execute-run-anyway');
  if (btnExec) {
    const isRunning = state.executionTimer !== null;
    const roster = state.commanderState.roster || [];
    const anyActive = roster.some(
      (v) =>
        (v.status === 'assigned' && v.assignedTileId) ||
        v.status === 'resting' ||
        v.status === 'returning_th' ||
        v.status === 'th_duty' ||
        v.status === 'extracting' ||
        v.status === 'assisting_extract'
    );
    const healthyCrew = roster.filter((v) => v.status !== 'injured');
    const allOnStandby = !isRunning && !anyActive && healthyCrew.length > 0 && healthyCrew.every((v) => v.status === 'standby');
    const idleCount = roster.filter((v) => v.status === 'ready').length;
    const blockingIdleCount = !isRunning && hasPendingCrewTasks() ? idleCount : 0;
    const idleLabel = state.missionState.hasTrailheadArrival ? 'Execute' : 'To Trailhead';

    // Keep clickable when blocking idle crew exist OR all active crew are on Standby (so toast explains)
    const nextDisabled = !isRunning && blockingIdleCount === 0 && !anyActive && !allOnStandby;
    const nextStateKey = isRunning
      ? 'running'
      : blockingIdleCount > 0
        ? `idle-split:${blockingIdleCount}:${anyActive ? 1 : 0}`
        : allOnStandby
          ? 'all-standby'
          : `idle:${idleLabel}`;

    if (btnExec.disabled !== nextDisabled) {
      btnExec.disabled = nextDisabled;
    }
    if (btnRunAnyway) {
      btnRunAnyway.disabled = !anyActive;
    }
    if (btnExec.dataset.execState !== nextStateKey) {
      btnExec.dataset.execState = nextStateKey;
      if (isRunning) {
        btnExec.className = 'btn-secondary w-full py-3 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5';
        if (btnRunAnyway) btnRunAnyway.className = 'hidden';
      } else if (blockingIdleCount > 0) {
        btnExec.className = 'flex-[68] min-w-0 py-3 px-2 rounded-xl text-xs font-mono-tac font-extrabold uppercase tracking-wide flex items-center justify-center gap-1.5 bg-amber-950/60 border border-amber-500/65 text-amber-200 active:scale-[0.98] transition truncate';
        if (btnRunAnyway) {
          btnRunAnyway.className = 'flex-[32] min-w-0 py-3 px-2 rounded-xl text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-slate-800/95 hover:bg-slate-700 border border-amber-500/55 text-amber-300 active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap text-center';
        }
      } else if (allOnStandby) {
        btnExec.className = 'w-full py-3 rounded-xl text-xs font-mono-tac font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 bg-slate-800/90 border border-sky-500/50 text-sky-200 active:scale-[0.98] transition';
        if (btnRunAnyway) btnRunAnyway.className = 'hidden';
      } else {
        btnExec.className = 'btn-primary w-full py-3 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5';
        if (btnRunAnyway) btnRunAnyway.className = 'hidden';
      }
      const dotEl = document.getElementById('exec-btn-dot');
      const lblEl = document.getElementById('exec-btn-label');
      if (dotEl) dotEl.classList.toggle('hidden', !isRunning);
      if (lblEl) {
        lblEl.textContent = isRunning
          ? 'Running... (Tap to Pause)'
          : blockingIdleCount > 0
            ? `Assign Idle Crew (${blockingIdleCount})`
            : allOnStandby
              ? 'All Crew on Standby'
              : idleLabel;
      }
    }
  }
}

/**
 * Briefly scrolls to and pulses an idle searcher's crew card in #search-volunteer-bar
 * so the player immediately sees who needs orders before starting mission time.
 */
export function pulseIdleCrewCard(volId) {
  if (!volId) return;
  const volBar = document.getElementById('search-volunteer-bar');
  if (!volBar) return;
  const card = volBar.querySelector(`button[data-vol-id="${volId}"]`);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  card.classList.add('ring-2', 'ring-amber-400', 'animate-pulse');
  clearTimeout(card._pulseTimer);
  card._pulseTimer = setTimeout(() => {
    card.classList.remove('ring-2', 'ring-amber-400', 'animate-pulse');
  }, 1400);
}

/**
 * Populates the Field Radio & Intel Modal with current Intel, Assumed Quadrant,
 * Current/Forecasted Weather, and the full mission Radio Transcript.
 */
export function renderRadioModal() {
  if (!state.missionState) return;

  const intel = Math.max(0, Math.min(10, Number(state.missionState.intel) || 0));
  document.getElementById('radio-modal-intel-val').textContent = `${intel} / 10`;
  const barEl = document.getElementById('radio-modal-intel-bar');
  barEl.style.width = `${intel * 10}%`;
  barEl.className = `h-full rounded-full transition-all ${
    intel >= 8 ? 'bg-emerald-400' : intel >= 4 ? 'bg-amber-400' : 'bg-slate-500'
  }`;

  let intelDesc = 'No confirmed location leads yet.';
  if (intel >= 10) intelDesc = 'Exact patient quadrant confirmed.';
  else if (intel >= 8) intelDesc = 'High accuracy: within 1 quadrant of subject.';
  else if (intel >= 6) intelDesc = 'Good lead: within 2 quadrants of subject.';
  else if (intel >= 4) intelDesc = 'Moderate lead: within 3 quadrants of subject.';
  else if (intel >= 1) intelDesc = 'Rough lead: general search area only.';
  document.getElementById('radio-modal-intel-desc').textContent = intelDesc;

  const patients = state.missionState.patients || [];
  const isMulti = patients.length > 1;
  const assumedEl = document.getElementById('radio-modal-assumed-quad');
  assumedEl.textContent = intel > 0 && state.missionState.assumedTileId ? state.missionState.assumedTileId : '?';

  const assumedListEl = document.getElementById('radio-modal-assumed-list');
  if (assumedListEl) {
    if (isMulti) {
      assumedListEl.classList.remove('hidden');
      assumedListEl.innerHTML = `
        <div class="text-[9px] font-mono-tac uppercase tracking-wider text-slate-400 font-bold">Per-Patient Sector Leads</div>
        <div class="space-y-1">
          ${patients.map((p, idx) => {
            const cIdx = Number.isInteger(p.colorIndex) ? p.colorIndex % PATIENT_INTEL_COLORS.length : idx % PATIENT_INTEL_COLORS.length;
            const col = PATIENT_INTEL_COLORS[cIdx] || PATIENT_INTEL_COLORS[0];
            let rightTxt = '?';
            let rightCls = 'text-slate-400';
            if (p.status === 'rescued') {
              rightTxt = 'RESCUED ✓';
              rightCls = 'text-emerald-400';
            } else if (p.status === 'lost') {
              rightTxt = 'LOST';
              rightCls = 'text-rose-400';
            } else if (p.status === 'located' || p.status === 'extracting') {
              rightTxt = `LOCATED @ ${p.currentTileId || p.tileId}`;
              rightCls = 'text-cyan-300';
            } else if (intel > 0 && p.assumedTileId) {
              rightTxt = p.assumedTileId;
              rightCls = col.textClass;
            }
            return `
              <div class="flex items-center justify-between gap-2 text-[11px] font-mono-tac bg-[#0d1217] border border-slate-800/80 rounded-lg px-2 py-1">
                <span class="inline-flex items-center gap-1.5 min-w-0">
                  <span class="w-2 h-2 rounded-full ${col.dotClass} shrink-0"></span>
                  <span class="text-slate-200 font-semibold truncate">${p.name}</span>
                </span>
                <span class="font-extrabold shrink-0 ${rightCls}">${rightTxt}</span>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else {
      assumedListEl.classList.add('hidden');
      assumedListEl.innerHTML = '';
    }
  }

  const curWx = state.missionState.currentWeather || WEATHER_TYPES[0];
  const fcWx = state.missionState.forecastWeather || WEATHER_TYPES[0];
  document.getElementById('radio-modal-wx-current-name').textContent = `${curWx.icon} ${curWx.name}`;
  document.getElementById('radio-modal-wx-current-fx').textContent = curWx.effectText;
  document.getElementById('radio-modal-wx-forecast-name').textContent = `${fcWx.icon} ${fcWx.name}`;
  document.getElementById('radio-modal-wx-forecast-fx').textContent = fcWx.effectText;

  const etaEl = document.getElementById('radio-modal-wx-eta');
  if (state.missionState.weatherShifted) {
    etaEl.textContent = 'Active Now';
    etaEl.className = 'text-[9px] font-mono-tac text-emerald-400 font-bold';
  } else {
    const minsUntil = Math.max(1, (state.missionState.weatherShiftMinute || 180) - (state.missionState.minutesElapsed || 0));
    etaEl.textContent = `In ${formatDuration(minsUntil)}`;
    etaEl.className = 'text-[9px] font-mono-tac text-slate-400';
  }

  const logs = Array.isArray(state.missionState.fullRadioLog) && state.missionState.fullRadioLog.length > 0
    ? state.missionState.fullRadioLog
    : (state.missionState.radioLog || []);
  document.getElementById('radio-modal-log-count').textContent = `${logs.length} ${logs.length === 1 ? 'entry' : 'entries'}`;

  const transcriptEl = document.getElementById('radio-modal-transcript');
  transcriptEl.innerHTML = logs
    .map((line, i) => {
      const raw = String(line ?? '');
      const m = raw.match(/^(\[\d{2,}:\d{2}\])\s+(.*)$/);
      const formatted = m
        ? `<span class="text-emerald-400/90 font-bold mr-1">${m[1]}</span><span>${m[2]}</span>`
        : raw;
      return `<div class="pb-1.5 ${i < logs.length - 1 ? 'border-b border-slate-800/70' : ''}">${formatted}</div>`;
    })
    .join('');
  transcriptEl.scrollTop = transcriptEl.scrollHeight;

  const radioCopyBtn = document.getElementById('btn-radio-copy-report');
  if (radioCopyBtn) {
    clearTimeout(radioCopyBtn._copyTimer);
    radioCopyBtn.textContent = 'Copy Playtest Log';
    radioCopyBtn.className = 'btn-secondary w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wider text-sky-200 border-sky-500/50 hover:bg-slate-800';
  }
}

/**
 * Copies the formatted Playtest Report (Debrief or Mid-Mission Live Snapshot),
 * briefly flips the tapped button to "Copied ✓" for 2s, and shows an emerald toast.
 */
export async function handleCopyPlaytestReport(btnEl, mode = 'auto') {
  const defaultLabel = mode === 'live' ? 'Copy Playtest Log' : 'Copy Playtest Report';
  const defaultCls = mode === 'live'
    ? 'btn-secondary w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wider text-sky-200 border-sky-500/50 hover:bg-slate-800'
    : 'btn-secondary col-span-3 py-2 px-2.5 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wide text-sky-200 border-sky-500/50 hover:bg-slate-800';

  const res = await copyPlaytestReport(mode);
  if (res.ok) {
    if (btnEl) {
      clearTimeout(btnEl._copyTimer);
      btnEl.textContent = 'Copied ✓';
      btnEl.className = mode === 'live'
        ? 'w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac font-extrabold uppercase tracking-wider bg-emerald-950/90 border border-emerald-400/80 text-emerald-200 transition'
        : 'col-span-3 py-2 px-2.5 rounded-xl text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-emerald-950/90 border border-emerald-400/80 text-emerald-200 transition';
      btnEl._copyTimer = setTimeout(() => {
        btnEl.textContent = defaultLabel;
        btnEl.className = defaultCls;
      }, 2000);
    }
    showToast('Playtest report copied — paste into text or Discord!', 'emerald');
  } else {
    showToast('Could not copy automatically — try Download .txt instead.', 'amber');
  }
}

/**
 * Triggers a clean .txt download of the formatted Playtest Report and shows a toast.
 */
export function handleDownloadPlaytestReport(mode = 'auto') {
  const res = downloadPlaytestReport(mode);
  if (res.ok) {
    showToast(`Downloaded ${res.filename}`, 'emerald');
  } else {
    showToast('Could not download .txt report.', 'rose');
  }
}

/**
 * Renders the After-Action Debrief screen including the Cause-Aware Agency Administrator
 * Review card, escalating failure strike breakdown, and Termination CTA on Strike 4.
 */
export function renderDebriefScreen(summary) {
  const {
    outcome,
    reason,
    isNight = false,
    pay,
    standingPayBonus = 0,
    fineAmount = 0,
    netPay = pay + standingPayBonus - fineAmount,
    infDelta = 0,
    strikes = 0,
    maxStrikes = CONFIG.MAX_CONSECUTIVE_FAILURES || 4,
    brokeStreak = false,
    agencyStanding = state.commanderState?.agencyStanding ?? 3,
    standingDelta = 0,
    standingAtMax = false,
    victoryJustAchieved = false,
    adminBadge = 'COMMENDATION',
    adminTone = 'emerald',
    adminQuote = '',
    penaltyNotes = [],
    departedCrew = null,
    terminated = false,
    crewSummary = [],
    injuredRtbCount = 0,
    pulledOutRtbCount = 0,
    extractionLosses = 0
  } = summary;

  const banner = document.getElementById('debrief-banner');
  const badge = document.getElementById('debrief-badge');
  const title = document.getElementById('debrief-title');
  const narrative = document.getElementById('debrief-narrative');
  const rep = state.missionState.report;
  const patients = state.missionState.patients || [];
  const totalPatients = Math.max(1, patients.length);
  const rescued = patients.filter((p) => p.status === 'rescued');
  const elapsedStr = formatDuration(state.missionState.minutesElapsed);
  const windowStr = formatReportHours(rep.maxMinutes);

  if (outcome === 'full') {
    banner.className = 'rounded-2xl p-5 text-center border bg-emerald-950/40 border-emerald-600/60';
    badge.className = 'inline-block text-[11px] font-mono-tac uppercase tracking-widest px-3 py-1 rounded-full mb-2 font-bold bg-emerald-500/20 text-emerald-300';
    badge.textContent = rep.isRegional ? 'REGIONAL SUCCESS' : 'MISSION SUCCESS';
    title.textContent = totalPatients > 1
      ? `All ${totalPatients} Patients Rescued!`
      : `${rep.victimName} Rescued!`;
    narrative.textContent = totalPatients > 1
      ? `Your crews extracted all ${totalPatients} casualties at ${rep.location} in ${elapsedStr}, earning the full Regional Director payout and Influence bonus.`
      : `Your crew located the subject at ${rep.location} in ${elapsedStr} and brought them out safely.`;
  } else if (outcome === 'partial') {
    banner.className = 'rounded-2xl p-5 text-center border bg-amber-950/40 border-amber-500/60';
    badge.className = 'inline-block text-[11px] font-mono-tac uppercase tracking-widest px-3 py-1 rounded-full mb-2 font-bold bg-amber-500/20 text-amber-300';
    badge.textContent = 'PARTIAL SUCCESS';
    title.textContent = `${rescued.length} of ${totalPatients} Patients Rescued`;
    const savedNames = rescued.map((p) => p.name).join(', ');
    narrative.textContent = reason === 'injured_partial'
      ? (injuredRtbCount === 0 && pulledOutRtbCount > 0
          ? `Your crew rescued ${savedNames} before early pull-outs ended the field search. Proportional salary and Influence awarded.`
          : `Your crew rescued ${savedNames} before crew sidelining forced a field withdrawal. Proportional salary and Influence awarded.`)
      : reason === 'aborted_partial'
        ? `Operation aborted after extracting ${savedNames}. Proportional salary and Influence awarded.`
        : `Your crew saved ${savedNames} at ${rep.location}, though remaining survival windows closed. Proportional salary and Influence awarded.`;
  } else {
    banner.className = 'rounded-2xl p-5 text-center border bg-rose-950/40 border-rose-700/60';
    badge.className = 'inline-block text-[11px] font-mono-tac uppercase tracking-widest px-3 py-1 rounded-full mb-2 font-bold bg-rose-500/20 text-rose-300';
    badge.textContent = 'MISSION FAILED';
    const allPulledOut = reason === 'injured' && injuredRtbCount === 0 && pulledOutRtbCount > 0;
    const mixedRtb = reason === 'injured' && injuredRtbCount > 0 && pulledOutRtbCount > 0;
    title.textContent = allPulledOut
      ? 'Team Pulled Out of Field'
      : mixedRtb
        ? 'Team Sidelined (Injuries & Pull-Outs)'
        : reason === 'injured'
          ? 'Team Sidelined by Injuries'
          : reason === 'aborted'
            ? 'Operation Aborted'
            : extractionLosses > 0
              ? 'Extraction Window Closed'
              : 'Search Window Closed';
    narrative.textContent = allPulledOut
      ? `All crew members pulled out of the ${rep.type} search before the subject could be rescued.`
      : mixedRtb
        ? `Field injuries and early pull-outs sidelined your entire crew during the ${rep.type} operation.`
        : reason === 'injured'
          ? `All crew members were injured during the ${rep.type} operation and had to be pulled from the field.`
          : reason === 'aborted'
            ? `You called off the operation at ${rep.location} before delivering any patients to Trailhead EMS.`
            : extractionLosses > 0
              ? `Your crew located the subject at ${rep.location}, but the Extraction Window closed before reaching Trailhead EMS.`
              : `The ${windowStr} survival window at ${rep.location} expired before anyone could be rescued.`;
  }

  const nightBannerEl = document.getElementById('debrief-night-banner');
  if (nightBannerEl) {
    if (isNight) {
      nightBannerEl.classList.remove('hidden');
      if (outcome === 'full') {
        nightBannerEl.className = 'mt-3 text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-xl border bg-indigo-950/85 border-indigo-400/70 text-indigo-200 leading-snug';
        nightBannerEl.textContent = '🌙 NIGHT OPS HAZARD PAY — +40% Pay • +1 Bonus Influence • +2 SAR Agency Standing';
      } else if (outcome === 'partial') {
        nightBannerEl.className = 'mt-3 text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-xl border bg-indigo-950/85 border-indigo-400/60 text-indigo-200 leading-snug';
        nightBannerEl.textContent = '🌙 NIGHT OPS PARTIAL EXTRACTION — Proportional Night Hazard Pay Awarded';
      } else {
        nightBannerEl.className = 'mt-3 text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-xl border bg-rose-950/75 border-indigo-400/60 text-rose-200 leading-snug';
        nightBannerEl.textContent = '🌙 NIGHT OPS FAILURE STAKES — -50% Fail Stipend • -2 Standing • -1 Extra Inf • +50% Strike Fines';
      }
    } else {
      nightBannerEl.classList.add('hidden');
      nightBannerEl.textContent = '';
    }
  }

  // Agency Administrator Review Card
  const adminToneStyles = {
    emerald: {
      card: 'bg-[#131e1b] border border-emerald-700/60 rounded-2xl p-4 space-y-2.5 shadow-lg',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-emerald-950/80 border-emerald-500/50 text-emerald-300',
      quote: 'text-xs text-slate-200 leading-relaxed italic border-l-2 border-emerald-500/70 pl-3'
    },
    amber: {
      card: 'bg-[#1d1912] border border-amber-600/60 rounded-2xl p-4 space-y-2.5 shadow-lg',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-amber-950/80 border-amber-500/50 text-amber-300',
      quote: 'text-xs text-slate-200 leading-relaxed italic border-l-2 border-amber-500/70 pl-3'
    },
    rose: {
      card: 'bg-[#1f1317] border border-rose-600/70 rounded-2xl p-4 space-y-2.5 shadow-lg',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-rose-950/85 border-rose-500/60 text-rose-200',
      quote: 'text-xs text-slate-200 leading-relaxed italic border-l-2 border-rose-500/70 pl-3'
    }
  };
  const tStyle = adminToneStyles[adminTone] || adminToneStyles.amber;

  document.getElementById('debrief-admin-card').className = tStyle.card;
  document.getElementById('debrief-admin-sub').textContent = `${state.commanderState.townName} SAR Oversight`;

  const adminBadgeEl = document.getElementById('debrief-admin-badge');
  adminBadgeEl.className = tStyle.badge;
  adminBadgeEl.textContent = adminBadge;

  const strikePillEl = document.getElementById('debrief-strike-pill');
  if (brokeStreak) {
    strikePillEl.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-600/60 text-emerald-300';
    strikePillEl.textContent = 'STREAK CLEARED';
  } else if (strikes > 0) {
    strikePillEl.className = strikes >= 3
      ? 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-rose-950/80 border border-rose-500/60 text-rose-200'
      : 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-amber-950/80 border border-amber-500/60 text-amber-300';
    strikePillEl.textContent = `STRIKE ${strikes}/${maxStrikes}`;
  } else {
    strikePillEl.className = 'hidden';
  }

  const quoteEl = document.getElementById('debrief-admin-quote');
  quoteEl.className = tStyle.quote;
  quoteEl.textContent = `"${adminQuote}"`;

  // SAR Agency Standing (0-15) Sliding Scale inside Agency Administrator Review Card
  const maxStand = CONFIG.AGENCY_STANDING_MAX ?? 15;
  const clampedStand = Math.max(0, Math.min(maxStand, Math.round(Number(agencyStanding) || 0)));
  const standPct = (clampedStand / maxStand) * 100;
  const standValEl = document.getElementById('debrief-standing-val');
  const standDeltaEl = document.getElementById('debrief-standing-delta');
  const standFillEl = document.getElementById('debrief-standing-fill');
  const standMarkerEl = document.getElementById('debrief-standing-marker');
  const scaleZeroEl = document.getElementById('debrief-scale-zero');
  const scaleEightEl = document.getElementById('debrief-scale-eight');
  const scaleTenEl = document.getElementById('debrief-scale-ten');
  const scaleFifteenEl = document.getElementById('debrief-scale-fifteen');

  if (standValEl) {
    standValEl.textContent = `${clampedStand} / ${maxStand}`;
    standValEl.className = clampedStand <= 1
      ? 'text-xs font-mono-tac font-extrabold text-rose-400'
      : clampedStand >= maxStand
        ? 'text-xs font-mono-tac font-extrabold text-yellow-300'
        : clampedStand >= 10
          ? 'text-xs font-mono-tac font-extrabold text-amber-300'
          : clampedStand >= 8
            ? 'text-xs font-mono-tac font-extrabold text-emerald-300'
            : 'text-xs font-mono-tac font-extrabold text-white';
  }
  if (standDeltaEl) {
    if (standingDelta > 0) {
      standDeltaEl.textContent = `+${standingDelta}`;
      standDeltaEl.className = 'text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-emerald-950/85 border-emerald-500/70 text-emerald-300';
    } else if (standingDelta < 0) {
      standDeltaEl.textContent = `${standingDelta}`;
      standDeltaEl.className = 'text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-rose-950/85 border-rose-500/70 text-rose-300';
    } else if (standingAtMax) {
      standDeltaEl.textContent = `MAX ${maxStand}`;
      standDeltaEl.className = 'text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-yellow-950/85 border-yellow-400/75 text-yellow-200';
    } else {
      standDeltaEl.textContent = '0';
      standDeltaEl.className = 'text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-slate-800 border-slate-700 text-slate-300';
    }
  }
  if (standFillEl) {
    standFillEl.style.width = `${standPct.toFixed(1)}%`;
    standFillEl.className = clampedStand <= 1
      ? 'h-full rounded-full bg-rose-500/60 transition-all'
      : clampedStand >= maxStand
        ? 'h-full rounded-full bg-yellow-300/80 transition-all'
        : clampedStand >= 10
          ? 'h-full rounded-full bg-amber-400/70 transition-all'
          : clampedStand >= 8
            ? 'h-full rounded-full bg-emerald-400/60 transition-all'
            : 'h-full rounded-full bg-sky-400/45 transition-all';
  }
  if (standMarkerEl) {
    standMarkerEl.style.left = `${standPct.toFixed(1)}%`;
    standMarkerEl.className = clampedStand <= 0
      ? 'standing-marker bg-rose-500'
      : clampedStand >= maxStand
        ? 'standing-marker bg-yellow-300'
        : clampedStand >= 10
          ? 'standing-marker bg-amber-400'
          : clampedStand >= 8
            ? 'standing-marker bg-emerald-400'
            : 'standing-marker bg-white';
  }
  if (scaleZeroEl) {
    scaleZeroEl.className = clampedStand <= 0
      ? 'text-rose-300 font-extrabold underline'
      : 'text-rose-400/80 font-bold';
  }
  if (scaleEightEl) {
    scaleEightEl.className = clampedStand >= 8
      ? 'text-emerald-300 font-extrabold'
      : 'text-slate-400';
  }
  if (scaleTenEl) {
    scaleTenEl.className = clampedStand >= 10
      ? 'text-amber-300 font-extrabold'
      : 'text-slate-400';
  }
  if (scaleFifteenEl) {
    scaleFifteenEl.className = clampedStand >= maxStand
      ? 'text-yellow-200 font-extrabold underline'
      : 'text-slate-400';
  }

  const penaltyBoxEl = document.getElementById('debrief-penalty-box');
  if (Array.isArray(penaltyNotes) && penaltyNotes.length > 0) {
    penaltyBoxEl.classList.remove('hidden');
    penaltyBoxEl.innerHTML = penaltyNotes
      .map((note) => `<div class="flex items-start gap-1.5"><span class="text-rose-400 shrink-0">&bull;</span><span>${note}</span></div>`)
      .join('');
  } else {
    penaltyBoxEl.classList.add('hidden');
    penaltyBoxEl.innerHTML = '';
  }

  // Field Crew Summary (Injured - RTB vs. Pulled Out - RTB vs. Injured (In Field) vs. Active)
  const debriefCrewList = document.getElementById('debrief-crew-list');
  const debriefCrewCard = document.getElementById('debrief-crew-card');
  if (debriefCrewList && debriefCrewCard) {
    if (Array.isArray(crewSummary) && crewSummary.length > 0) {
      debriefCrewCard.classList.remove('hidden');
      debriefCrewList.innerHTML = crewSummary.map((member) => {
        let badgeText = 'Cleared / Active';
        let badgeCls = 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60';
        if (member.finalStatus === 'injured_rtb') {
          badgeText = 'Injured - RTB';
          badgeCls = 'bg-rose-950/85 text-rose-300 border-rose-600/70';
        } else if (member.finalStatus === 'pulled_out_rtb') {
          badgeText = 'Pulled Out - RTB';
          badgeCls = 'bg-amber-950/85 text-amber-300 border-amber-600/70';
        } else if (member.finalStatus === 'injured_in_field') {
          badgeText = 'Injured (In Field)';
          badgeCls = 'bg-rose-950/75 text-rose-200 border-rose-500/60';
        }
        return `
          <div class="flex items-center justify-between gap-2 bg-[#0f141a] border border-slate-800/80 rounded-xl px-2.5 py-1.5">
            <div class="min-w-0">
              <span class="text-xs font-bold text-white truncate block">${member.name}</span>
              <span class="text-[9px] font-mono-tac text-slate-400">${member.role}</span>
            </div>
            <span class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded-md border shrink-0 ${badgeCls}">${badgeText}</span>
          </div>
        `;
      }).join('');
    } else {
      debriefCrewCard.classList.add('hidden');
      debriefCrewList.innerHTML = '';
    }
  }

  // Stats Grid (Net Funds with itemized Standing 10 bonus & fine if applicable, plus Influence delta)
  const payEl = document.getElementById('debrief-pay');
  const payBonusEl = document.getElementById('debrief-pay-bonus');
  const paySubEl = document.getElementById('debrief-pay-sub');
  if (netPay >= 0) {
    payEl.textContent = `+$${netPay.toLocaleString()}`;
    payEl.className = 'text-xl font-mono-tac font-extrabold text-emerald-400 mt-0.5';
  } else {
    payEl.textContent = `-$${Math.abs(netPay).toLocaleString()}`;
    payEl.className = 'text-xl font-mono-tac font-extrabold text-rose-400 mt-0.5';
  }
  if (payBonusEl) {
    if (standingPayBonus > 0) {
      payBonusEl.textContent = `Standing 10+ Bonus (+10%): +$${standingPayBonus.toLocaleString()}`;
      payBonusEl.classList.remove('hidden');
    } else {
      payBonusEl.textContent = '';
      payBonusEl.classList.add('hidden');
    }
  }
  if (fineAmount > 0) {
    paySubEl.textContent = `Stipend +$${pay.toLocaleString()} • Fine -$${fineAmount.toLocaleString()}`;
    paySubEl.classList.remove('hidden');
  } else {
    paySubEl.textContent = '';
    paySubEl.classList.add('hidden');
  }

  const infEl = document.getElementById('debrief-inf');
  if (infDelta > 0) {
    infEl.textContent = `+${infDelta}`;
    infEl.className = 'text-xl font-mono-tac font-extrabold text-amber-400 mt-0.5';
  } else if (infDelta < 0) {
    infEl.textContent = `${infDelta}`;
    infEl.className = 'text-xl font-mono-tac font-extrabold text-rose-400 mt-0.5';
  } else {
    infEl.textContent = '0';
    infEl.className = 'text-xl font-mono-tac font-extrabold text-slate-400 mt-0.5';
  }

  document.getElementById('debrief-hours').textContent = elapsedStr;
  document.getElementById('debrief-cleared').textContent = `${state.missionState.clearedCount} / ${state.missionState.tiles.length}`;

  // Reset Debrief Playtest Copy button state and IC Commander Notes cleanly on each debrief render
  const notesEl = document.getElementById('debrief-ic-notes');
  if (notesEl) notesEl.value = '';
  const debriefCopyBtn = document.getElementById('btn-debrief-copy-report');
  if (debriefCopyBtn) {
    clearTimeout(debriefCopyBtn._copyTimer);
    debriefCopyBtn.textContent = 'Copy Playtest Report';
    debriefCopyBtn.className = 'btn-secondary col-span-3 py-2 px-2.5 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wide text-sky-200 border-sky-500/50 hover:bg-slate-800';
  }

  // Footer Note & Primary CTA Button
  const footerNoteEl = document.getElementById('debrief-footer-note');
  const btnReturn = document.getElementById('btn-return-dispatch');
  if (terminated) {
    footerNoteEl.textContent = 'Command commission revoked by County SAR Oversight.';
    footerNoteEl.className = 'text-center text-[11px] font-mono-tac text-rose-300 font-semibold';
    btnReturn.textContent = 'View Termination Notice';
    btnReturn.className = 'w-full py-3.5 rounded-xl text-base uppercase tracking-wide font-extrabold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-950/50 active:scale-[0.98] transition';
  } else if (victoryJustAchieved) {
    footerNoteEl.textContent = '15/15 SAR Agency Standing Achieved! Campaign Victory Unlocked.';
    footerNoteEl.className = 'text-center text-[11px] font-mono-tac text-yellow-200 font-bold';
    btnReturn.textContent = 'Claim Victory — View Commendation →';
    btnReturn.className = 'w-full py-3.5 rounded-xl text-sm uppercase tracking-wide font-extrabold bg-gradient-to-b from-yellow-300 to-amber-500 text-slate-950 shadow-lg shadow-amber-500/35 active:scale-[0.98] transition';
  } else {
    footerNoteEl.textContent = departedCrew
      ? `${departedCrew.name} left the roster. Remaining crew rested & progress auto-saved.`
      : 'Volunteers rested & cleared for next dispatch. Progress auto-saved.';
    footerNoteEl.className = 'text-center text-[11px] font-mono-tac text-slate-400';
    btnReturn.textContent = 'Return to Operations HQ';
    btnReturn.className = 'btn-primary w-full py-3.5 rounded-xl text-base uppercase tracking-wide';
  }
}

/**
 * Renders the Campaign Victory — County SAR Commendation screen when Standing reaches 15/15.
 */
export function renderVictoryScreen() {
  const cmd = state.commanderState;
  const debrief = state.lastDebrief;
  if (!cmd) return;

  const maxStand = CONFIG.AGENCY_STANDING_MAX ?? 15;
  const isHard = cmd.difficulty === 'hard';
  const commendation = debrief?.victoryCommendation
    || `Commander ${cmd.commanderName}, you took a leaking shack with zero funding and built ${cmd.townName} into the premier Search & Rescue command in the region.`;

  document.getElementById('victory-standing').textContent = `${cmd.agencyStanding ?? maxStand} / ${maxStand} STANDING`;
  document.getElementById('victory-commendation-text').textContent = `"${commendation}"`;
  document.getElementById('victory-signature').textContent = `— Agency Administrator, ${cmd.townName} County SAR Oversight`;
  document.getElementById('victory-commander').textContent = cmd.commanderName;
  document.getElementById('victory-town').textContent = cmd.townName;
  document.getElementById('victory-rank').textContent = cmd.rank || getCommanderRank(cmd.influence).title;

  const diffEl = document.getElementById('victory-difficulty');
  if (diffEl) {
    diffEl.textContent = isHard ? 'HARD' : 'EASY';
    diffEl.className = isHard
      ? 'text-[9px] font-mono-tac font-extrabold uppercase px-2 py-0.5 rounded bg-rose-950/85 text-rose-200 border border-rose-500/70'
      : 'text-[9px] font-mono-tac font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-600/60';
  }

  document.getElementById('victory-hq-tier').textContent = `Level ${cmd.station?.level || 1} — ${cmd.station?.name || 'Small Operations Shack'}`;
  document.getElementById('victory-missions').textContent = String(cmd.missionsCompleted || 0);
  document.getElementById('victory-patients').textContent = String(cmd.patientsRescued || 0);
  const moneyEl = document.getElementById('victory-money');
  moneyEl.textContent = formatMoney(cmd.money || 0);
  moneyEl.className = `font-mono-tac font-bold mt-0.5 ${(cmd.money || 0) < 0 ? 'text-rose-400' : 'text-emerald-400'}`;
  document.getElementById('victory-influence').textContent = String(cmd.influence || 0);

  const tryHardBtn = document.getElementById('btn-victory-hard');
  if (tryHardBtn) {
    tryHardBtn.classList.toggle('hidden', isHard);
  }
}

/**
 * Renders the Game Over — Command Termination Notice screen with career service record.
 */
export function renderGameOverScreen() {
  const cmd = state.commanderState;
  const debrief = state.lastDebrief;
  if (!cmd) return;

  const maxStand = CONFIG.AGENCY_STANDING_MAX ?? 15;
  const termReason = debrief?.terminationReason || 'consecutive_failures';
  const reasonBadgeText = termReason === 'both'
    ? `0/${maxStand} STANDING • 4/4 STRIKES`
    : termReason === 'standing_zero'
      ? `0/${maxStand} STANDING`
      : '4/4 STRIKES';
  const causeText = termReason === 'both'
    ? `0/${maxStand} SAR Agency Standing & 4 Consecutive Failures`
    : termReason === 'standing_zero'
      ? `SAR Agency Standing Reached 0/${maxStand}`
      : '4 Consecutive Mission Failures';

  const noticeText = debrief?.terminationNotice
    || `Effective immediately, the County SAR Oversight Board has revoked the commission of Incident Commander ${cmd.commanderName} for ${cmd.townName}.`;

  const badgeEl = document.getElementById('gameover-reason-badge');
  if (badgeEl) badgeEl.textContent = reasonBadgeText;
  document.getElementById('gameover-notice-text').textContent = noticeText;
  document.getElementById('gameover-signature').textContent = `— Agency Administrator, ${cmd.townName} County SAR Oversight`;
  document.getElementById('gameover-commander').textContent = cmd.commanderName;
  document.getElementById('gameover-town').textContent = cmd.townName;
  document.getElementById('gameover-rank').textContent = cmd.rank || getCommanderRank(cmd.influence).title;

  const isHard = cmd.difficulty === 'hard';
  const diffEl = document.getElementById('gameover-difficulty');
  if (diffEl) {
    diffEl.textContent = isHard ? 'Hard (Veteran)' : 'Easy (Standard)';
    diffEl.className = `font-mono-tac font-bold mt-0.5 ${isHard ? 'text-rose-300' : 'text-emerald-300'}`;
  }
  const finalStanding = Number.isFinite(Number(cmd.agencyStanding))
    ? Math.max(0, Math.min(maxStand, Math.round(Number(cmd.agencyStanding))))
    : 0;
  const standEl = document.getElementById('gameover-standing');
  if (standEl) {
    standEl.textContent = `${finalStanding} / ${maxStand}`;
    standEl.className = `font-mono-tac font-bold mt-0.5 ${finalStanding <= 0 ? 'text-rose-400' : 'text-amber-300'}`;
  }
  const causeEl = document.getElementById('gameover-cause');
  if (causeEl) causeEl.textContent = causeText;

  document.getElementById('gameover-hq-tier').textContent = `Level ${cmd.station?.level || 1} — ${cmd.station?.name || 'Small Operations Shack'}`;
  document.getElementById('gameover-missions').textContent = `${cmd.missionsCompleted || 0} Won / ${cmd.missionsFailed || 0} Failed`;
  document.getElementById('gameover-patients').textContent = String(cmd.patientsRescued || 0);
  const goMoneyEl = document.getElementById('gameover-money');
  goMoneyEl.textContent = formatMoney(cmd.money || 0);
  goMoneyEl.className = `font-mono-tac font-bold mt-0.5 ${(cmd.money || 0) < 0 ? 'text-rose-400' : 'text-emerald-400'}`;
  document.getElementById('gameover-influence').textContent = String(cmd.influence || 0);
}

/**
 * Updates the queued transmission badge on the active radio alert modal.
 */
export function updateRadioAlertQueuePill() {
  const pill = document.getElementById('radio-alert-queue-pill');
  if (!pill) return;
  if (state.radioAlertQueue.length > 0) {
    pill.textContent = `+${state.radioAlertQueue.length} QUEUED`;
    pill.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
  }
}


/**
 * Hides the incoming VHF / NOAA radio alert modal.
 */
export function hideRadioAlertModal() {
  const modal = document.getElementById('modal-radio-alert');
  if (modal) modal.classList.add('hidden');
}

/**
 * Renders the given radio alert payload inside #modal-radio-alert and displays it.
 */
export function renderActiveRadioAlert(alert) {
  const modal = document.getElementById('modal-radio-alert');
  if (!modal || !alert) return;

  const toneStyles = {
    rose: {
      led: 'w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0 shadow-[0_0_8px_rgba(244,63,94,0.85)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-slate-200 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-rose-950/70 border-rose-500/50 text-rose-300',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-rose-900/70 text-rose-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-rose-950/55 border-rose-500/40 text-rose-200 leading-snug'
    },
    amber: {
      led: 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse shrink-0 shadow-[0_0_8px_rgba(251,191,36,0.85)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-amber-200 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-amber-950/70 border-amber-500/50 text-amber-300',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-amber-900/70 text-amber-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-amber-950/55 border-amber-500/45 text-amber-200 leading-snug'
    },
    emerald: {
      led: 'w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0 shadow-[0_0_8px_rgba(52,211,153,0.85)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-slate-200 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-emerald-950/70 border-emerald-500/50 text-emerald-300',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-emerald-900/70 text-emerald-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-emerald-950/55 border-emerald-500/40 text-emerald-200 leading-snug'
    },
    sky: {
      led: 'w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse shrink-0 shadow-[0_0_8px_rgba(56,189,248,0.85)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-sky-300 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-sky-950/75 border-sky-500/50 text-sky-300',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-sky-900/70 text-sky-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-sky-950/60 border-sky-500/45 text-sky-200 leading-snug'
    },
    slate: {
      led: 'w-2.5 h-2.5 rounded-full bg-slate-400 animate-pulse shrink-0 shadow-[0_0_8px_rgba(148,163,184,0.75)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-slate-200 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-slate-800/90 border-slate-500/60 text-slate-200',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-slate-800/70 border-slate-600/60 text-slate-200 leading-snug'
    }
  };
  const style = toneStyles[alert.statusTone] || toneStyles.amber;

  document.getElementById('radio-alert-led').className = style.led;

  const headerTextEl = document.getElementById('radio-alert-header-text');
  headerTextEl.className = alert.headerText
    ? style.headerText
    : 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-slate-200 truncate';
  headerTextEl.textContent = alert.headerText || 'VHF CH 16 // INCOMING TRANSMISSION';

  document.getElementById('radio-alert-caller-label').textContent = alert.callerLabel || 'Unit Callsign';
  document.getElementById('radio-alert-caller').textContent = alert.callerDisplay
    ? alert.callerDisplay
    : `${alert.callerName} — ${alert.quadrant}`;

  const statusBadgeEl = document.getElementById('radio-alert-status-badge');
  statusBadgeEl.className = style.badge;
  statusBadgeEl.textContent = alert.statusLabel;

  const metaBadgeEl = document.getElementById('radio-alert-meta-badge');
  if (alert.metaLabel) {
    const metaStyle = alert.metaTone && toneStyles[alert.metaTone] ? toneStyles[alert.metaTone] : style;
    metaBadgeEl.className = metaStyle.meta;
    metaBadgeEl.textContent = alert.metaLabel;
  } else {
    metaBadgeEl.className = 'hidden';
  }

  const wxBannerEl = document.getElementById('radio-alert-wx-banner');
  if (alert.weatherBanner) {
    wxBannerEl.className = style.wxBanner;
    wxBannerEl.textContent = alert.weatherBanner;
  } else {
    wxBannerEl.className = 'hidden';
  }

  document.getElementById('radio-alert-body').textContent = alert.rawBody
    ? alert.message
    : `"${alert.message}"`;
  updateRadioAlertQueuePill();

  const actionsEl = document.getElementById('radio-alert-actions');
  const choices = Array.isArray(alert.choices) && alert.choices.length > 0
    ? alert.choices
    : [
        { id: 'copy', label: 'Copy', style: 'secondary' },
        { id: 'understood', label: 'Understood', style: 'secondary' },
        { id: 'roger_rtb', label: 'Roger, RTB', style: 'primary' }
      ];
  actionsEl.innerHTML = '';

  const overrideChoice = choices.find((c) => typeof c.influenceCost === 'number');
  if (alert.layout === 'patient_located') {
    actionsEl.className = 'space-y-2 pt-0.5';
    choices.forEach((choice) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.radioChoice = choice.id;
      const isPrimary = choice.style === 'primary';
      btn.className = isPrimary
        ? 'btn-primary w-full text-left px-3 py-2.5 rounded-xl'
        : 'btn-secondary w-full text-left px-3 py-2 rounded-xl';
      btn.innerHTML = `
        <div class="text-xs font-mono-tac font-extrabold uppercase tracking-wide ${isPrimary ? 'text-slate-950' : 'text-slate-100'}">${choice.label}</div>
        ${choice.subtext ? `<div class="text-[10px] font-mono-tac ${isPrimary ? 'text-slate-900/85' : 'text-slate-400'} mt-0.5 leading-snug">${choice.subtext}</div>` : ''}
      `;
      actionsEl.appendChild(btn);
    });
  } else if (alert.layout === 'arrival') {
    const startChoice = choices.find((c) => c.role === 'start_search') || choices[0];
    const restChoices = choices.filter((c) => c.role === 'rest');
    const holdChoice = choices.find((c) => c.role === 'hold');

    actionsEl.className = 'space-y-2 pt-0.5';

    // 1. Primary Action: Start Searching (bold yellow btn-primary)
    if (startChoice) {
      const startBtn = document.createElement('button');
      startBtn.type = 'button';
      startBtn.dataset.radioChoice = startChoice.id;
      startBtn.textContent = startChoice.label;
      startBtn.className = 'btn-primary w-full py-2.5 px-3 rounded-xl text-xs font-mono-tac uppercase tracking-wider';
      actionsEl.appendChild(startBtn);
    }

    // 2. Two Crisp Rest Options: Quick Rest (20m) & Full Rest (1h 30m)
    if (restChoices.length > 0) {
      const restRow = document.createElement('div');
      restRow.className = 'grid grid-cols-2 gap-2';
      restChoices.forEach((rc) => {
        const rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.dataset.radioChoice = rc.id;
        rBtn.disabled = Boolean(rc.disabled);
        rBtn.textContent = rc.disabled ? `${rc.label.split(' ')[0]} (Full STM)` : rc.label;
        rBtn.className = rc.disabled
          ? 'btn-secondary py-2 px-2 rounded-xl text-[10px] font-mono-tac uppercase tracking-wide opacity-45 cursor-not-allowed truncate'
          : 'btn-secondary py-2 px-2 rounded-xl text-[10px] font-mono-tac uppercase tracking-wide text-sky-200 border-sky-600/50 truncate';
        restRow.appendChild(rBtn);
      });
      actionsEl.appendChild(restRow);
    }

    // 3. Hold for Orders (keeps mission clock paused)
    if (holdChoice) {
      const holdBtn = document.createElement('button');
      holdBtn.type = 'button';
      holdBtn.dataset.radioChoice = holdChoice.id;
      holdBtn.textContent = holdChoice.label;
      holdBtn.className = 'btn-secondary w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide text-slate-300';
      actionsEl.appendChild(holdBtn);
    }
  } else if (overrideChoice) {
    const standardChoices = choices.filter((c) => c !== overrideChoice);
    const currentInf = state.commanderState?.influence || 0;
    const canAfford = currentInf >= overrideChoice.influenceCost;

    actionsEl.className = 'space-y-2 pt-0.5';

    // Prominent Influence Override Button with cost pill & stat penalty subtext
    const ovBtn = document.createElement('button');
    ovBtn.type = 'button';
    ovBtn.dataset.radioChoice = overrideChoice.id;
    ovBtn.disabled = !canAfford;
    ovBtn.className = canAfford
      ? 'w-full text-left px-3 py-2.5 rounded-xl border border-amber-400/70 bg-amber-950/60 hover:bg-amber-900/60 active:scale-[0.98] transition'
      : 'w-full text-left px-3 py-2.5 rounded-xl border border-slate-700/80 bg-slate-900/70 opacity-60 cursor-not-allowed';

    const titleText = canAfford
      ? overrideChoice.label
      : `Need ${overrideChoice.influenceCost} Inf`;
    const subText = canAfford
      ? (overrideChoice.subtext || `Current Influence: ${currentInf}`)
      : `${overrideChoice.subtext ? overrideChoice.subtext + ' • ' : ''}Have ${currentInf} Inf`;
    const pillClass = canAfford
      ? 'bg-amber-400 text-slate-950'
      : 'bg-slate-800 text-rose-300 border border-rose-800/70';

    ovBtn.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-mono-tac font-bold uppercase tracking-wide ${canAfford ? 'text-amber-200' : 'text-slate-400'} truncate">${titleText}</span>
        <span class="text-[10px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded shrink-0 ${pillClass}">
          ${canAfford ? `-${overrideChoice.influenceCost} INF` : `NEED ${overrideChoice.influenceCost} INF`}
        </span>
      </div>
      <div class="text-[10px] font-mono-tac ${canAfford ? 'text-amber-200/80' : 'text-slate-500'} mt-0.5 leading-snug">
        ${subText}
      </div>
    `;
    actionsEl.appendChild(ovBtn);

    // Standard pull-out acknowledgement row (0 Influence cost)
    const row = document.createElement('div');
    row.className = `grid gap-2 ${standardChoices.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`;
    standardChoices.forEach((choice) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.radioChoice = choice.id;
      btn.textContent = choice.label;
      btn.className = choice.style === 'primary'
        ? 'btn-primary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide truncate'
        : 'btn-secondary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide truncate';
      row.appendChild(btn);
    });
    actionsEl.appendChild(row);
  } else {
    actionsEl.className = `grid gap-2 pt-0.5 ${choices.length === 1 ? 'grid-cols-1' : choices.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`;
    choices.forEach((choice) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.radioChoice = choice.id;
      btn.textContent = choice.label;
      btn.className = choice.style === 'primary'
        ? 'btn-primary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide truncate'
        : 'btn-secondary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide truncate';
      actionsEl.appendChild(btn);
    });
  }

  modal.classList.remove('hidden');
}

/**
 * Renders the Game Settings modal controls from commanderState.settings.
 */
export function renderGameSettingsModal() {
  const pace = getMissionPace();
  const badgeEl = document.getElementById('setting-pace-badge');
  const btn1x = document.getElementById('btn-setting-pace-1x');
  const btn2x = document.getElementById('btn-setting-pace-2x');
  const descEl = document.getElementById('setting-pace-desc');

  if (badgeEl) {
    badgeEl.textContent = pace === 2 ? '2x' : '1x';
  }
  if (btn1x && btn2x) {
    btn1x.className = pace === 1
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btn2x.className = pace === 2
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
  if (descEl) {
    descEl.textContent = pace === 2
      ? '2x: Original faster mission clock pace.'
      : '1x: Slower tactical pace for situational awareness.';
  }

  // Weather Alerts toggle
  const wxOn = getWeatherAlertsEnabled();
  const wxBadge = document.getElementById('setting-weather-badge');
  const btnWxOn = document.getElementById('btn-setting-weather-on');
  const btnWxOff = document.getElementById('btn-setting-weather-off');
  const wxDesc = document.getElementById('setting-weather-desc');
  if (wxBadge) {
    wxBadge.textContent = wxOn ? 'ON' : 'OFF';
    wxBadge.className = wxOn
      ? 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-emerald-950/80 text-emerald-300 border border-emerald-500/50 shrink-0'
      : 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-600/60 shrink-0';
  }
  if (btnWxOn && btnWxOff) {
    btnWxOn.className = wxOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-emerald-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnWxOff.className = !wxOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-slate-600 text-white transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
  if (wxDesc) {
    wxDesc.textContent = wxOn
      ? 'Show incoming radio pop-ups for weather warnings & shifts.'
      : 'Quiet shifts: weather applies & logs to radio without pausing.';
  }

  // Default Arrival Orders toggle
  const opMode = getDefaultOperationMode();
  const isAuto = opMode === 'auto_search';
  const opBadge = document.getElementById('setting-opmode-badge');
  const btnCheckIn = document.getElementById('btn-setting-opmode-checkin');
  const btnAuto = document.getElementById('btn-setting-opmode-autosearch');
  const opDesc = document.getElementById('setting-opmode-desc');
  if (opBadge) {
    opBadge.textContent = isAuto ? 'Auto Search' : 'Check In';
    opBadge.className = isAuto
      ? 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-emerald-950/80 text-emerald-300 border border-emerald-500/50 shrink-0'
      : 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-amber-950/80 text-amber-300 border border-amber-500/50 shrink-0';
  }
  if (btnCheckIn && btnAuto) {
    btnCheckIn.className = !isAuto
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnAuto.className = isAuto
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-emerald-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
  if (opDesc) {
    opDesc.textContent = isAuto
      ? 'New missions start in Auto Search (low stamina still checks in).'
      : 'Default standing order when launching a new mission.';
  }

  // Mature Content toggle
  const matureOn = getMatureContentEnabled();
  const matureBadge = document.getElementById('setting-mature-badge');
  const btnMatureOff = document.getElementById('btn-setting-mature-off');
  const btnMatureOn = document.getElementById('btn-setting-mature-on');
  const matureDesc = document.getElementById('setting-mature-desc');
  if (matureBadge) {
    matureBadge.textContent = matureOn ? 'ON' : 'OFF';
    matureBadge.className = matureOn
      ? 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-rose-950/85 text-rose-300 border border-rose-500/60 shrink-0'
      : 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-600/60 shrink-0';
  }
  if (btnMatureOff && btnMatureOn) {
    btnMatureOff.className = !matureOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-slate-600 text-white transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnMatureOn.className = matureOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-rose-500 text-white transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
  if (matureDesc) {
    matureDesc.textContent = 'Occasional stronger language in field radio alerts & IC pull-out replies.';
  }
}

/**
 * Updates commanderState.settings.missionPace (1 or 2), refreshes the modal UI, and auto-saves.
 */
export function setMissionPaceSetting(pace) {
  if (!state.commanderState) return;
  if (!state.commanderState.settings || typeof state.commanderState.settings !== 'object') {
    state.commanderState.settings = createDefaultSettings();
  }
  state.commanderState.settings.missionPace = pace === 2 ? 2 : 1;
  saveGame(false);
  renderGameSettingsModal();
}

/**
 * Updates commanderState.settings.weatherAlerts (true/false), refreshes the modal UI, and auto-saves.
 */
export function setWeatherAlertsSetting(enabled) {
  if (!state.commanderState) return;
  if (!state.commanderState.settings || typeof state.commanderState.settings !== 'object') {
    state.commanderState.settings = createDefaultSettings();
  }
  state.commanderState.settings.weatherAlerts = Boolean(enabled);
  saveGame(false);
  renderGameSettingsModal();
}

/**
 * Updates commanderState.settings.defaultOperationMode ('check_in' | 'auto_search') and auto-saves.
 */
export function setDefaultOperationModeSetting(mode) {
  if (!state.commanderState) return;
  if (!state.commanderState.settings || typeof state.commanderState.settings !== 'object') {
    state.commanderState.settings = createDefaultSettings();
  }
  state.commanderState.settings.defaultOperationMode = mode === 'auto_search' ? 'auto_search' : 'check_in';
  saveGame(false);
  renderGameSettingsModal();
}

/**
 * Updates commanderState.settings.matureContent (true/false), refreshes the modal UI, and auto-saves.
 */
export function setMatureContentSetting(enabled) {
  if (!state.commanderState) return;
  if (!state.commanderState.settings || typeof state.commanderState.settings !== 'object') {
    state.commanderState.settings = createDefaultSettings();
  }
  state.commanderState.settings.matureContent = Boolean(enabled);
  saveGame(false);
  renderGameSettingsModal();
}

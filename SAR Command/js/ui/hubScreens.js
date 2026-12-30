import {
  CONFIG,
  HQ_TIERS,
  EQUIPMENT_CATALOG,
  SPECIALIST_TEMPLATES,
  COUNTY_AGENCIES,
  getAgencyById,
  getEffectivePeakInfluence,
  isAgencyTierUnlocked,
  getUnlockedTierCount,
  getNextLockedTier,
  getCommanderRank,
  getStaminaTier,
  getCrewCombinedRating,
  getFieldGearStats,
  getNextFieldGearUpgrade,
  inferGenderFromName,
  formatMoney
} from '../config.js';
import {
  state,
  createSpecialistCandidate,
  generateHireableCandidates,
  createVolunteerCandidate,
  generateVolunteerCandidates,
  getStationLevel,
  getMaxDispatchMissions,
  populateDispatchBoard,
  topUpDispatchBoard,
  saveGame,
  loadSavedGame,
  hasEquipment,
  getGearLevel,
  getUsedVehicleBays
} from '../state.js';
import {
  renderHqCompoundCanvas
} from '../renderers/hqCanvas.js';
import {
  showToast
} from './shared.js';

/* =======================================================
   HUB, START, ROSTER, UPGRADES & COUNTY AGENCY SCREENS
   ======================================================= */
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

  const rank = getCommanderRank(getStationLevel());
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
    const meta = { icon: item.icon || '⚙️', label: item.shortLabel || item.name };
    if (item.category === 'gear') {
      const lvl = getGearLevel(item.id);
      const isMax = lvl >= (item.maxLevel || 4);
      const style = isMax
        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/70'
        : 'bg-amber-950/70 text-amber-300 border-amber-700/60';
      const activeStats = getFieldGearStats(item.id, lvl);
      const lvlTag = isMax ? 'MAX' : `Lv.${lvl}`;
      return `<span title="${item.name} (Level ${lvl}/${item.maxLevel || 4}): ${activeStats.summary}" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${style}"><span>${meta.icon}</span><span>${meta.label} ${lvlTag}</span></span>`;
    }
    const style = 'bg-sky-950/80 text-sky-300 border-sky-700/60';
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
  const paidUnlockLvl = CONFIG.PAID_EMPLOYEES_UNLOCK_HQ_LEVEL ?? 2;
  const paidUnlocked = getStationLevel() >= paidUnlockLvl;
  const paidLockedView = activeTab === 'employees' && !paidUnlocked;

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
    if (paidLockedView) {
      refreshBtn.disabled = true;
      refreshBtn.className = 'hidden text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-slate-900 text-slate-500 border border-slate-800 opacity-50 cursor-not-allowed';
    } else {
      refreshBtn.disabled = !canAffordRefresh;
      refreshBtn.className = canAffordRefresh
        ? 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/50 active:scale-95 transition'
        : 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-slate-900 text-slate-500 border border-slate-800 opacity-50 cursor-not-allowed';
    }
  }

  const tabVolBtn = document.getElementById('btn-roster-tab-volunteers');
  const tabEmpBtn = document.getElementById('btn-roster-tab-employees');
  if (tabVolBtn && tabEmpBtn) {
    tabVolBtn.className = activeTab === 'volunteers'
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-bold uppercase tracking-wider bg-emerald-500 text-slate-950 shadow transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-bold uppercase tracking-wider text-slate-400 hover:text-slate-200 transition';
    tabEmpBtn.textContent = paidUnlocked ? 'Paid Employees' : 'Paid Employees 🔒';
    tabEmpBtn.className = activeTab === 'employees'
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-bold uppercase tracking-wider bg-sky-500 text-slate-950 shadow transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-bold uppercase tracking-wider text-slate-400 hover:text-slate-200 transition';
  }

  const recTitle = document.getElementById('roster-recruit-title');
  const recSub = document.getElementById('roster-recruit-sub');
  if (recTitle && recSub) {
    if (paidLockedView) {
      recTitle.textContent = 'Paid Employees (Locked)';
      recSub.textContent = 'Unlocks at HQ Level 2 — Reinforced Operations Cabin';
    } else if (activeTab === 'employees') {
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
    if (paidLockedView) {
      const lockCard = document.createElement('div');
      lockCard.className = 'bg-[#11161c] border border-amber-500/45 rounded-2xl p-4 space-y-2 text-center';
      lockCard.innerHTML = `
        <div class="inline-flex items-center gap-1.5 text-[10px] font-mono-tac font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-amber-950/75 border border-amber-500/60 text-amber-300">
          <span>&#128274;</span>
          <span>PAID SPECIALISTS LOCKED</span>
        </div>
        <h4 class="text-xs font-extrabold text-white leading-snug">
          Unlocks at HQ Level ${paidUnlockLvl} (Reinforced Operations Cabin)
        </h4>
        <p class="text-[11px] text-slate-400 leading-relaxed">
          Hiring trained paid SAR specialists requires upgrading your Headquarters to Level ${paidUnlockLvl}. Until then, recruit community responders under the <strong class="text-emerald-300">Local Volunteers</strong> tab.
        </p>
      `;
      candEl.appendChild(lockCard);
      return;
    }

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
        btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Need ${formatMoney(needed)} More</button>`;
      } else if (hireType === 'volunteer') {
        btnHtml = `<button type="button" data-hire-id="${cand.id}" data-hire-type="volunteer" class="btn-primary w-full py-2.5 rounded-xl text-xs uppercase tracking-wider">Onboard Volunteer &mdash; ${formatMoney(cand.cost)}</button>`;
      } else {
        btnHtml = `<button type="button" data-hire-id="${cand.id}" data-hire-type="employee" class="btn-primary w-full py-2.5 rounded-xl text-xs uppercase tracking-wider">Hire ${cand.role} &mdash; ${formatMoney(cand.cost)}</button>`;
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
            ${formatMoney(cand.cost)}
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
  const paidUnlockLvl = CONFIG.PAID_EMPLOYEES_UNLOCK_HQ_LEVEL ?? 2;
  if (!isVolunteer && getStationLevel() < paidUnlockLvl) {
    showToast(`Paid Specialists unlock at HQ Level ${paidUnlockLvl} (Reinforced Operations Cabin).`);
    return;
  }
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
    showToast(`Insufficient funds (${formatMoney(cand.cost)} required).`);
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
  const paidUnlockLvl = CONFIG.PAID_EMPLOYEES_UNLOCK_HQ_LEVEL ?? 2;
  if (state.rosterTab === 'employees' && getStationLevel() < paidUnlockLvl) {
    showToast(`Paid Specialists unlock at HQ Level ${paidUnlockLvl} (Reinforced Operations Cabin).`);
    return;
  }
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
  const paidUnlockLvl = CONFIG.PAID_EMPLOYEES_UNLOCK_HQ_LEVEL ?? 2;
  if (state.rosterTab === 'employees' && getStationLevel() < paidUnlockLvl) {
    showToast(`Paid Specialists unlock at HQ Level ${paidUnlockLvl} (Reinforced Operations Cabin).`);
    return;
  }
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
  const currentLvl = getStationLevel();
  const currentTier = HQ_TIERS.find((t) => t.level === currentLvl) || HQ_TIERS[0];
  const nextTier = HQ_TIERS.find((t) => t.level === currentLvl + 1) || null;
  const isMaxTier = !nextTier || currentLvl >= 4;
  const station = state.commanderState.station || {
    name: currentTier.name,
    level: currentLvl,
    maxVolunteers: currentTier.maxVolunteers,
    vehicleBays: currentTier.vehicleBays,
    intelBonus: currentTier.intelBonus
  };
  const bays = typeof station.vehicleBays === 'number' ? station.vehicleBays : (currentTier.vehicleBays || 0);
  const usedBays = getUsedVehicleBays();
  const intelBonus = typeof station.intelBonus === 'number' ? station.intelBonus : (currentTier.intelBonus || 0);
  const upgMoneyEl = document.getElementById('upgrades-money');
  upgMoneyEl.textContent = formatMoney(state.commanderState.money);
  upgMoneyEl.className = `text-xs font-mono-tac font-bold mt-0.5 ${state.commanderState.money < 0 ? 'text-rose-400' : 'text-emerald-400'}`;

  const baysBadge = document.getElementById('upgrades-bays-badge');
  if (baysBadge) {
    baysBadge.textContent = `${usedBays}/${bays} Bay${bays === 1 ? '' : 's'} Used`;
  }

  const listEl = document.getElementById('upgrades-hq-tiers-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  // 1. Current Tier Card (always shown; crisp emerald MAX badge at Level 4)
  const currentCard = document.createElement('article');
  currentCard.className = isMaxTier
    ? 'bg-[#19212a] border border-emerald-500/60 rounded-2xl p-4 space-y-3 shadow-md'
    : 'bg-[#19212a] border border-amber-500/45 rounded-2xl p-4 space-y-3 shadow-md';

  const currentBadgeHtml = isMaxTier
    ? `<span class="text-[10px] font-mono-tac font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-emerald-950/90 text-emerald-300 border border-emerald-400/75 shrink-0">MAX</span>`
    : `<span class="text-[10px] font-mono-tac font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-amber-950/80 text-amber-300 border border-amber-600/65 shrink-0">CURRENT &bull; LVL ${currentLvl}</span>`;

  currentCard.innerHTML = `
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <span class="text-[10px] font-mono-tac uppercase tracking-wider ${isMaxTier ? 'text-emerald-400' : 'text-amber-400'} font-bold">${isMaxTier ? 'Max HQ Facility Reached' : 'Current HQ Facility'}</span>
        <h4 class="text-base font-extrabold text-white leading-tight mt-0.5">${station.name || currentTier.name}</h4>
      </div>
      ${currentBadgeHtml}
    </div>
    <div class="grid grid-cols-2 gap-2">
      <div class="bg-[#11161c] border border-slate-800 rounded-xl p-2">
        <div class="text-[9px] font-mono-tac uppercase text-slate-500">Crew &amp; Dispatch</div>
        <div class="text-[11px] font-mono-tac font-bold text-emerald-400 mt-0.5">${station.maxVolunteers} Crew &bull; ${getMaxDispatchMissions()} Calls</div>
      </div>
      <div class="bg-[#11161c] border border-slate-800 rounded-xl p-2">
        <div class="text-[9px] font-mono-tac uppercase text-slate-500">Bays &amp; Intel</div>
        <div class="text-[11px] font-mono-tac font-bold text-sky-300 mt-0.5">${usedBays}/${bays} Bay${bays === 1 ? '' : 's'} &bull; +${intelBonus} Intel</div>
      </div>
    </div>
    <p class="text-[11px] text-slate-300 leading-relaxed">${currentTier.unlocksText}</p>
  `;
  listEl.appendChild(currentCard);

  // 2. Centered Downward Arrow + Next Tier Card ONLY when station.level < 4
  if (!isMaxTier && nextTier) {
    const arrowEl = document.createElement('div');
    arrowEl.className = 'flex items-center justify-center py-0.5';
    arrowEl.innerHTML = `
      <span class="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#11161c] border border-amber-500/45 text-amber-400 text-sm font-mono-tac font-extrabold shadow-sm" aria-hidden="true">&#8595;</span>
    `;
    listEl.appendChild(arrowEl);

    const canAfford = state.commanderState.money >= nextTier.cost;
    const needed = nextTier.cost - state.commanderState.money;
    const nextBorder = canAfford ? 'border-amber-500/70' : 'border-slate-700/85';
    const buttonHtml = canAfford
      ? `<button type="button" data-upgrade-level="${nextTier.level}" class="btn-primary w-full py-2.5 rounded-xl text-xs uppercase tracking-wider">Upgrade to Level ${nextTier.level} &mdash; ${formatMoney(nextTier.cost)}</button>`
      : `<button type="button" disabled class="btn-secondary w-full py-2.5 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Need ${formatMoney(needed)} More</button>`;

    const highlightBanner = nextTier.level === 1
      ? `<div class="text-[11px] font-mono-tac font-bold text-amber-300 bg-amber-950/50 border border-amber-500/45 rounded-lg px-2.5 py-1.5">&#9733; Unlocks Medium &amp; High Difficulty Calls</div>`
      : nextTier.level === 2
        ? `<div class="text-[11px] font-mono-tac font-bold text-indigo-200 bg-indigo-950/60 border border-indigo-400/50 rounded-lg px-2.5 py-1.5">&#127769; Unlocks Night Operations &amp; First Vehicle Bay</div>`
        : '';

    const nextCard = document.createElement('article');
    nextCard.className = `bg-[#141b22] border ${nextBorder} rounded-2xl p-3.5 space-y-2.5 shadow-md`;
    nextCard.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-mono-tac uppercase font-extrabold px-2 py-0.5 rounded bg-sky-950/85 text-sky-300 border border-sky-500/55">NEXT TIER &bull; LVL ${nextTier.level}</span>
            <span class="text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-200 border border-slate-700">${nextTier.maxMissions} Active Calls</span>
          </div>
          <h4 class="text-sm font-extrabold text-white leading-tight mt-1">${nextTier.name}</h4>
        </div>
        <span class="text-[11px] font-mono-tac font-bold px-2 py-0.5 rounded bg-[#0f141a] text-emerald-400 border border-slate-700 shrink-0">${formatMoney(nextTier.cost)}</span>
      </div>
      ${highlightBanner}
      <p class="text-xs text-slate-300 leading-relaxed">
        <strong class="text-white">Unlocks:</strong> ${nextTier.unlocksText}
      </p>
      ${buttonHtml}
    `;
    listEl.appendChild(nextCard);
  }

  // Render Purchasable Field Gear & Vehicles
  const equipEl = document.getElementById('upgrades-equipment-list');
  if (!equipEl) return;
  equipEl.innerHTML = '';

  const freeBays = Math.max(0, bays - usedBays);

  EQUIPMENT_CATALOG.forEach((item) => {
    if (item.category === 'gear' && item.maxLevel) {
      const curLvl = getGearLevel(item.id);
      const maxLvl = item.maxLevel || 4;
      const isMax = curLvl >= maxLvl;
      const curStats = getFieldGearStats(item.id, curLvl);
      const nextUpg = getNextFieldGearUpgrade(item.id, curLvl);
      const canAfford = nextUpg ? state.commanderState.money >= nextUpg.cost : false;

      const cardBorder = isMax
        ? 'border-emerald-500/70'
        : canAfford
          ? 'border-amber-500/60'
          : curLvl >= 1
            ? 'border-amber-700/45'
            : 'border-slate-800';

      const levelPillHtml = isMax
        ? `<span class="text-[9px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-950/90 text-emerald-300 border border-emerald-400/75 shrink-0">MAX</span>`
        : `<span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-800/90 text-amber-300 border border-amber-600/50 shrink-0">Level ${curLvl}/${maxLvl}</span>`;

      const priceBadge = isMax
        ? `<span class="text-[10px] font-mono-tac font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-500/60 shrink-0">Lv.${maxLvl} MAX</span>`
        : `<span class="text-[11px] font-mono-tac font-bold px-2 py-0.5 rounded bg-[#0f141a] text-emerald-400 border border-slate-700 shrink-0">${formatMoney(nextUpg.cost)}</span>`;

      const currentBenefitHtml = curLvl >= 1
        ? `<div class="text-[11px] font-mono-tac font-bold text-emerald-300">Active (Lv.${curLvl}): ${curStats.summary}</div>`
        : `<div class="text-[11px] font-mono-tac text-slate-400">Active: No active bonus yet</div>`;

      const nextBenefitHtml = !isMax && nextUpg
        ? `<div class="text-[10px] font-mono-tac text-sky-300 bg-[#0f141a] border border-slate-800 rounded-lg px-2.5 py-1.5"><span class="uppercase text-slate-400 font-bold">Next (Lv.${nextUpg.level}):</span> ${nextUpg.summary}</div>`
        : '';

      let btnHtml = '';
      if (isMax) {
        btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider text-emerald-400">Max Level Reached &#10003;</button>`;
      } else if (!canAfford) {
        const needed = nextUpg.cost - state.commanderState.money;
        btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Need ${formatMoney(needed)} More</button>`;
      } else {
        btnHtml = `<button type="button" data-buy-equip="${item.id}" class="btn-primary w-full py-2.5 rounded-xl text-xs uppercase tracking-wider">Upgrade Lv.${nextUpg.level} &mdash; ${formatMoney(nextUpg.cost)}</button>`;
      }

      const card = document.createElement('article');
      card.className = `bg-[#141b22] border ${cardBorder} rounded-2xl p-3.5 space-y-2`;
      card.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-[10px] font-mono-tac uppercase text-amber-400/90 font-bold">Field Gear &bull; No Bay</span>
              ${levelPillHtml}
            </div>
            <h4 class="text-sm font-extrabold text-white leading-tight mt-0.5">${item.icon || ''} ${item.name}</h4>
          </div>
          ${priceBadge}
        </div>
        ${currentBenefitHtml}
        ${nextBenefitHtml}
        <p class="text-xs text-slate-400 leading-relaxed">${item.description}</p>
        ${btnHtml}
      `;
      equipEl.appendChild(card);
      return;
    }

    // Single-tier Vehicle cards (untouched)
    const owned = hasEquipment(item.id);
    const canAfford = state.commanderState.money >= item.cost;
    const needsBay = item.usesBay && freeBays <= 0;

    let cardBorder = 'border-slate-800';
    let priceBadge = `<span class="text-[11px] font-mono-tac font-bold px-2 py-0.5 rounded bg-[#0f141a] text-emerald-400 border border-slate-700 shrink-0">${formatMoney(item.cost)}</span>`;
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
      btnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider">Need ${formatMoney(needed)} More</button>`;
    } else {
      cardBorder = 'border-amber-500/60';
      btnHtml = `<button type="button" data-buy-equip="${item.id}" class="btn-primary w-full py-2.5 rounded-xl text-xs uppercase tracking-wider">Buy ${item.name} &mdash; ${formatMoney(item.cost)}</button>`;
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
 * Purchases the next level of a 4-tier Field Gear item OR a single-tier Vehicle,
 * enforcing funds, max level, and Vehicle Bay capacity.
 */
export function purchaseEquipment(itemId) {
  if (!state.commanderState) return;
  const item = EQUIPMENT_CATALOG.find((e) => e.id === itemId);
  if (!item) return;

  if (!state.commanderState.equipment || typeof state.commanderState.equipment !== 'object') {
    state.commanderState.equipment = {
      atvs: [],
      drones: [],
      trucks: [],
      gear: [],
      gearLevels: { vhf_radios: 0, trauma_med_kits: 0, headlamps: 0, climbing_rig: 0 }
    };
  }

  if (item.category === 'gear' && item.maxLevel) {
    const curLvl = getGearLevel(item.id);
    const nextUpg = getNextFieldGearUpgrade(item.id, curLvl);
    if (!nextUpg) {
      showToast(`${item.name} is already at MAX level.`);
      return;
    }
    if (state.commanderState.money < nextUpg.cost) {
      showToast(`Insufficient funds (${formatMoney(nextUpg.cost)} required).`);
      return;
    }
    if (!state.commanderState.equipment.gearLevels || typeof state.commanderState.equipment.gearLevels !== 'object') {
      state.commanderState.equipment.gearLevels = {};
    }
    if (!Array.isArray(state.commanderState.equipment.gear)) {
      state.commanderState.equipment.gear = [];
    }

    state.commanderState.money -= nextUpg.cost;
    state.commanderState.equipment.gearLevels[item.id] = nextUpg.level;
    if (!state.commanderState.equipment.gear.includes(item.id)) {
      state.commanderState.equipment.gear.push(item.id);
    }

    saveGame(false);
    renderUpgradesScreen();
    renderHqHub();
    showToast(
      nextUpg.level >= item.maxLevel
        ? `MAXED ${item.name} (Lv.${nextUpg.level})!`
        : `Upgraded ${item.name} to Lv.${nextUpg.level}!`,
      'emerald'
    );
    return;
  }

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
    showToast(`Insufficient funds (${formatMoney(item.cost)} required).`);
    return;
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
  const currentLevel = getStationLevel();
  if (targetLevel !== currentLevel + 1) return;

  const tier = HQ_TIERS.find((t) => t.level === targetLevel);
  if (!tier) return;

  if (state.commanderState.money < tier.cost) {
    showToast(`Insufficient funds (${formatMoney(tier.cost)} required).`);
    return;
  }

  state.commanderState.money -= tier.cost;
  state.commanderState.station.level = tier.level;
  state.commanderState.station.name = tier.name;
  state.commanderState.station.maxVolunteers = tier.maxVolunteers;
  state.commanderState.station.vehicleBays = tier.vehicleBays;
  state.commanderState.station.intelBonus = tier.intelBonus;
  state.commanderState.rank = getCommanderRank(tier.level).title;
  if (!Array.isArray(state.commanderState.station.upgrades)) {
    state.commanderState.station.upgrades = [];
  }
  if (!state.commanderState.station.upgrades.includes(tier.name)) {
    state.commanderState.station.upgrades.push(tier.name);
  }

  // Level 0 -> Level 1 unlocks Medium & High calls immediately on Dispatch; higher tiers top up new slots
  let addedCalls = 0;
  if (currentLevel === 0 && tier.level === 1) {
    populateDispatchBoard();
  } else {
    addedCalls = topUpDispatchBoard();
  }

  saveGame(false);
  renderUpgradesScreen();
  renderHqHub();
  if (currentLevel === 0 && tier.level === 1) {
    showToast(`Upgraded to ${tier.name}! Medium & High difficulty calls unlocked!`, 'emerald');
  } else {
    showToast(
      addedCalls > 0
        ? `Upgraded HQ to ${tier.name}! (+${addedCalls} Dispatch slot${addedCalls === 1 ? '' : 's'} unlocked)`
        : `Upgraded HQ to ${tier.name}!`
    );
  }
}

/**
 * Renders the HQ County Services screen in 2 clean steps:
 * - Step 1 (selectedHqAgencyId === null): 4 clickable agency pills with unlock progress & chevron.
 * - Step 2 (selectedHqAgencyId !== null): Focused 3-tier detail view with "← All Agencies" back button.
 */
export function renderAgenciesScreen() {
  const cmd = state.commanderState;
  if (!cmd) return;

  const currentInf = Number(cmd.influence) || 0;
  const peakInf = getEffectivePeakInfluence(cmd);

  const infEl = document.getElementById('agencies-influence');
  if (infEl) infEl.textContent = currentInf;
  const peakEl = document.getElementById('agencies-peak-influence');
  if (peakEl) peakEl.textContent = peakInf;

  const listEl = document.getElementById('agencies-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  const selectedAgency = state.selectedHqAgencyId ? getAgencyById(state.selectedHqAgencyId) : null;

  // STEP 2: Focused 3-Tier Detail View
  if (selectedAgency) {
    const unlockedCnt = getUnlockedTierCount(cmd, selectedAgency);
    const backRow = document.createElement('div');
    backRow.className = 'flex items-center justify-between gap-2';
    backRow.innerHTML = `
      <button type="button" data-hq-agency-back="true" class="inline-flex items-center gap-1.5 text-xs font-mono-tac font-bold text-slate-200 hover:text-white px-3 py-1.5 rounded-xl bg-slate-800/90 border border-slate-700 active:scale-95">
        &larr; All Agencies
      </button>
      <span class="text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md border ${
        unlockedCnt >= 3
          ? 'bg-emerald-950/80 text-emerald-300 border-emerald-600/60'
          : unlockedCnt > 0
            ? 'bg-amber-950/75 text-amber-300 border-amber-600/60'
            : 'bg-slate-800 text-slate-400 border-slate-700'
      }">${unlockedCnt}/3 Unlocked</span>
    `;
    listEl.appendChild(backRow);

    const headerCard = document.createElement('div');
    headerCard.className = 'bg-[#19212a] border border-slate-700/90 rounded-2xl p-3.5 flex items-center gap-3 shadow-md';
    headerCard.innerHTML = `
      <div class="w-10 h-10 rounded-xl bg-[#0f141a] border border-slate-700/80 flex items-center justify-center text-xl shrink-0">${selectedAgency.icon}</div>
      <div class="min-w-0">
        <h3 class="text-sm font-extrabold text-white leading-tight">${selectedAgency.name}</h3>
        <p class="text-[11px] font-mono-tac text-slate-400 mt-0.5">${selectedAgency.role}</p>
      </div>
    `;
    listEl.appendChild(headerCard);

    selectedAgency.tiers.forEach((tier) => {
      const unlocked = isAgencyTierUnlocked(cmd, tier);
      const pct = Math.min(100, Math.round((peakInf / Math.max(1, tier.unlockInfluence)) * 100));

      const card = document.createElement('article');
      card.className = `bg-[#19212a] border ${
        unlocked ? 'border-emerald-700/70' : 'border-slate-700/80 opacity-90'
      } rounded-2xl p-3.5 space-y-2.5 shadow-md`;
      card.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-[9px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">Tier ${tier.tier}</span>
              <h4 class="text-xs font-extrabold text-white leading-tight">${tier.name}</h4>
            </div>
          </div>
          <span class="text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md border shrink-0 ${
            unlocked
              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-600/60'
              : 'bg-slate-800 text-slate-400 border-slate-700'
          }">
            ${unlocked ? 'UNLOCKED' : `Locked &mdash; ${tier.unlockInfluence} Inf`}
          </span>
        </div>

        <p class="text-xs text-slate-300 leading-relaxed">${tier.description}</p>

        <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/90 text-[10px] font-mono-tac">
          <span class="text-slate-400">Permanent Unlock: <strong class="${unlocked ? 'text-emerald-300' : 'text-slate-200'}">${tier.unlockInfluence} Peak Inf</strong></span>
          <span class="px-2 py-0.5 rounded-md bg-amber-950/75 border border-amber-600/50 text-amber-300 font-bold">Field Cost: ${tier.influenceCost} Inf</span>
        </div>

        ${!unlocked ? `
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10px] font-mono-tac text-slate-400">
              <span>Unlock Progress</span>
              <span class="text-amber-300 font-bold">${peakInf} / ${tier.unlockInfluence} Peak Inf</span>
            </div>
            <div class="h-1.5 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
              <div class="h-full bg-amber-400 rounded-full transition-all" style="width:${pct}%"></div>
            </div>
          </div>
        ` : ''}
      `;
      listEl.appendChild(card);
    });
    return;
  }

  // STEP 1: 4 Clickable Agency Overview Pills
  COUNTY_AGENCIES.forEach((def) => {
    const unlockedCnt = getUnlockedTierCount(cmd, def);
    const nextLocked = getNextLockedTier(cmd, def);
    const pct = nextLocked
      ? Math.min(100, Math.round((peakInf / Math.max(1, nextLocked.unlockInfluence)) * 100))
      : 100;

    let badgeClass = 'bg-slate-800 text-slate-400 border-slate-700';
    let barClass = 'bg-slate-600';
    let borderClass = 'border-slate-700/80 hover:border-slate-500';
    if (unlockedCnt >= 3) {
      badgeClass = 'bg-emerald-950/80 text-emerald-300 border-emerald-600/70';
      barClass = 'bg-emerald-400';
      borderClass = 'border-emerald-700/65 hover:border-emerald-500/80';
    } else if (unlockedCnt > 0) {
      badgeClass = 'bg-amber-950/80 text-amber-300 border-amber-600/60';
      barClass = 'bg-amber-400';
      borderClass = 'border-amber-700/50 hover:border-amber-500/70';
    } else if (peakInf > 0) {
      barClass = 'bg-amber-400/80';
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.hqAgency = def.id;
    btn.className = `w-full text-left bg-[#19212a] border ${borderClass} rounded-2xl p-3.5 space-y-2.5 shadow-md active:scale-[0.99] transition cursor-pointer`;
    btn.innerHTML = `
      <div class="flex items-center justify-between gap-2.5">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-9 h-9 rounded-xl bg-[#0f141a] border border-slate-700/80 flex items-center justify-center text-lg shrink-0">${def.icon}</div>
          <div class="min-w-0">
            <h3 class="text-sm font-extrabold text-white leading-tight truncate">${def.name}</h3>
            <p class="text-[11px] font-mono-tac text-slate-400 truncate mt-0.5">${def.role}</p>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <span class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded-md border ${badgeClass}">
            ${unlockedCnt}/3 Unlocked
          </span>
          <span class="text-slate-400 text-lg font-bold leading-none" aria-hidden="true">&rsaquo;</span>
        </div>
      </div>

      <div class="space-y-1">
        <div class="flex items-center justify-between text-[10px] font-mono-tac">
          <span class="text-slate-400">${nextLocked ? `Next: Tier ${nextLocked.tier} (${nextLocked.name})` : 'All 3 Tiers Permanently Unlocked'}</span>
          <span class="${nextLocked ? 'text-amber-300' : 'text-emerald-300'} font-bold shrink-0 ml-2">${nextLocked ? `${peakInf}/${nextLocked.unlockInfluence} Inf` : 'MAX'}</span>
        </div>
        <div class="h-1.5 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
          <div class="h-full ${barClass} rounded-full transition-all" style="width:${pct}%"></div>
        </div>
      </div>
    `;
    listEl.appendChild(btn);
  });
}

/**
 * Renders the Active Search Request Agency Support Modal in 2 clean steps:
 * - Step 1 (selectedSupportAgencyId === null): 4 clickable agency cards with unlock counts & deployed marker.
 * - Step 2 (selectedSupportAgencyId !== null): Focused 3-tier detail view with "← All Agencies" & Deploy buttons.
 */
export function renderAgencySupportModal() {
  if (!state.missionState || !state.commanderState) return;
  const cmd = state.commanderState;
  const currentInf = Number(cmd.influence) || 0;
  const peakInf = getEffectivePeakInfluence(cmd);
  const used = state.missionState.agencySupportUsed || null;

  const infEl = document.getElementById('agency-support-inf');
  if (infEl) infEl.textContent = `${currentInf} Inf`;

  const bannerEl = document.getElementById('agency-support-status-banner');
  if (bannerEl) {
    if (used) {
      bannerEl.innerHTML = `
        <div class="bg-emerald-950/60 border border-emerald-600/60 rounded-xl px-3 py-2 text-[11px] font-mono-tac">
          <div class="font-extrabold text-emerald-300 uppercase tracking-wide">SUPPORT DEPLOYED: ${used.agencyName} &mdash; ${used.tierName} (-${used.influenceCost} Inf)</div>
          <div class="text-[10px] text-slate-300 mt-0.5">1 callout per mission limit reached.</div>
        </div>
      `;
    } else {
      bannerEl.innerHTML = `
        <div class="bg-amber-950/40 border border-amber-600/45 rounded-xl px-3 py-2 text-[11px] font-mono-tac flex items-center justify-between gap-2">
          <span class="font-bold text-amber-200">1 Support Callout Available This Mission</span>
          <span class="text-[10px] text-slate-400 shrink-0">Peak: ${peakInf} Inf</span>
        </div>
      `;
    }
  }

  const listEl = document.getElementById('agency-support-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  const selectedAgency = state.selectedSupportAgencyId ? getAgencyById(state.selectedSupportAgencyId) : null;

  // STEP 2: Focused 3-Tier Detail View inside Support Modal
  if (selectedAgency) {
    const unlockedCnt = getUnlockedTierCount(cmd, selectedAgency);
    const topRow = document.createElement('div');
    topRow.className = 'flex items-center justify-between gap-2';
    topRow.innerHTML = `
      <button type="button" data-support-agency-back="true" class="inline-flex items-center gap-1.5 text-xs font-mono-tac font-bold text-slate-200 hover:text-white px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 active:scale-95">
        &larr; All Agencies
      </button>
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="text-base shrink-0">${selectedAgency.icon}</span>
        <span class="text-xs font-extrabold text-white truncate">${selectedAgency.name}</span>
        <span class="text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 shrink-0">${unlockedCnt}/3</span>
      </div>
    `;
    listEl.appendChild(topRow);

    selectedAgency.tiers.forEach((tier) => {
      const unlocked = isAgencyTierUnlocked(cmd, tier);
      const isThisDeployed = Boolean(used && used.tierId === tier.id);
      const affordable = currentInf >= tier.influenceCost;

      let borderCls = 'border-slate-800';
      let statusBadge = '';
      let actionBtnHtml = '';

      if (!unlocked) {
        statusBadge = `<span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 shrink-0">Locked</span>`;
        actionBtnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider text-slate-400 opacity-70 cursor-not-allowed">Unlock at ${tier.unlockInfluence} Inf</button>`;
      } else if (used) {
        if (isThisDeployed) {
          borderCls = 'border-emerald-600/75';
          statusBadge = `<span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-600/60 shrink-0">Active &#10003;</span>`;
          actionBtnHtml = `<button type="button" disabled class="w-full py-2 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wider bg-emerald-950/80 border border-emerald-600/60 text-emerald-300 cursor-default">Deployed &#10003;</button>`;
        } else {
          statusBadge = `<span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 shrink-0">Unlocked</span>`;
          actionBtnHtml = `<button type="button" disabled class="btn-secondary w-full py-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wider text-slate-400 opacity-65 cursor-not-allowed">Mission Limit Used</button>`;
        }
      } else if (affordable) {
        borderCls = 'border-amber-500/65';
        statusBadge = `<span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-600/60 shrink-0">Ready</span>`;
        actionBtnHtml = `<button type="button" data-deploy-agency="${selectedAgency.id}" data-deploy-tier="${tier.id}" class="btn-primary w-full py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider">Deploy (-${tier.influenceCost} Inf)</button>`;
      } else {
        borderCls = 'border-rose-800/60';
        statusBadge = `<span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-700/60 shrink-0">Unlocked</span>`;
        actionBtnHtml = `<button type="button" disabled class="w-full py-2 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wider bg-rose-950/50 border border-rose-800/70 text-rose-300 opacity-85 cursor-not-allowed">Need ${tier.influenceCost} Inf</button>`;
      }

      const card = document.createElement('article');
      card.className = `bg-[#11161c] border ${borderCls} rounded-xl p-3 space-y-2 ${!unlocked ? 'opacity-70' : ''}`;
      card.innerHTML = `
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-[9px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">T${tier.tier}</span>
              <h4 class="text-xs font-extrabold text-white leading-tight">${tier.name}</h4>
            </div>
          </div>
          ${statusBadge}
        </div>
        <p class="text-[11px] text-slate-300 leading-snug">${tier.description}</p>
        ${actionBtnHtml}
      `;
      listEl.appendChild(card);
    });
    return;
  }

  // STEP 1: 4 Clickable Agency Overview Cards inside Support Modal
  COUNTY_AGENCIES.forEach((def) => {
    const unlockedCnt = getUnlockedTierCount(cmd, def);
    const isAgencyUsed = Boolean(used && used.agencyId === def.id);
    const hasAffordableTier = !used && def.tiers.some(
      (t) => isAgencyTierUnlocked(cmd, t) && currentInf >= t.influenceCost
    );

    let borderCls = 'border-slate-700/80 hover:border-slate-500';
    let badgeHtml = `<span class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded-md border bg-slate-800 text-slate-400 border-slate-700">${unlockedCnt}/3 Unlocked</span>`;
    if (isAgencyUsed) {
      borderCls = 'border-emerald-600/75 hover:border-emerald-500';
      badgeHtml = `<span class="text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md border bg-emerald-950/85 text-emerald-300 border-emerald-600/70">Deployed &#10003;</span>`;
    } else if (hasAffordableTier) {
      borderCls = 'border-amber-500/60 hover:border-amber-400';
      badgeHtml = `<span class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded-md border bg-amber-950/80 text-amber-300 border-amber-600/60">${unlockedCnt}/3 Unlocked</span>`;
    } else if (unlockedCnt > 0) {
      borderCls = 'border-slate-700 hover:border-slate-500';
      badgeHtml = `<span class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded-md border bg-emerald-950/60 text-emerald-300 border-emerald-700/60">${unlockedCnt}/3 Unlocked</span>`;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.supportAgency = def.id;
    btn.className = `w-full text-left bg-[#11161c] border ${borderCls} rounded-xl p-3 flex items-center justify-between gap-2.5 active:scale-[0.99] transition cursor-pointer`;
    btn.innerHTML = `
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="w-9 h-9 rounded-lg bg-[#0c1117] border border-slate-800 flex items-center justify-center text-lg shrink-0">${def.icon}</div>
        <div class="min-w-0">
          <h4 class="text-xs font-extrabold text-white leading-tight truncate">${def.name}</h4>
          <p class="text-[10px] font-mono-tac text-slate-400 truncate mt-0.5">${isAgencyUsed ? used.tierName : def.role}</p>
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        ${badgeHtml}
        <span class="text-slate-400 text-base font-bold leading-none" aria-hidden="true">&rsaquo;</span>
      </div>
    `;
    listEl.appendChild(btn);
  });
}

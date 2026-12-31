import {
  CONFIG,
  HQ_TIERS,
  EQUIPMENT_CATALOG,
  SPECIALIST_TEMPLATES,
  COUNTY_AGENCIES,
  EVENT_TEMPLATES,
  WEATHER_TYPES,
  isSevereWeather,
  getCommanderRank,
  getEffectivePeakInfluence,
  getStaminaTier,
  generateTownName,
  pick,
  formatMoney
} from './config.js';
import {
  state,
  createNewCommanderState,
  createVolunteer,
  createSpecialistCandidate,
  getMaxDispatchMissions,
  generateIncidentReport,
  populateDispatchBoard,
  topUpDispatchBoard,
  syncPeakInfluence,
  resetTutorialTips,
  saveGame
} from './state.js';
import {
  showScreen,
  showToast,
  refreshStartScreen,
  renderHqHub,
  renderCrewRoster,
  renderUpgradesScreen,
  renderAgenciesScreen,
  renderAgencySupportModal,
  renderDispatchBoard,
  renderSearchScreen,
  renderGameSettingsModal
} from './ui.js';
import {
  stopExecutionLoop,
  createDefaultSupportEffects,
  appendMissionRadioLog,
  generatePullOutTransmission,
  generateWeatherAlert,
  generateSevereWeatherSafetyCheck,
  triggerPatientLocated,
  enqueueRadioAlerts,
  endMission
} from './engine.js';

/* =======================================================
   ISOLATED DEVELOPER PLAYTEST / SANDBOX MENU (DEV_MODE)
   ======================================================= */

function isMissionScreenActive() {
  const searchEl = document.getElementById('screen-search');
  return Boolean(state.missionState && searchEl && !searchEl.classList.contains('hidden'));
}

function ensureCommanderForDev() {
  if (state.commanderState) return state.commanderState;
  const town = state.pendingTownName || generateTownName();
  state.commanderState = createNewCommanderState('Playtester', town, 'easy');
  populateDispatchBoard();
  saveGame(false);
  renderHqHub();
  showScreen('screen-hq');
  return state.commanderState;
}

function syncAgenciesAndRank(cmd, resetPeak = false) {
  if (!cmd) return;
  cmd.rank = getCommanderRank(cmd.station?.level ?? 0).title;
  if (resetPeak) {
    cmd.peakInfluence = Math.max(0, Math.round(Number(cmd.influence) || 0));
  }
  const peakInf = syncPeakInfluence(cmd);
  if (!cmd.agencies || typeof cmd.agencies !== 'object') {
    cmd.agencies = {};
  }
  delete cmd.agencies.nationalGuard;
  COUNTY_AGENCIES.forEach((def) => {
    const tier1Min = def.tiers?.[0]?.unlockInfluence ?? 0;
    cmd.agencies[def.id] = {
      influence: peakInf,
      priority: peakInf >= tier1Min
    };
  });
}

function buildSpecialistRosterMember(tpl) {
  const cand = createSpecialistCandidate(tpl);
  const maxStm = Math.max(5, Math.min(8, cand.maxStamina || 6));
  return {
    id: 'emp-' + Math.random().toString(36).slice(2, 9),
    name: cand.name,
    gender: cand.gender,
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
    maxStamina: maxStm,
    staminaTier: getStaminaTier(maxStm),
    currentStamina: maxStm,
    restMinutesRemaining: 0,
    restType: null,
    restResumeTileId: null,
    stats: { ...cand.stats }
  };
}

function grantEquipmentIds(cmd, ids, gearTargetLevel = 4) {
  if (!cmd.equipment || typeof cmd.equipment !== 'object') {
    cmd.equipment = {
      atvs: [],
      drones: [],
      trucks: [],
      gear: [],
      gearLevels: { vhf_radios: 0, trauma_med_kits: 0, headlamps: 0, climbing_rig: 0 }
    };
  }
  if (!cmd.equipment.gearLevels || typeof cmd.equipment.gearLevels !== 'object') {
    cmd.equipment.gearLevels = { vhf_radios: 0, trauma_med_kits: 0, headlamps: 0, climbing_rig: 0 };
  }
  ids.forEach((id) => {
    const item = EQUIPMENT_CATALOG.find((e) => e.id === id);
    if (!item) return;
    const key = item.storageKey || 'gear';
    if (!Array.isArray(cmd.equipment[key])) cmd.equipment[key] = [];
    if (!cmd.equipment[key].includes(item.id)) {
      cmd.equipment[key].push(item.id);
    }
    if (item.category === 'gear') {
      const targetLvl = Math.max(1, Math.min(item.maxLevel || 4, Math.floor(Number(gearTargetLevel) || 4)));
      cmd.equipment.gearLevels[item.id] = Math.max(cmd.equipment.gearLevels[item.id] || 0, targetLvl);
    }
  });
}

function refreshVisibleGameUI() {
  refreshStartScreen();
  if (!state.commanderState) {
    renderDevDrawerState();
    return;
  }

  const isVisible = (id) => {
    const el = document.getElementById(id);
    return Boolean(el && !el.classList.contains('hidden'));
  };

  if (isVisible('screen-hq')) renderHqHub();
  if (isVisible('screen-dispatch')) renderDispatchBoard();
  if (isVisible('screen-roster')) renderCrewRoster();
  if (isVisible('screen-upgrades')) renderUpgradesScreen();
  if (isVisible('screen-agencies')) renderAgenciesScreen();
  if (isVisible('screen-search') && state.missionState) {
    renderSearchScreen();
    if (isVisible('modal-agency-support')) renderAgencySupportModal();
  }

  renderDevDrawerState();
}

function renderDevDrawerState() {
  const summaryEl = document.getElementById('dev-status-summary');
  const cmd = state.commanderState;
  const missionLive = isMissionScreenActive();

  if (summaryEl) {
    if (!cmd) {
      summaryEl.textContent = 'No active command loaded (Preset buttons auto-start sandbox).';
    } else {
      const diff = cmd.difficulty === 'hard' ? 'HARD' : 'EASY';
      const maxStand = CONFIG.AGENCY_STANDING_MAX ?? 15;
      const moneyStr = formatMoney(cmd.money);
      const lvlVal = Number.isFinite(Number(cmd.station?.level)) ? Number(cmd.station.level) : 0;
      const peakInf = getEffectivePeakInfluence(cmd);
      summaryEl.textContent =
        `HQ Lvl ${lvlVal} • ${moneyStr} • ${cmd.influence} Inf (Peak ${peakInf}) • Stand ${cmd.agencyStanding ?? 3}/${maxStand} • Strikes ${cmd.consecutiveFailures || 0}/4 • ${diff}${missionLive ? ' • IN MISSION' : ''}`;
    }
  }

  const revealBtn = document.getElementById('dev-toggle-reveal');
  if (revealBtn) {
    revealBtn.textContent = state.devRevealPatients ? 'Reveal Patient(s): ON' : 'Reveal Patient(s): OFF';
    revealBtn.className = state.devRevealPatients
      ? 'py-2 px-2.5 rounded-xl text-[10px] font-mono-tac font-extrabold uppercase tracking-wide border bg-fuchsia-950/90 border-fuchsia-400 text-fuchsia-200 active:scale-95 transition col-span-2'
      : 'btn-secondary py-2 px-2.5 rounded-xl text-[10px] font-mono-tac uppercase tracking-wide col-span-2';
  }

  const b2bBtn = document.getElementById('dev-force-b2b');
  if (b2bBtn) {
    b2bBtn.textContent = state.devForceBackToBack
      ? 'Force Back-to-Back (Next Debrief): ON'
      : 'Force Back-to-Back (Next Debrief): OFF';
    b2bBtn.className = state.devForceBackToBack
      ? 'py-2 px-2 rounded-xl text-[10px] font-mono-tac font-extrabold uppercase border bg-amber-950/90 border-amber-400 text-amber-200 active:scale-95 transition col-span-2'
      : 'btn-secondary py-2 px-2 rounded-xl text-[10px] font-mono-tac uppercase text-amber-300 border-amber-500/50 col-span-2';
  }

  const missionSection = document.getElementById('dev-mission-section');
  if (missionSection) {
    missionSection.classList.toggle('opacity-45', !missionLive);
    missionSection.querySelectorAll('button').forEach((btn) => {
      btn.disabled = !missionLive;
    });
  }
}

function openDevDrawer() {
  const menuModal = document.getElementById('modal-menu');
  if (menuModal) menuModal.classList.add('hidden');
  renderDevDrawerState();
  const drawer = document.getElementById('modal-dev-tools');
  if (drawer) drawer.classList.remove('hidden');
}

function closeDevDrawer() {
  const drawer = document.getElementById('modal-dev-tools');
  if (drawer) drawer.classList.add('hidden');
}

function toggleDevDrawer() {
  const drawer = document.getElementById('modal-dev-tools');
  if (!drawer) return;
  if (drawer.classList.contains('hidden')) openDevDrawer();
  else closeDevDrawer();
}

function applyCareerPreset(level) {
  const cmd = ensureCommanderForDev();
  const tier = HQ_TIERS.find((t) => t.level === level) || HQ_TIERS[0];

  cmd.station = {
    name: tier.name,
    level: tier.level,
    maxVolunteers: tier.maxVolunteers,
    vehicleBays: tier.vehicleBays,
    intelBonus: tier.intelBonus,
    upgrades: HQ_TIERS.filter((t) => t.level <= tier.level).map((t) => t.name)
  };
  cmd.firstMissionDone = true;
  cmd.consecutiveFailures = 0;
  cmd.dispatchRefreshedThisCycle = false;

  if (level === 2) {
    cmd.money = 1200;
    cmd.influence = 8;
    cmd.agencyStanding = 5;
    while (cmd.roster.length < 4) {
      cmd.roster.push(createVolunteer('vol-dev-' + Math.random().toString(36).slice(2, 7)));
    }
    if (cmd.roster.length > tier.maxVolunteers) cmd.roster = cmd.roster.slice(0, tier.maxVolunteers);
  } else if (level === 3) {
    cmd.money = 3500;
    cmd.influence = 16;
    cmd.agencyStanding = 8;
    grantEquipmentIds(cmd, ['vhf_radios', 'trauma_med_kits', 'headlamps', 'climbing_rig', 'trail_atv'], 2);
    let specIdx = 0;
    while (cmd.roster.length < tier.maxVolunteers) {
      cmd.roster.push(buildSpecialistRosterMember(SPECIALIST_TEMPLATES[specIdx % SPECIALIST_TEMPLATES.length]));
      specIdx++;
    }
  } else if (level === 4) {
    cmd.money = 10000;
    cmd.influence = 30;
    cmd.agencyStanding = 10;
    cmd.victoryAchieved = false;
    grantEquipmentIds(cmd, EQUIPMENT_CATALOG.map((e) => e.id), 4);
    let specIdx = 0;
    while (cmd.roster.length < tier.maxVolunteers) {
      cmd.roster.push(buildSpecialistRosterMember(SPECIALIST_TEMPLATES[specIdx % SPECIALIST_TEMPLATES.length]));
      specIdx++;
    }
  }

  syncAgenciesAndRank(cmd, true);

  // Regenerate Dispatch Board tailored to preset up to the HQ tier's maxMissions (4, 5, or 6)
  state.dispatchReports = [];
  state.selectedReportId = null;
  const targetCalls = getMaxDispatchMissions();
  if (level === 4) {
    const regional6x6 = EVENT_TEMPLATES.filter((t) => t.isRegional && t.gridSize === 6);
    const regTpl = regional6x6.length > 0 ? pick(regional6x6) : null;
    state.dispatchReports.push(generateIncidentReport(regTpl, state.dispatchReports, { forceNight: true }));
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports, { forceNight: true }));
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports, { forceDay: true }));
  } else {
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports, { forceNight: true }));
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports, { forceDay: true }));
  }
  while (state.dispatchReports.length < targetCalls) {
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports));
  }

  saveGame(false);
  refreshVisibleGameUI();
  showToast(`DEV Preset applied: Lvl ${level} (${tier.name} • ${targetCalls} Calls).`);
}

function triggerDevWeatherShift() {
  if (!isMissionScreenActive()) return;
  stopExecutionLoop();

  const ms = state.missionState;
  const curWx = ms.currentWeather || WEATHER_TYPES[0];
  const schedule = Array.isArray(ms.weatherSchedule) ? ms.weatherSchedule : [];
  const nextIdx = Number(ms.weatherShiftIndex) || 0;

  let nextWx = null;
  if (nextIdx < schedule.length) {
    const shift = schedule[nextIdx];
    nextWx = shift.weather || WEATHER_TYPES.find((w) => w.id === shift.weatherKey) || null;
    ms.weatherShiftIndex = nextIdx + 1;
  }
  if (!nextWx || nextWx.id === curWx.id) {
    const pool = WEATHER_TYPES.filter((w) => w.id !== curWx.id);
    nextWx = pick(pool.length ? pool : WEATHER_TYPES);
  }

  ms.currentWeather = nextWx;
  ms.weatherShifted = true;
  if (!Array.isArray(ms.weatherHistory)) {
    ms.weatherHistory = [curWx.id, nextWx.id];
  } else {
    ms.weatherHistory.push(nextWx.id);
  }

  const upcomingShift = schedule[ms.weatherShiftIndex] || null;
  ms.forecastWeather = upcomingShift
    ? (upcomingShift.weather || WEATHER_TYPES.find((w) => w.id === upcomingShift.weatherKey) || null)
    : null;
  ms.weatherShiftMinute = upcomingShift ? upcomingShift.minute : null;

  if (ms.telemetry) {
    ms.telemetry.weatherEnd = nextWx.name;
    if (!Array.isArray(ms.telemetry.weatherHistory)) {
      ms.telemetry.weatherHistory = [ms.telemetry.weatherStart || curWx.name];
    }
    ms.telemetry.weatherHistory.push(nextWx.name);
  }

  const logMsg = `WEATHER SHIFT: ${nextWx.name} moved in (${nextWx.effectText}).`;
  appendMissionRadioLog(logMsg);
  const wxAlert = generateWeatherAlert(nextWx, ms.report?.location);
  const queued = [wxAlert];
  if (isSevereWeather(nextWx) && !ms.severeWeatherOfferShown && !(Number(ms.severeWeatherStayBonus) > 0)) {
    const safety = generateSevereWeatherSafetyCheck();
    if (safety) queued.push(safety);
  }

  closeDevDrawer();
  renderSearchScreen();
  enqueueRadioAlerts(queued);
}

function triggerDevHeavyStorm() {
  if (!isMissionScreenActive()) return;
  stopExecutionLoop();

  const ms = state.missionState;
  const curWx = ms.currentWeather || WEATHER_TYPES[0];
  const stormWx = WEATHER_TYPES.find((w) => isSevereWeather(w)) || WEATHER_TYPES[WEATHER_TYPES.length - 1];
  const alreadyResolved = Boolean(ms.severeWeatherOfferShown || (Number(ms.severeWeatherStayBonus) || 0) > 0);
  ms.currentWeather = stormWx;
  ms.weatherShifted = true;
  if (!Array.isArray(ms.weatherHistory)) {
    ms.weatherHistory = [curWx.id, stormWx.id];
  } else if (ms.weatherHistory[ms.weatherHistory.length - 1] !== stormWx.id) {
    ms.weatherHistory.push(stormWx.id);
  }
  if (ms.telemetry) {
    ms.telemetry.weatherEnd = stormWx.name;
    if (!Array.isArray(ms.telemetry.weatherHistory)) {
      ms.telemetry.weatherHistory = [ms.telemetry.weatherStart || curWx.name];
    }
    if (ms.telemetry.weatherHistory[ms.telemetry.weatherHistory.length - 1] !== stormWx.name) {
      ms.telemetry.weatherHistory.push(stormWx.name);
    }
  }

  appendMissionRadioLog(`DEV WEATHER SHIFT: ${stormWx.name} moved in (${stormWx.effectText}).`);
  const queued = [generateWeatherAlert(stormWx, ms.report?.location)];
  const safety = !alreadyResolved ? generateSevereWeatherSafetyCheck() : null;
  if (safety) queued.push(safety);

  closeDevDrawer();
  renderSearchScreen();
  enqueueRadioAlerts(queued);
  if (alreadyResolved || !safety) {
    showToast(`${stormWx.name} active — Severe Weather advisory already resolved this mission.`, 'amber');
  }
}

function triggerDevPullOut(forceType) {
  if (!isMissionScreenActive() || !state.commanderState) return;
  const activePool = state.commanderState.roster.filter((v) => v.status !== 'injured');
  if (activePool.length === 0) {
    showToast('No active non-injured crew available.');
    return;
  }

  stopExecutionLoop();
  const vol = pick(activePool);
  const targetTile =
    state.missionState.tiles.find((t) => t.id === vol.assignedTileId) ||
    state.missionState.tiles.find((t) => t.id === vol.location) ||
    pick(state.missionState.tiles);

  const res = generatePullOutTransmission(vol, targetTile, Boolean(targetTile.cleared), forceType);
  appendMissionRadioLog(res.logLine);

  closeDevDrawer();
  renderSearchScreen();
  enqueueRadioAlerts([res.alert]);
}

/**
 * Initializes the isolated Developer Playtest / Sandbox Menu.
 * Called ONLY from main.js when DEV_MODE === true.
 */
export function initDevTools() {
  const pillBtn = document.getElementById('btn-dev-pill');
  const menuDevBtn = document.getElementById('btn-menu-dev');
  if (pillBtn) {
    pillBtn.classList.remove('hidden');
    pillBtn.addEventListener('click', openDevDrawer);
  }
  if (menuDevBtn) {
    menuDevBtn.classList.remove('hidden');
    menuDevBtn.addEventListener('click', openDevDrawer);
  }

  const closeBtn = document.getElementById('btn-close-dev-tools');
  if (closeBtn) closeBtn.addEventListener('click', closeDevDrawer);

  // Desktop shortcut: Shift + D toggles the Dev Playtest Drawer
  document.addEventListener('keydown', (e) => {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'D' || e.key === 'd')) {
      e.preventDefault();
      toggleDevDrawer();
    }
  });

  // Section A: 1-Click Career Presets
  document.getElementById('dev-preset-lvl2').addEventListener('click', () => applyCareerPreset(2));
  document.getElementById('dev-preset-lvl3').addEventListener('click', () => applyCareerPreset(3));
  document.getElementById('dev-preset-lvl4').addEventListener('click', () => applyCareerPreset(4));

  // Section B: Resources, Standing & Dispatch Controls
  document.getElementById('dev-money-add').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.money = (cmd.money || 0) + 1000;
    saveGame(false);
    refreshVisibleGameUI();
    showToast('DEV: +$1,000 Funds.');
  });
  document.getElementById('dev-money-sub').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.money = (cmd.money || 0) - 500;
    saveGame(false);
    refreshVisibleGameUI();
    showToast('DEV: -$500 Funds.');
  });

  document.getElementById('dev-inf-add').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.influence = (cmd.influence || 0) + 5;
    syncAgenciesAndRank(cmd, false);
    saveGame(false);
    refreshVisibleGameUI();
    showToast(`DEV: +5 Influence (now ${cmd.influence}, Peak ${getEffectivePeakInfluence(cmd)}).`);
  });
  document.getElementById('dev-inf-sub').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.influence = Math.max(0, (cmd.influence || 0) - 5);
    syncAgenciesAndRank(cmd, false);
    saveGame(false);
    refreshVisibleGameUI();
    showToast(`DEV: -5 Influence (now ${cmd.influence}, Peak ${getEffectivePeakInfluence(cmd)}).`);
  });

  const setStanding = (val) => {
    const cmd = ensureCommanderForDev();
    const maxStand = CONFIG.AGENCY_STANDING_MAX ?? 15;
    cmd.agencyStanding = Math.max(0, Math.min(maxStand, val));
    saveGame(false);
    refreshVisibleGameUI();
    showToast(`DEV: Agency Standing set to ${cmd.agencyStanding}/${maxStand}.`);
  };
  document.getElementById('dev-stand-set1').addEventListener('click', () => setStanding(1));
  document.getElementById('dev-stand-set8').addEventListener('click', () => setStanding(8));
  document.getElementById('dev-stand-set10').addEventListener('click', () => setStanding(10));
  document.getElementById('dev-stand-set14').addEventListener('click', () => setStanding(14));
  document.getElementById('dev-stand-set15').addEventListener('click', () => setStanding(15));
  document.getElementById('dev-stand-sub').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    setStanding((cmd.agencyStanding ?? 3) - 1);
  });
  document.getElementById('dev-stand-add').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    setStanding((cmd.agencyStanding ?? 3) + 1);
  });

  document.getElementById('dev-strike-add').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.consecutiveFailures = Math.min(CONFIG.MAX_CONSECUTIVE_FAILURES || 4, (cmd.consecutiveFailures || 0) + 1);
    saveGame(false);
    refreshVisibleGameUI();
    showToast(`DEV: Strikes set to ${cmd.consecutiveFailures}/4.`);
  });
  document.getElementById('dev-strike-reset').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.consecutiveFailures = 0;
    saveGame(false);
    refreshVisibleGameUI();
    showToast('DEV: Strikes reset to 0/4.');
  });

  document.getElementById('dev-dispatch-night').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.firstMissionDone = true;
    const targetCalls = getMaxDispatchMissions();
    state.dispatchReports = [];
    state.selectedReportId = null;
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports, { forceNight: true }));
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports, { forceNight: true }));
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports, { forceDay: true }));
    while (state.dispatchReports.length < targetCalls) {
      state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports, { forceNight: true }));
    }
    saveGame(false);
    refreshVisibleGameUI();
    showToast(`DEV: Spawned Night Ops (${targetCalls} calls) onto World Map.`);
  });

  document.getElementById('dev-dispatch-regional').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.firstMissionDone = true;
    const targetCalls = getMaxDispatchMissions();
    const sixBySix = EVENT_TEMPLATES.filter((t) => t.isRegional && t.gridSize === 6);
    const tpl1 = sixBySix[0] || EVENT_TEMPLATES.find((t) => t.isRegional);
    const tpl2 = sixBySix[1] || tpl1;
    state.dispatchReports = [];
    state.selectedReportId = null;
    state.dispatchReports.push(generateIncidentReport(tpl1, state.dispatchReports, { forceDay: true }));
    state.dispatchReports.push(generateIncidentReport(tpl2, state.dispatchReports, { forceNight: true }));
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports, { forceDay: true }));
    while (state.dispatchReports.length < targetCalls) {
      state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports));
    }
    saveGame(false);
    refreshVisibleGameUI();
    showToast(`DEV: Spawned 6x6 Regional Multi-Casualty (${targetCalls} calls).`);
  });

  document.getElementById('dev-dispatch-storm').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.firstMissionDone = true;
    topUpDispatchBoard();
    const stormWx = WEATHER_TYPES.find((w) => isSevereWeather(w)) || WEATHER_TYPES[WEATHER_TYPES.length - 1];
    const nonStormReports = state.dispatchReports.filter((r) => r && !isSevereWeather(r.initialWeather || r.currentWeather));
    let target = null;
    if (nonStormReports.length > 1) {
      target = nonStormReports[0];
    } else if (state.dispatchReports.length === 0) {
      target = generateIncidentReport(null, state.dispatchReports, { forceWeatherId: stormWx.id });
      state.dispatchReports.push(target);
      topUpDispatchBoard();
    } else if (nonStormReports.length === 1 && state.dispatchReports.length === 1) {
      target = nonStormReports[0];
    } else {
      // Already has >=1 storm call and only 1 non-storm alternative left — keep the alternative safe
      target = state.dispatchReports.find((r) => r && isSevereWeather(r.initialWeather || r.currentWeather)) || state.dispatchReports[0];
    }
    if (target) {
      target.currentWeather = stormWx;
      target.initialWeather = stormWx.id;
      const fcPool = WEATHER_TYPES.filter((w) => w.id !== stormWx.id);
      if (!target.forecastWeather || target.forecastWeather.id === stormWx.id) {
        target.forecastWeather = pick(fcPool.length ? fcPool : WEATHER_TYPES);
      }
      state.selectedReportId = null;
      saveGame(false);
      refreshVisibleGameUI();
      showToast(`DEV: Heavy Storm active on "${target.type}" (${target.location}).`);
    }
  });

  document.getElementById('dev-dispatch-refresh').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    cmd.dispatchRefreshedThisCycle = false;
    saveGame(false);
    refreshVisibleGameUI();
    showToast('DEV: Dispatch refresh unlocked for this cycle.');
  });

  document.getElementById('dev-unlock-all-gear').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    grantEquipmentIds(cmd, EQUIPMENT_CATALOG.map((e) => e.id), 4);
    saveGame(false);
    refreshVisibleGameUI();
    showToast('DEV: Maxed all Field Gear (Lv.4) & Vehicles.');
  });

  document.getElementById('dev-toggle-difficulty').addEventListener('click', () => {
    const cmd = ensureCommanderForDev();
    const nextDiff = cmd.difficulty === 'hard' ? 'easy' : 'hard';
    cmd.difficulty = nextDiff;
    cmd.firstFailureGraceUsed = nextDiff === 'hard';
    saveGame(false);
    refreshVisibleGameUI();
    showToast(`DEV: Difficulty switched to ${nextDiff.toUpperCase()}.`);
  });

  document.getElementById('dev-reset-tutorial').addEventListener('click', () => {
    ensureCommanderForDev();
    resetTutorialTips();
    renderGameSettingsModal();
    refreshVisibleGameUI();
    showToast('DEV: Tutorial tips & Welcome Brief reset (enabled).');
  });

  // Section C: Active Mission Shortcuts
  document.getElementById('dev-toggle-reveal').addEventListener('click', () => {
    if (!isMissionScreenActive()) return;
    state.devRevealPatients = !state.devRevealPatients;
    renderSearchScreen();
    renderDevDrawerState();
    showToast(`DEV: Reveal Patient(s) ${state.devRevealPatients ? 'ON' : 'OFF'}.`);
  });

  document.getElementById('dev-instant-th').addEventListener('click', () => {
    if (!isMissionScreenActive() || !state.commanderState) return;
    stopExecutionLoop();
    let moved = 0;
    state.commanderState.roster.forEach((v) => {
      if (v.status === 'assigned' && v.assignedTileId === 'TH') {
        v.location = 'TH';
        v.status = 'ready';
        v.assignedTileId = null;
        v.transitRemaining = 0;
        v.transitTotal = 0;
        v.hqLegHours = 0;
        v.routeWaypoints = [];
        moved++;
      }
    });
    const firstReady = state.commanderState.roster.find((v) => v.status === 'ready');
    state.selectedVolunteerId = firstReady ? firstReady.id : null;
    if (moved > 0) {
      state.missionState.hasTrailheadArrival = true;
      appendMissionRadioLog(`DEV: ${moved} searcher(s) arrived instantly at Trailhead.`);
    }
    renderSearchScreen();
    renderDevDrawerState();
    showToast(moved > 0 ? `DEV: ${moved} crew arrived at Trailhead.` : 'No crew currently mobilizing to TH.');
  });

  document.getElementById('dev-instant-locate').addEventListener('click', () => {
    if (!isMissionScreenActive() || !state.commanderState) return;
    const pat = (state.missionState.patients || []).find((p) => p.status === 'missing');
    if (!pat) {
      showToast('No missing patients remain to locate.');
      return;
    }
    const vol = state.commanderState.roster.find((v) => v.status !== 'injured');
    if (!vol) {
      showToast('No active non-injured searcher available.');
      return;
    }
    const tile = state.missionState.tiles.find((t) => t.id === pat.tileId);
    if (!tile) return;

    stopExecutionLoop();
    state.missionState.hasTrailheadArrival = true;
    const res = triggerPatientLocated(vol, tile, pat);
    if (!res) return;
    appendMissionRadioLog(`DEV: ${res.logLine}`);

    closeDevDrawer();
    renderSearchScreen();
    enqueueRadioAlerts([res.alert]);
  });

  document.getElementById('dev-stamina-drain').addEventListener('click', () => {
    if (!isMissionScreenActive() || !state.commanderState) return;
    state.commanderState.roster.forEach((v) => {
      if (v.status !== 'injured') v.currentStamina = 0.6;
    });
    renderSearchScreen();
    renderDevDrawerState();
    showToast('DEV: Drained active crew stamina to 0.6 (Fatigued).');
  });

  document.getElementById('dev-stamina-full').addEventListener('click', () => {
    if (!isMissionScreenActive() || !state.commanderState) return;
    state.commanderState.roster.forEach((v) => {
      const ms = v.maxStamina || 4;
      v.currentStamina = ms;
    });
    renderSearchScreen();
    renderDevDrawerState();
    showToast('DEV: Restored all crew to full stamina.');
  });

  document.getElementById('dev-trigger-weather').addEventListener('click', triggerDevWeatherShift);
  document.getElementById('dev-trigger-storm').addEventListener('click', triggerDevHeavyStorm);
  document.getElementById('dev-reset-support').addEventListener('click', () => {
    if (!isMissionScreenActive() || !state.missionState) return;
    state.missionState.agencySupportUsed = null;
    state.missionState.activeSupportEffects = createDefaultSupportEffects();
    renderSearchScreen();
    renderAgencySupportModal();
    renderDevDrawerState();
    showToast('DEV: Mission agency support reset (1/1 callout available).');
  });
  document.getElementById('dev-force-b2b').addEventListener('click', () => {
    if (!isMissionScreenActive() || !state.missionState) return;
    state.devForceBackToBack = !state.devForceBackToBack;
    renderDevDrawerState();
    showToast(
      state.devForceBackToBack
        ? 'DEV: Next debrief will trigger Back-to-Back (requires HQ Lvl 4, non-chained mission & ≥1 active crew).'
        : 'DEV: Force Back-to-Back turned OFF.'
    );
  });
  document.getElementById('dev-trigger-pullout-injury').addEventListener('click', () => triggerDevPullOut('injury'));
  document.getElementById('dev-trigger-pullout-funny').addEventListener('click', () => triggerDevPullOut('funny'));

  document.getElementById('dev-instant-win').addEventListener('click', () => {
    if (!isMissionScreenActive()) return;
    (state.missionState.patients || []).forEach((p) => {
      p.status = 'rescued';
      p.carrierIds = [];
      p.extractionRoute = [];
      p.extractionEtaMinutes = 0;
      const t = state.missionState.tiles.find((tile) => tile.id === p.tileId);
      if (t) {
        t.cleared = true;
        t.found = true;
        t.progress = 100;
      }
    });
    closeDevDrawer();
    endMission('full', 'rescued');
  });

  document.getElementById('dev-instant-fail-timer').addEventListener('click', () => {
    if (!isMissionScreenActive()) return;
    state.missionState.minutesRemaining = 0;
    (state.missionState.patients || []).forEach((p) => {
      if (p.status === 'missing') {
        p.minutesRemaining = 0;
        p.status = 'lost';
        p.lossStage = 'search';
      } else if (p.status === 'located' || p.status === 'extracting') {
        p.extractionMinutesRemaining = 0;
        p.status = 'lost';
        p.lossStage = 'extraction';
        p.carrierIds = [];
      }
    });
    closeDevDrawer();
    endMission('fail', 'timeout');
  });

  document.getElementById('dev-instant-fail-sidelined').addEventListener('click', () => {
    if (!isMissionScreenActive() || !state.commanderState) return;
    state.commanderState.roster.forEach((v) => {
      v.status = 'injured';
      v.rtbReason = 'injured';
      v.assignedTileId = null;
      v.location = 'HQ';
    });
    closeDevDrawer();
    endMission('fail', 'injured');
  });
}

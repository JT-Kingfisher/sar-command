import {
  CONFIG,
  SEVERE_WEATHER_POLICY,
  WEATHER_TYPES,
  CARRY_TIERS,
  LITTER_TEAM_BONUSES,
  RADIO_SECTOR_CLEARED_LOGS,
  WEATHER_ATMOSPHERE_CUES,
  TH_INTEL_ODDS_BY_CAP,
  TH_INTEL_STORIES,
  getAgencyById,
  getAgencyTier,
  isAgencyTierUnlocked,
  getMissionDifficultyTier,
  isSevereWeather,
  getStaminaTier,
  getFieldGearStats,
  getCarryTierForCondition,
  randInt,
  pick,
  formatDuration
} from '../config.js';
import {
  state,
  saveGame,
  hasEquipment,
  getGearLevel,
  getMissionPace,
  getWeatherAlertsEnabled,
  getDefaultOperationMode
} from '../state.js';
import {
  generateTerrainMap,
  getEffectiveTransitMinutes,
  getEffectiveVolunteerStats,
  getSearchGainPerMinute,
  getEffectiveHourlyRisk,
  computeRouteStaminaCost,
  getQuadrantSearchStaminaCost,
  findShortestPath,
  findShortestExtractionPath,
  getTeamExtractionStepMinutes,
  getCarryStepStaminaCost,
  getExtractionEntryRisk,
  buildAssignmentPreview,
  buildExtractionPreview,
  isPatientActive,
  getMostUrgentMissingPatient,
  getMostUrgentActivePatient,
  computeAssumedQuadrant
} from '../mapEngine.js';
import {
  showScreen,
  showToast,
  renderSearchScreen,
  pulseIdleCrewCard,
  renderAgencySupportModal
} from '../ui.js';
import {
  registerResumeClockHandler,
  recordUniqueLitterAssist,
  canStartThDuty,
  syncPatientExtractionEta,
  retargetAssistantsForPatient,
  recalculateAllPatientAssumedTiles,
  stampRadioLogLine,
  appendMissionRadioLog,
  clearRadioAlerts,
  enqueueRadioAlerts,
  getBlockingIdleSearchers,
  updateSearchStatus,
  markRealTimerResumed,
  stopExecutionLoop,
  getBuddyPartner,
  isBuddyPaired,
  getBuddyPairMembers,
  isBuddyLead,
  getBuddyTeamLabel,
  getBuddyTeamEffectiveStats,
  syncBuddyPartnerState,
  pickBuddyRiskTarget
} from './shared.js';
import {
  formBuddyTeam
} from './orders.js';
import {
  generateTrailheadReportAlert,
  triggerPatientLocated,
  pickNoRepeat,
  generateClueStory,
  generatePullOutTransmission,
  getTrailheadEntryRisk,
  generateTrailheadPullOutTransmission,
  rollQuadrantEntryRisk,
  generateWeatherAlert,
  generateSevereWeatherSafetyCheck,
  generateArrivalCheckIn
} from './radioAlerts.js';
import {
  endMission
} from './debrief.js';

/* =======================================================
   MISSION SIMULATION LOOP, CLOCK & AGENCY DEPLOYMENT
   ======================================================= */

/**
 * Builds a dynamic 0, 1, or 2-shift weather schedule across the mission's search window
 * (strict maximum of 2 shifts; every consecutive weather state is guaranteed distinct).
 */
function buildWeatherSchedule(initialWeather, previewForecast, searchLimitMinutes) {
  const limit = Math.max(180, Number(searchLimitMinutes) || 600);
  const pickNextWeather = (prevWx, preferred = null) => {
    if (preferred && preferred.id && preferred.id !== prevWx.id) {
      const match = WEATHER_TYPES.find((w) => w.id === preferred.id);
      if (match && match.id !== prevWx.id) return match;
    }
    const pool = WEATHER_TYPES.filter((w) => w.id !== prevWx.id);
    return pick(pool.length > 0 ? pool : WEATHER_TYPES);
  };

  const roll = Math.random();
  // ~15% chance: 0 shifts (weather holds steady all mission)
  if (roll < 0.15) {
    return [];
  }

  const makeSingleShift = () => {
    const minM = Math.max(90, Math.round(limit * 0.15));
    const maxM = Math.min(limit - 45, Math.round(limit * 0.85));
    const shiftMin = maxM >= minM ? randInt(minM, maxM) : Math.max(45, Math.round(limit * 0.5));
    const wx1 = pickNextWeather(initialWeather, previewForecast);
    return [{ minute: shiftMin, weatherKey: wx1.id, weather: wx1 }];
  };

  // ~50% chance: 1 shift anytime between 15% and 85% of search window
  if (roll < 0.65) {
    return makeSingleShift();
  }

  // ~35% chance: 2 shifts (Shift 1 in 15%-50%, Shift 2 in 55%-88%, >= 120m apart; fallback to 1 if too short)
  const s1Min = Math.max(90, Math.round(limit * 0.15));
  const s1Max = Math.round(limit * 0.50);
  const s2Min = Math.round(limit * 0.55);
  const s2Max = Math.min(limit - 45, Math.round(limit * 0.88));

  if (s1Min > s1Max || s2Min > s2Max || (s2Max - s1Min) < 120) {
    return makeSingleShift();
  }

  const m1Cap = Math.min(s1Max, s2Max - 120);
  const m1 = randInt(s1Min, Math.max(s1Min, m1Cap));
  const m2Floor = Math.max(s2Min, m1 + 120);
  if (m2Floor > s2Max) {
    return makeSingleShift();
  }
  const m2 = randInt(m2Floor, s2Max);

  const wx1 = pickNextWeather(initialWeather, previewForecast);
  const wx2 = pickNextWeather(wx1, null);
  return [
    { minute: m1, weatherKey: wx1.id, weather: wx1 },
    { minute: m2, weatherKey: wx2.id, weather: wx2 }
  ];
}

/**
 * Initializes missionState and 2D search quadrant grid from a report.
 * Normal missions start all crew rested at HQ mobilizing to Trailhead;
 * HQ Level 4 Back-to-Back chained missions carry over exact remaining stamina,
 * in-field injury penalties, and sidelined RTB statuses from Mission 1.
 */
export function startMission(report, options = {}) {
  stopExecutionLoop();
  clearRadioAlerts();
  const isChainedMission = Boolean(options.isChainedMission || report?.isBackToBackCallout);
  const crewCarryover = Array.isArray(options.crewCarryover) ? options.crewCarryover : null;
  const carryById = crewCarryover ? new Map(crewCarryover.map((c) => [c.id, c])) : null;

  const size = report.gridSize;
  const tiles = generateTerrainMap(size, report);
  const maxMinutes = report.maxMinutes ?? Math.round((report.maxHours ?? 12) * 60);
  let baseHqTransit = report.hqToTrailheadMinutes ?? Math.round((report.hqToTrailheadHours ?? 1) * 60);
  if (hasEquipment('command_truck')) {
    baseHqTransit = Math.max(10, Math.round(baseHqTransit * 0.65));
  }

  let activeDeployCount = 0;
  let carriedUnavailableCount = 0;
  state.commanderState.roster.forEach((v) => {
    const ms = Number.isFinite(Number(v.maxStamina))
      ? Math.max(3, Math.min(8, Math.round(Number(v.maxStamina))))
      : (v.type === 'employee' ? 6 : 4);
    v.maxStamina = ms;
    v.staminaTier = getStaminaTier(ms);
    v.restMinutesRemaining = 0;
    v.restType = null;
    v.restResumeTileId = null;
    v.restStaminaTarget = null;
    v.restGainPerMin = 0;
    v.transitStaminaCost = 0;
    v.didThIntelDuty = false;
    v.thDutyRemaining = 0;
    v.returningForThDuty = false;
    v.extractingPatientId = null;
    v.assistingPatientId = null;
    v.loggedCarryExhaustion = false;
    v.moveOnly = false;
    v.buddyPartnerId = null;
    v.pendingBuddyTargetId = null;

    const snap = isChainedMission && carryById ? carryById.get(v.id) : null;
    if (snap && snap.isUnavailable) {
      carriedUnavailableCount++;
      v.currentStamina = Math.max(0, Math.min(ms, Number.isFinite(Number(snap.currentStamina)) ? Number(snap.currentStamina) : 0));
      v.injuredInField = Boolean(snap.injuredInField);
      v.rtbReason = snap.rtbReason === 'pulled_out' ? 'pulled_out' : 'injured';
      if (snap.injuryPenalties) v.tempPenalties = { ...snap.injuryPenalties };
      else delete v.tempPenalties;
      v.status = 'injured';
      v.assignedTileId = null;
      v.location = 'HQ';
      v.transitRemaining = 0;
      v.transitTotal = 0;
      v.hqLegHours = 0;
      v.routeWaypoints = [];
      return;
    }

    if (snap) {
      v.currentStamina = Math.max(0, Math.min(ms, Number.isFinite(Number(snap.currentStamina)) ? Number(snap.currentStamina) : ms));
      v.injuredInField = Boolean(snap.injuredInField);
      v.rtbReason = null;
      if (snap.injuryPenalties) v.tempPenalties = { ...snap.injuryPenalties };
      else delete v.tempPenalties;
    } else {
      v.currentStamina = ms;
      v.injuredInField = false;
      v.rtbReason = null;
      delete v.tempPenalties;
    }

    activeDeployCount++;
    const transitMins = getEffectiveTransitMinutes(v, baseHqTransit);
    v.status = 'assigned';
    v.assignedTileId = 'TH';
    v.location = 'HQ';
    v.transitRemaining = transitMins;
    v.transitTotal = transitMins;
    v.hqLegHours = transitMins;
    v.routeWaypoints = ['HQ', 'TH'];
  });
  state.selectedVolunteerId = null;
  state.pendingAssignment = null;
  state.inspectedTileId = null;
  // Initialize mission standing order from saved Game Settings default (mid-mission overrides stay local)
  state.commanderState.standingOrders = getDefaultOperationMode() === 'auto_search' ? 'autosearch' : 'checkin';

  // Build per-mission patients array linked to their assigned grid tiles
  const sourcePatients = Array.isArray(report.patients) && report.patients.length > 0
    ? report.patients
    : [{
        id: 'pat-1',
        name: report.victimName,
        severity: report.severity,
        maxMinutes,
        minutesRemaining: maxMinutes,
        status: 'missing',
        tileId: null
      }];

  const missionPatients = sourcePatients.map((p, idx) => {
    const matchedTile = tiles.find((t) => t.patientId === p.id) || tiles.find((t) => t.hasTarget);
    const pMax = p.maxMinutes ?? maxMinutes;
    const spawnTileId = matchedTile ? matchedTile.id : null;
    return {
      id: p.id,
      name: p.name,
      severity: p.severity,
      colorIndex: idx % 3,
      assumedTileId: null,
      carryTier: getCarryTierForCondition(p.severity),
      maxMinutes: pMax,
      minutesRemaining: pMax,
      status: 'missing',
      tileId: spawnTileId,
      currentTileId: spawnTileId,
      extractionMinutesRemaining: null,
      extractionMinutesTotal: null,
      carrierIds: [],
      extractionRoute: [],
      extractionStepIndex: 0,
      extractionStepProgress: 0,
      extractionEtaMinutes: 0,
      lossStage: null
    };
  });

  const urgentPat = getMostUrgentMissingPatient(missionPatients);
  const initialIntel = Math.max(0, Math.min(10, Number(report.intel) || 0));
  if (initialIntel > 0) {
    missionPatients.forEach((p) => {
      const pTile = tiles.find((t) => t.id === p.tileId) || null;
      p.assumedTileId = pTile ? computeAssumedQuadrant(initialIntel, tiles, null, pTile) : null;
    });
  }
  const initialAssumedTileId = missionPatients.find((p) => p.assumedTileId)?.assumedTileId || null;
  const leadSummary = missionPatients
    .filter((p) => p.assumedTileId)
    .map((p) => missionPatients.length > 1 ? `${p.name.split(' ')[0]}→${p.assumedTileId}` : p.assumedTileId)
    .join(', ');
  const intelLog = initialIntel <= 0 || !initialAssumedTileId
    ? `Intel 0/10: No location lead (?). Search grid to gather clues.`
    : `Intel ${initialIntel}/10: Initial lead points to ${leadSummary}.`;

  const initialWxId = typeof report.initialWeather === 'string'
    ? report.initialWeather
    : report.currentWeather?.id;
  const currentWeather = (initialWxId && WEATHER_TYPES.find((w) => w.id === initialWxId))
    || (isSevereWeather(initialWxId) && WEATHER_TYPES.find((w) => isSevereWeather(w)))
    || (report.currentWeather && WEATHER_TYPES.find((w) => w.id === report.currentWeather.id))
    || pick(WEATHER_TYPES);
  const startsInSevereWeather = isSevereWeather(currentWeather);
  const severeApprovedAtStart = startsInSevereWeather || Boolean(options?.preApprovedSevereWeather);
  const stormPolicy = severeApprovedAtStart
    ? (SEVERE_WEATHER_POLICY[getMissionDifficultyTier(report)] || SEVERE_WEATHER_POLICY.medium)
    : null;
  const initialStormBonus = stormPolicy ? stormPolicy.stayRewardBonus : 0;
  const preApprovedStormLog = stormPolicy
    ? `IC → Agency Admin: Deploying into active ${currentWeather.name} (+${Math.round(stormPolicy.stayRewardBonus * 100)}% storm hazard bonus active).`
    : null;

  const searchLimitMinutes = urgentPat ? urgentPat.maxMinutes : maxMinutes;
  const weatherSchedule = buildWeatherSchedule(currentWeather, report.forecastWeather, searchLimitMinutes);
  const forecastWeather = weatherSchedule.length > 0 ? weatherSchedule[0].weather : null;
  const weatherShiftMinute = weatherSchedule.length > 0 ? weatherSchedule[0].minute : null;
  state.selectedReportId = null;
  state.pendingStormReportId = null;

  const isNight = Boolean(report.isNight);
  const truckNote = hasEquipment('command_truck') ? ' (4WD Truck -35%)' : '';
  const openNightCue = isNight ? pick(WEATHER_ATMOSPHERE_CUES.night) : null;
  const openWxCue = WEATHER_ATMOSPHERE_CUES[currentWeather.id]
    ? pick(WEATHER_ATMOSPHERE_CUES[currentWeather.id])
    : null;
  const hlLvl = getGearLevel('headlamps');
  const hlStats = getFieldGearStats('headlamps', hlLvl);
  const nightLog = isNight
    ? (hlLvl >= 1
        ? `NIGHT OPERATION: Headlamps Lv.${hlLvl} active (-${Math.round(hlStats.nightSearchPenalty * 100)}% Search, +${Math.round(hlStats.nightRiskPenalty * 100)}% Risk, ${hlStats.nightTravelPenalty > 0 ? `+${Math.round(hlStats.nightTravelPenalty * 100)}% Travel` : 'normal travel'}). ${openNightCue || ''}`.trim()
        : `NIGHT OPERATION: Darkness active (-35% Search, +50% Risk, +15% Travel). ${openNightCue || ''}`.trim())
    : null;
  const chainLog = isChainedMission
    ? `BACK-TO-BACK PRIORITY CALLOUT: Rolling immediately with ${activeDeployCount} active crew${carriedUnavailableCount > 0 ? ` (${carriedUnavailableCount} sidelined RTB from prior call)` : ''} — stamina & field injuries carried over; 1 fresh County Support callout authorized.`
    : null;
  const forecastSummaryText = forecastWeather ? forecastWeather.name : 'Holding Steady';
  const openingLogs = [
    ...(chainLog ? [chainLog] : []),
    ...(nightLog ? [nightLog] : []),
    ...(preApprovedStormLog ? [preApprovedStormLog] : []),
    `Weather: ${currentWeather.name} (${currentWeather.effectText})${openWxCue ? ` — ${openWxCue}` : '.'} Forecast: ${forecastSummaryText}.`,
    `Mobilizing crew HQ → Trailhead (${formatDuration(baseHqTransit)}${truckNote}).`,
    ...(missionPatients.length > 1 ? [`REGIONAL MULTI-CASUALTY: ${missionPatients.length} patients require rescue across the ${size}x${size} grid.`] : []),
    intelLog
  ];

  const realNowMs = Date.now();
  state.missionState = {
    report,
    isNight,
    isChainedMission,
    hasTrailheadArrival: false,
    thDutyAttempts: 0,
    recentNarrativeMap: {},
    gridSize: size,
    tiles,
    patients: missionPatients,
    activeTimerMode: 'SEARCH',
    maxMinutes: urgentPat ? urgentPat.maxMinutes : maxMinutes,
    minutesRemaining: urgentPat ? urgentPat.minutesRemaining : maxMinutes,
    minutesElapsed: 0,
    clearedCount: 0,
    mapSeed: Math.floor(Math.random() * 1000000) + 1,
    mapRendered: false,
    searchStatus: 50,
    intel: initialIntel,
    assumedTileId: initialAssumedTileId,
    currentWeather,
    forecastWeather,
    weatherSchedule,
    weatherShiftIndex: 0,
    weatherHistory: [currentWeather.id],
    weatherShiftMinute,
    weatherShifted: false,
    severeWeatherOfferShown: severeApprovedAtStart,
    severeWeatherStayBonus: initialStormBonus,
    agencySupportUsed: null,
    activeSupportEffects: createDefaultSupportEffects(),
    telemetry: {
      intelStart: initialIntel,
      weatherStart: currentWeather.name,
      weatherEnd: currentWeather.name,
      weatherHistory: [currentWeather.name],
      restsTaken: 0,
      pullOutsFunny: 0,
      injuries: 0,
      transitSetbacks: 0,
      influenceOverrides: 0,
      thDutyRolls: [],
      litterAssists: 0,
      countedAssists: [],
      buddyTeamsFormed: 0,
      agenciesCalled: [],
      idleOverridesUsed: 0,
      realStartMs: realNowMs,
      realEndMs: null,
      realTotalMs: 0,
      realPausedMs: 0,
      realPauseStartedAtMs: realNowMs,
      realActiveMs: 0
    },
    fullRadioLog: openingLogs.map((line) => stampRadioLogLine(line, 0)),
    radioLog: openingLogs.slice(-2)
  };

  renderSearchScreen();
  showScreen('screen-search');
}

/**
 * Accepts the pending HQ Level 4 Back-to-Back Priority Callout and launches straight into
 * the chained mission with exact crew stamina, injury penalties, and sidelined RTB statuses.
 */
export function acceptBackToBackCall() {
  if (!state.pendingBackToBack || state.pendingBackToBack.status !== 'pending') return false;
  const { report, crewCarryover } = state.pendingBackToBack;
  state.pendingBackToBack = null;
  const modal = document.getElementById('modal-back-to-back');
  if (modal) modal.classList.add('hidden');
  startMission(report, { isChainedMission: true, crewCarryover });
  showToast('Priority Back-to-Back Callout accepted — squad rolling immediately!', 'amber');
  return true;
}

/**
 * Returns a clean, zeroed mission-wide County Services support effects object.
 */
export function createDefaultSupportEffects() {
  return {
    searchSpeedBonusPct: 0,
    fireRiskReductionPct: 0,
    fireRiskTerrains: [],
    offTrailTravelReductionPct: 0,
    staminaDrainReductionPct: 0,
    carrySlowdownHalved: false
  };
}

/**
 * Safely auto-clears up to `count` uncleared non-patient quadrants, prioritizing unassigned tiles
 * and optional preferred terrain types (e.g., Trail/Meadow for Police T2).
 */
function autoClearEmptyQuadrants(count, preferredTerrains = null) {
  if (!state.missionState || count <= 0) return [];
  const patients = state.missionState.patients || [];
  const missingTileIds = new Set(
    patients.filter((p) => p.status === 'missing').map((p) => p.tileId)
  );
  const emptyUncleared = state.missionState.tiles.filter(
    (t) => !t.cleared && !t.hasTarget && !missingTileIds.has(t.id)
  );
  if (emptyUncleared.length === 0) return [];

  const isAssigned = (t) => state.commanderState.roster.some((v) => v.assignedTileId === t.id);
  const buckets = [];
  if (Array.isArray(preferredTerrains) && preferredTerrains.length > 0) {
    const pref = emptyUncleared.filter((t) => preferredTerrains.includes(t.terrain));
    const other = emptyUncleared.filter((t) => !preferredTerrains.includes(t.terrain));
    buckets.push(
      pref.filter((t) => !isAssigned(t)),
      pref.filter((t) => isAssigned(t)),
      other.filter((t) => !isAssigned(t)),
      other.filter((t) => isAssigned(t))
    );
  } else {
    buckets.push(
      emptyUncleared.filter((t) => !isAssigned(t)),
      emptyUncleared.filter((t) => isAssigned(t))
    );
  }

  const clearedIds = [];
  const pickedSet = new Set();
  for (const bucket of buckets) {
    const pool = bucket.filter((t) => !pickedSet.has(t.id));
    while (clearedIds.length < count && pool.length > 0) {
      const idx = Math.floor(Math.random() * pool.length);
      const tile = pool.splice(idx, 1)[0];
      pickedSet.add(tile.id);
      tile.cleared = true;
      tile.progress = 100;
      state.missionState.clearedCount = (state.missionState.clearedCount || 0) + 1;
      clearedIds.push(tile.id);

      state.commanderState.roster.forEach((v) => {
        if (v.assignedTileId === tile.id) {
          v.status = 'ready';
          v.assignedTileId = null;
          v.transitRemaining = 0;
          v.transitTotal = 0;
          v.transitStaminaCost = 0;
          v.routeWaypoints = [];
        }
      });
    }
    if (clearedIds.length >= count) break;
  }
  return clearedIds;
}

/**
 * Extends Search & Extraction timers for all active patients by `deltaMinutes` and syncs header timer.
 */
function extendActivePatientTimers(deltaMinutes) {
  const patients = state.missionState?.patients || [];
  const missingPatients = patients.filter((p) => p.status === 'missing');
  const extractingPatients = patients.filter((p) => p.status === 'located' || p.status === 'extracting');
  missingPatients.forEach((p) => {
    p.minutesRemaining += deltaMinutes;
    p.maxMinutes += deltaMinutes;
  });
  extractingPatients.forEach((p) => {
    p.extractionMinutesRemaining = (p.extractionMinutesRemaining || 0) + deltaMinutes;
    p.extractionMinutesTotal = (p.extractionMinutesTotal || 0) + deltaMinutes;
  });
  const refreshedUrgent = getMostUrgentActivePatient(patients);
  if (refreshedUrgent) {
    state.missionState.minutesRemaining = refreshedUrgent.remaining;
    state.missionState.maxMinutes = refreshedUrgent.total;
    state.missionState.activeTimerMode = refreshedUrgent.mode;
  } else if (state.missionState) {
    state.missionState.minutesRemaining += deltaMinutes;
    state.missionState.maxMinutes += deltaMinutes;
  }
  return missingPatients.length + extractingPatients.length;
}

/**
 * Deploys an unlocked County Services tier during an active mission.
 * Enforces permanent unlock threshold, in-mission Influence spend, and a hard limit of
 * 1 agency support callout total per mission across all 4 agencies.
 */
export function deployAgencySupport(agencyId, tierId) {
  if (!state.missionState || !state.commanderState) return false;
  const agency = getAgencyById(agencyId);
  const tier = getAgencyTier(agencyId, tierId);
  if (!agency || !tier) return false;

  if (state.missionState.agencySupportUsed) {
    showToast('Mission support limit reached (1 callout total per mission).');
    return false;
  }
  if (!isAgencyTierUnlocked(state.commanderState, tier)) {
    showToast(`Locked — reach ${tier.unlockInfluence} Career Peak Influence to unlock ${tier.name}.`);
    return false;
  }

  const cost = Number(tier.influenceCost) || 0;
  const currentInf = Number(state.commanderState.influence) || 0;
  if (currentInf < cost) {
    showToast(`Insufficient Influence (need ${cost} Inf, have ${currentInf} Inf).`);
    return false;
  }

  // Spend Influence (peakInfluence remains intact so unlocked tiers never re-lock)
  state.commanderState.influence = Math.max(0, currentInf - cost);
  saveGame(false);

  if (!state.missionState.activeSupportEffects || typeof state.missionState.activeSupportEffects !== 'object') {
    state.missionState.activeSupportEffects = createDefaultSupportEffects();
  }
  const eff = state.missionState.activeSupportEffects;

  state.missionState.agencySupportUsed = {
    agencyId: agency.id,
    tierId: tier.id,
    agencyName: agency.name,
    tierName: tier.name,
    influenceCost: cost
  };

  const labelStr = `${agency.name} — ${tier.name} (-${cost} Inf)`;
  if (state.missionState.telemetry) {
    if (!Array.isArray(state.missionState.telemetry.agenciesCalled)) {
      state.missionState.telemetry.agenciesCalled = [];
    }
    state.missionState.telemetry.agenciesCalled.push(labelStr);
  }

  let logMsg = '';
  let missionEndedByAirlift = false;
  const patients = state.missionState.patients || [];

  // ----- COUNTY POLICE -----
  if (tier.id === 'police_t1') {
    state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 2);
    recalculateAllPatientAssumedTiles();
    logMsg = `County Police (${tier.name}, -${cost} Inf): Cell ping & BOLO hit! Intel boosted to ${state.missionState.intel}/10 (Lead: ${state.missionState.assumedTileId || '?'}).`;
  } else if (tier.id === 'police_t2') {
    state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 2);
    const clearedIds = autoClearEmptyQuadrants(1, ['trail', 'meadow']);
    recalculateAllPatientAssumedTiles();
    const clearedNote = clearedIds.length > 0 ? `cleared ${clearedIds.join(', ')}` : 'swept perimeter';
    logMsg = `County Police (${tier.name}, -${cost} Inf): Deputies ${clearedNote} & boosted Intel to ${state.missionState.intel}/10 (Lead: ${state.missionState.assumedTileId || '?'}).`;
  } else if (tier.id === 'police_t3') {
    state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 4);
    eff.searchSpeedBonusPct = 0.15;
    recalculateAllPatientAssumedTiles();
    logMsg = `County Police (${tier.name}, -${cost} Inf): K-9 teams on scent! Intel ${state.missionState.intel}/10 (Lead: ${state.missionState.assumedTileId || '?'}) & +15% Search Speed all terrain.`;

  // ----- COUNTY FIRE -----
  } else if (tier.id === 'fire_t1') {
    eff.fireRiskReductionPct = 0.35;
    eff.fireRiskTerrains = ['fire', 'ridge', 'timber'];
    logMsg = `County Fire (${tier.name}, -${cost} Inf): Safety detail deployed — -35% crew injury risk on Fire, Ridge & Timber quadrants.`;
  } else if (tier.id === 'fire_t2') {
    eff.fireRiskReductionPct = 0.50;
    eff.fireRiskTerrains = ['fire', 'ridge', 'timber'];
    eff.offTrailTravelReductionPct = 0.15;
    logMsg = `County Fire (${tier.name}, -${cost} Inf): Engine crews cutting access — -50% risk on Fire/Ridge/Timber & -15% off-trail travel time.`;
  } else if (tier.id === 'fire_t3') {
    eff.fireRiskReductionPct = 0.65;
    eff.fireRiskTerrains = ['fire', 'ridge', 'timber', 'river', 'cave'];
    eff.staminaDrainReductionPct = 0.25;
    state.commanderState.roster.forEach((v) => {
      if (Number(v.transitStaminaCost) > 0) {
        v.transitStaminaCost = Number(v.transitStaminaCost) * 0.75;
      }
    });
    logMsg = `County Fire (${tier.name}, -${cost} Inf): Heavy rescue deployed — -65% harsh-terrain risk & -25% travel/search stamina drain.`;

  // ----- COUNTY EMS -----
  } else if (tier.id === 'ems_t1') {
    const cnt = extendActivePatientTimers(90);
    const targetDesc = cnt > 1 ? `all ${cnt} active patients` : state.missionState.report.victimName;
    logMsg = `County EMS (${tier.name}, -${cost} Inf): Remote medical relay stabilized ${targetDesc} (+1h 30m Search & Extraction timers).`;
  } else if (tier.id === 'ems_t2') {
    const cnt = extendActivePatientTimers(180);
    let refreshedCrew = 0;
    state.commanderState.roster.forEach((v) => {
      if (v.status !== 'injured') {
        const maxStm = v.maxStamina || 4;
        const curStm = Number.isFinite(Number(v.currentStamina)) ? Number(v.currentStamina) : maxStm;
        v.currentStamina = Math.min(maxStm, curStm + 2);
        refreshedCrew++;
      }
    });
    const targetDesc = cnt > 1 ? `all ${cnt} active patients` : state.missionState.report.victimName;
    logMsg = `County EMS (${tier.name}, -${cost} Inf): Stabilized ${targetDesc} (+3h 00m timers) & restored +2 Stamina to ${refreshedCrew} active crew.`;
  } else if (tier.id === 'ems_t3') {
    const cnt = extendActivePatientTimers(270);
    eff.carrySlowdownHalved = true;
    patients.forEach((p) => {
      if (p.status === 'extracting') {
        syncPatientExtractionEta(p);
      }
    });
    const targetDesc = cnt > 1 ? `all ${cnt} active patients` : state.missionState.report.victimName;
    logMsg = `County EMS (${tier.name}, -${cost} Inf): Flight paramedics stabilized ${targetDesc} (+4h 30m timers) & halved patient carry slowdown (-50%).`;

  // ----- NATIONAL GUARD -----
  } else if (tier.id === 'guard_t1') {
    const clearedIds = autoClearEmptyQuadrants(2);
    const clearedText = clearedIds.length > 0 ? `cleared ${clearedIds.join(', ')}` : 'scanned remaining terrain';
    logMsg = `National Guard (${tier.name}, -${cost} Inf): Recon overflight ${clearedText}!`;
  } else if (tier.id === 'guard_t2') {
    const clearedIds = autoClearEmptyQuadrants(4);
    state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 2);
    recalculateAllPatientAssumedTiles();
    const clearedText = clearedIds.length > 0 ? `cleared ${clearedIds.join(', ')}` : 'scanned remaining terrain';
    logMsg = `National Guard (${tier.name}, -${cost} Inf): FLIR thermal sweep ${clearedText} & boosted Intel to ${state.missionState.intel}/10 (Lead: ${state.missionState.assumedTileId || '?'}).`;
  } else if (tier.id === 'guard_t3') {
    const extractable = patients
      .filter((p) => p.status === 'located' || p.status === 'extracting')
      .sort((a, b) => (a.extractionMinutesRemaining ?? Infinity) - (b.extractionMinutesRemaining ?? Infinity));

    if (extractable.length > 0) {
      const targetPat = extractable[0];
      const airliftTileId = targetPat.currentTileId || targetPat.tileId;
      const airliftTile = state.missionState.tiles.find((t) => t.id === airliftTileId);
      if (airliftTile) airliftTile.hasTarget = false;

      targetPat.status = 'rescued';
      targetPat.currentTileId = 'TH';
      targetPat.assumedTileId = null;
      targetPat.carrierIds = [];
      targetPat.extractionRoute = [];
      targetPat.extractionEtaMinutes = 0;

      state.commanderState.roster.forEach((v) => {
        if (v.extractingPatientId === targetPat.id || v.assistingPatientId === targetPat.id) {
          if (v.status !== 'injured') {
            v.status = 'ready';
            if (v.extractingPatientId === targetPat.id) {
              v.location = airliftTileId;
            }
          }
          v.extractingPatientId = null;
          v.assistingPatientId = null;
          v.assignedTileId = null;
          v.transitRemaining = 0;
          v.transitTotal = 0;
          v.transitStaminaCost = 0;
          v.routeWaypoints = [];
        }
      });

      recalculateAllPatientAssumedTiles();
      const nextUrgent = getMostUrgentActivePatient(patients);
      if (nextUrgent) {
        state.missionState.minutesRemaining = nextUrgent.remaining;
        state.missionState.maxMinutes = nextUrgent.total;
        state.missionState.activeTimerMode = nextUrgent.mode;
      }

      logMsg = `National Guard (${tier.name}, -${cost} Inf): Blackhawk hoist airlifted ${targetPat.name} directly from ${airliftTileId} to Trauma Center — RESCUED!`;
      if (patients.every((p) => p.status === 'rescued' || p.status === 'lost')) {
        missionEndedByAirlift = true;
      }
    } else {
      const clearedIds = autoClearEmptyQuadrants(6);
      state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 3);
      recalculateAllPatientAssumedTiles();
      const clearedText = clearedIds.length > 0 ? `cleared ${clearedIds.join(', ')}` : 'scanned remaining terrain';
      logMsg = `National Guard (${tier.name}, -${cost} Inf): Blackhawk aerial sweep ${clearedText} & boosted Intel to ${state.missionState.intel}/10 (Lead: ${state.missionState.assumedTileId || '?'}).`;
    }
  }

  if (logMsg) {
    appendMissionRadioLog(logMsg);
  }

  if (missionEndedByAirlift) {
    const modal = document.getElementById('modal-agency-support');
    if (modal) modal.classList.add('hidden');
    const rescuedCnt = patients.filter((p) => p.status === 'rescued').length;
    const outcome = rescuedCnt === patients.length ? 'full' : rescuedCnt > 0 ? 'partial' : 'fail';
    endMission(outcome);
    return true;
  }

  if (state.pendingAssignment) {
    const vol = state.commanderState.roster.find((v) => v.id === state.pendingAssignment.volunteerId);
    const tile = state.missionState.tiles.find((t) => t.id === state.pendingAssignment.tileId);
    if (vol && vol.status === 'ready' && tile && !tile.cleared) {
      state.pendingAssignment = buildAssignmentPreview(vol, tile.id);
    } else {
      state.pendingAssignment = null;
    }
  }

  renderSearchScreen();
  renderAgencySupportModal();
  showToast(`${agency.name}: ${tier.name} deployed (-${cost} Inf)!`);
  return true;
}

export function handleTileTap(tileId) {
  if (!state.missionState) return;
  const tile = state.missionState.tiles.find((t) => t.id === tileId);
  if (!tile) return;

  // While clock is running: allow inspecting any sector without interrupting execution
  if (state.executionTimer !== null) {
    state.inspectedTileId = state.inspectedTileId === tileId ? null : tileId;
    renderSearchScreen();
    return;
  }

  // Check if a 'located' or 'extracting' patient is currently on this tile (must check BEFORE tile.cleared!)
  const patHere = (state.missionState.patients || []).find(
    (p) => (p.status === 'located' || p.status === 'extracting') && (p.currentTileId || p.tileId) === tileId
  );
  if (patHere) {
    if (state.executionTimer !== null) {
      state.inspectedTileId = state.inspectedTileId === tileId ? null : tileId;
      renderSearchScreen();
      return;
    }
    if (state.pendingAssignment && state.pendingAssignment.isExtractionOrder && state.pendingAssignment.tileId === tileId) {
      state.pendingAssignment = null;
      state.inspectedTileId = null;
      renderSearchScreen();
      return;
    }
    const selVol = state.commanderState.roster.find(
      (v) => v.id === state.selectedVolunteerId && (v.status === 'ready' || v.status === 'standby')
    );
    const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
    const activeCarriers = Array.isArray(patHere.carrierIds) ? patHere.carrierIds.length : 0;
    const inFlight = state.commanderState.roster.filter(
      (v) => v.status === 'assisting_extract' && v.assistingPatientId === patHere.id
    ).length;
    state.inspectedTileId = tileId;
    if (selVol && !patHere.carrierIds.includes(selVol.id) && (patHere.status === 'located' || activeCarriers + inFlight < maxTeam)) {
      state.pendingAssignment = buildExtractionPreview(selVol, patHere);
    } else {
      state.pendingAssignment = null;
    }
    renderSearchScreen();
    return;
  }

  // Already-cleared sector: allow moving/staging a selected Ready/Standby searcher, or inspect read-only
  if (tile.cleared) {
    const selVol = state.commanderState.roster.find(
      (v) => v.id === state.selectedVolunteerId && (v.status === 'ready' || v.status === 'standby')
    );
    if (selVol && (selVol.location || 'TH') !== tileId) {
      if (state.pendingAssignment && state.pendingAssignment.moveOnly && state.pendingAssignment.tileId === tileId) {
        state.pendingAssignment = null;
        state.inspectedTileId = null;
      } else {
        state.inspectedTileId = tileId;
        state.pendingAssignment = buildAssignmentPreview(selVol, tileId);
      }
      renderSearchScreen();
      return;
    }
    state.pendingAssignment = null;
    state.inspectedTileId = state.inspectedTileId === tileId ? null : tileId;
    renderSearchScreen();
    return;
  }

  // Tapping a sector that already has an assigned searcher opens Sector Info (with quick Unassign option)
  const assignedHere = state.commanderState.roster.find((v) => v.assignedTileId === tileId);
  if (assignedHere) {
    state.pendingAssignment = null;
    state.inspectedTileId = state.inspectedTileId === tileId ? null : tileId;
    renderSearchScreen();
    return;
  }

  // Tapping the already-previewed assignment target closes both preview & inspector
  if (state.pendingAssignment && state.pendingAssignment.tileId === tileId) {
    state.pendingAssignment = null;
    state.inspectedTileId = null;
    renderSearchScreen();
    return;
  }

  // Always update Sector Info to the tapped tile
  const vol = state.commanderState.roster.find(
    (v) => v.id === state.selectedVolunteerId && (v.status === 'ready' || v.status === 'standby')
  );

  if (!vol) {
    // No ready searcher selected: inspect sector cleanly without showing an invalid assignment error
    state.pendingAssignment = null;
    state.inspectedTileId = state.inspectedTileId === tileId ? null : tileId;
    renderSearchScreen();
    return;
  }

  // Ready searcher IS selected: inspect tile AND open integrated Assignment Preview
  state.inspectedTileId = tileId;
  state.selectedVolunteerId = vol.id;
  state.pendingAssignment = buildAssignmentPreview(vol, tileId);
  renderSearchScreen();
}

/**
 * Resolves a single 1-minute tick and returns event flags to pause or end the mission.
 */
export function resolveOneMinute() {
  const assignedVolunteers = state.commanderState.roster.filter((v) => v.status === 'assigned' && v.assignedTileId);
  const restingVolunteers = state.commanderState.roster.filter((v) => v.status === 'resting');
  const returningThVolunteers = state.commanderState.roster.filter((v) => v.status === 'returning_th');
  const thDutyVolunteers = state.commanderState.roster.filter((v) => v.status === 'th_duty');
  const eventLogs = [];
  const radioAlerts = [];
  const patients = state.missionState.patients || [];

  state.missionState.minutesElapsed += CONFIG.MINUTES_PER_TICK;
  updateSearchStatus(-2 / 60);

  let allResolved = false;
  let eventOccurred = false;
  let injuryOccurred = false;

  // Tick each active patient's independent Search or Extraction timer
  patients.forEach((pat) => {
    if (pat.status === 'missing') {
      pat.minutesRemaining = Math.max(0, pat.minutesRemaining - CONFIG.MINUTES_PER_TICK);
      if (pat.minutesRemaining <= 0) {
        pat.status = 'lost';
        pat.lossStage = 'search';
        pat.assumedTileId = null;
        eventOccurred = true;
        const lostTile = state.missionState.tiles.find((t) => t.id === pat.tileId);
        if (lostTile) lostTile.hasTarget = false;
        eventLogs.push(`CRITICAL: ${pat.name} (${pat.severity}) search window expired before being located!`);
      }
      return;
    }
    if (pat.status === 'located' || pat.status === 'extracting') {
      pat.extractionMinutesRemaining = Math.max(0, (pat.extractionMinutesRemaining || 0) - CONFIG.MINUTES_PER_TICK);
      if (pat.extractionMinutesRemaining <= 0) {
        pat.status = 'lost';
        pat.lossStage = 'extraction';
        eventOccurred = true;
        const lostTileId = pat.currentTileId || pat.tileId;
        const lostTile = state.missionState.tiles.find((t) => t.id === lostTileId);
        if (lostTile) lostTile.hasTarget = false;
        // Release any carriers and incoming helpers cleanly back to Ready
        state.commanderState.roster.forEach((v) => {
          if (v.extractingPatientId === pat.id || v.assistingPatientId === pat.id) {
            if (v.status !== 'injured') {
              v.status = 'ready';
              if (v.extractingPatientId === pat.id) v.location = lostTileId;
            }
            v.extractingPatientId = null;
            v.assistingPatientId = null;
            v.assignedTileId = null;
            v.transitRemaining = 0;
            v.transitTotal = 0;
            v.transitStaminaCost = 0;
            v.routeWaypoints = [];
          }
        });
        pat.carrierIds = [];
        pat.extractionRoute = [];
        pat.extractionEtaMinutes = 0;
        eventLogs.push(`CRITICAL: ${pat.name} expired during extraction at ${lostTileId}!`);
      }
    }
  });

  // Procedural weather transitions (0, 1, or 2 dynamic shifts across the mission window)
  const wxSchedule = Array.isArray(state.missionState.weatherSchedule) ? state.missionState.weatherSchedule : [];
  const nextWxIdx = Number(state.missionState.weatherShiftIndex) || 0;
  if (nextWxIdx < wxSchedule.length && state.missionState.minutesElapsed >= wxSchedule[nextWxIdx].minute) {
    const shift = wxSchedule[nextWxIdx];
    const nextWx = shift.weather || WEATHER_TYPES.find((w) => w.id === shift.weatherKey) || WEATHER_TYPES[0];
    state.missionState.currentWeather = nextWx;
    state.missionState.weatherShiftIndex = nextWxIdx + 1;
    state.missionState.weatherShifted = true;
    if (!Array.isArray(state.missionState.weatherHistory)) {
      state.missionState.weatherHistory = [nextWx.id];
    } else {
      state.missionState.weatherHistory.push(nextWx.id);
    }
    const upcomingShift = wxSchedule[state.missionState.weatherShiftIndex] || null;
    state.missionState.forecastWeather = upcomingShift
      ? (upcomingShift.weather || WEATHER_TYPES.find((w) => w.id === upcomingShift.weatherKey) || null)
      : null;
    state.missionState.weatherShiftMinute = upcomingShift ? upcomingShift.minute : null;

    if (state.missionState.telemetry) {
      state.missionState.telemetry.weatherEnd = nextWx.name;
      if (!Array.isArray(state.missionState.telemetry.weatherHistory)) {
        state.missionState.telemetry.weatherHistory = [state.missionState.telemetry.weatherStart || nextWx.name];
      }
      state.missionState.telemetry.weatherHistory.push(nextWx.name);
    }
    const wxCuePool = WEATHER_ATMOSPHERE_CUES[nextWx.id];
    const wxCue = wxCuePool ? pickNoRepeat(wxCuePool, `wx_cue_${nextWx.id}`) : '';
    eventLogs.push(
      `Weather shift: ${nextWx.icon} ${nextWx.name} (${nextWx.effectText})${wxCue ? ` — ${wxCue}` : '.'}`
    );
    if (getWeatherAlertsEnabled()) {
      eventOccurred = true;
      radioAlerts.push(
        generateWeatherAlert(nextWx, state.missionState.report?.location)
      );
    }
    // Always fire Severe Weather Agency Admin Safety Check once per mission (even if Weather Alerts OFF)
    if (
      isSevereWeather(nextWx) &&
      !state.missionState.severeWeatherOfferShown &&
      !(Number(state.missionState.severeWeatherStayBonus) > 0)
    ) {
      const safetyAlert = generateSevereWeatherSafetyCheck();
      if (safetyAlert) {
        eventOccurred = true;
        radioAlerts.push(safetyAlert);
      }
    }
  }

  // Tick resting crew members (20m Quick Rest / 90m Full Rest — lockstepped for Buddy Teams)
  restingVolunteers.forEach((vol) => {
    const maxStm = vol.maxStamina || 4;
    const targetStm = Number.isFinite(Number(vol.restStaminaTarget)) ? Math.min(maxStm, Number(vol.restStaminaTarget)) : maxStm;
    const gainPerMin = Number.isFinite(Number(vol.restGainPerMin)) ? Number(vol.restGainPerMin) : 0;

    vol.restMinutesRemaining = Math.max(0, (vol.restMinutesRemaining || 0) - CONFIG.MINUTES_PER_TICK);
    vol.currentStamina = Math.max(0, Math.min(targetStm, (vol.currentStamina || 0) + gainPerMin));
  });

  restingVolunteers.forEach((vol) => {
    if (!isBuddyLead(vol)) return;
    if (vol.restMinutesRemaining !== 0) return;

    const pairMembers = getBuddyPairMembers(vol);
    const teamLabel = getBuddyTeamLabel(vol);
    const resumeTileId = vol.restResumeTileId;

    pairMembers.forEach((m) => {
      const mMax = m.maxStamina || 4;
      const mTarget = Number.isFinite(Number(m.restStaminaTarget)) ? Math.min(mMax, Number(m.restStaminaTarget)) : mMax;
      m.currentStamina = Math.min(mMax, mTarget);
      m.restMinutesRemaining = 0;
      m.restType = null;
      m.restResumeTileId = null;
      m.restStaminaTarget = null;
      m.restGainPerMin = 0;
    });

    if (resumeTileId) {
      const resumeTile = state.missionState.tiles.find((t) => t.id === resumeTileId);
      if (resumeTile && !resumeTile.cleared) {
        pairMembers.forEach((m) => {
          m.status = 'assigned';
          m.assignedTileId = resumeTile.id;
          m.moveOnly = false;
          m.location = resumeTile.id;
          m.transitRemaining = 0;
          m.transitTotal = 0;
          m.transitStaminaCost = 0;
        });
        const stmSummary = pairMembers.length > 1
          ? 'rested'
          : `STM ${vol.currentStamina.toFixed(1)}/${vol.maxStamina || 4}`;
        eventLogs.push(
          `${teamLabel} finished resting (${stmSummary}) and started searching ${resumeTile.id}.`
        );
        return;
      }
    }

    pairMembers.forEach((m) => {
      m.status = 'ready';
      m.assignedTileId = null;
      m.moveOnly = false;
    });
    eventOccurred = true;
    const stmSummary = pairMembers.length > 1
      ? 'both rested'
      : `STM ${vol.currentStamina.toFixed(1)}/${vol.maxStamina || 4}`;
    eventLogs.push(
      `${teamLabel} finished resting at ${vol.location || 'TH'} (${stmSummary}) — ready for orders.`
    );
  });

  // Tick searchers returning from a quadrant back to the Trailhead (single-tick per Buddy Team)
  returningThVolunteers.forEach((vol) => {
    if (!isBuddyLead(vol)) return;
    const pairMembers = getBuddyPairMembers(vol);
    const teamLabel = getBuddyTeamLabel(vol);
    const totalMins = Math.max(1, vol.transitTotal || 1);
    const routeStmCost = Number.isFinite(Number(vol.transitStaminaCost)) ? Number(vol.transitStaminaCost) : 0.2;
    pairMembers.forEach((m) => {
      m.currentStamina = Math.max(
        0,
        Math.min(m.maxStamina || 4, (m.currentStamina ?? (m.maxStamina || 4)) - (routeStmCost / totalMins))
      );
    });

    vol.transitRemaining = Math.max(0, (vol.transitRemaining || 0) - CONFIG.MINUTES_PER_TICK);
    const elapsedTransit = totalMins - vol.transitRemaining;
    const waypoints = vol.routeWaypoints || [];

    if (vol.transitRemaining === 0) {
      const queuedForDuty = Boolean(vol.returningForThDuty);
      const pendingPartnerId = vol.pendingBuddyTargetId;
      pairMembers.forEach((m) => {
        m.location = 'TH';
        m.assignedTileId = null;
        m.moveOnly = false;
        m.transitRemaining = 0;
        m.transitTotal = 0;
        m.transitStaminaCost = 0;
        m.routeWaypoints = [];
        m.returningForThDuty = false;
        m.pendingBuddyTargetId = null;
      });
      state.missionState.hasTrailheadArrival = true;

      // Very-low Trailhead arrival setback check (0% on Easy starter calls)
      if (Math.random() < getTrailheadEntryRisk(vol)) {
        const victim = pickBuddyRiskTarget(vol);
        injuryOccurred = true;
        eventOccurred = true;
        const thPullOut = generateTrailheadPullOutTransmission(victim, queuedForDuty && canStartThDuty(vol, vol.id));
        eventLogs.push(thPullOut.logLine);
        radioAlerts.push(thPullOut.alert);
        return;
      }

      // Optional Move & Team Up auto link-up at Trailhead
      if (pendingPartnerId && !isBuddyPaired(vol)) {
        vol.status = 'ready';
        if (formBuddyTeam(vol.id, pendingPartnerId, { allowWhileRunning: true, silent: true, suppressLog: true })) {
          eventOccurred = true;
          eventLogs.push(`${getBuddyTeamLabel(vol)} linked up as a Buddy Team at TH.`);
          return;
        }
      }

      // Re-check strict once-per-searcher & 2-attempt per-mission cap upon arrival
      if (queuedForDuty && canStartThDuty(vol, vol.id)) {
        const dutyMins = CONFIG.TH_INTEL_DUTY_MINUTES ?? 30;
        pairMembers.forEach((m) => {
          m.status = 'th_duty';
          m.thDutyRemaining = dutyMins;
        });
        eventLogs.push(`${teamLabel} arrived at Trailhead — beginning ${dutyMins}m witness & register check.`);
      } else {
        pairMembers.forEach((m) => {
          m.status = 'ready';
          m.thDutyRemaining = 0;
        });
        eventOccurred = true;
        eventLogs.push(`${teamLabel} arrived at Trailhead (Ready @ TH).`);
      }
    } else if (waypoints.length > 1) {
      const prevLoc = vol.location;
      const frac = elapsedTransit / totalMins;
      const wpIdx = Math.min(waypoints.length - 1, Math.floor(frac * (waypoints.length - 1)));
      const nextWp = waypoints[wpIdx];
      if (nextWp && nextWp !== 'TH' && nextWp !== prevLoc) {
        vol.location = nextWp;
        syncBuddyPartnerState(vol);
        const enteredTile = state.missionState.tiles.find((t) => t.id === nextWp);
        if (enteredTile && rollQuadrantEntryRisk(vol, enteredTile)) {
          const victim = pickBuddyRiskTarget(vol);
          injuryOccurred = true;
          eventOccurred = true;
          const pullOutRes = generatePullOutTransmission(victim, enteredTile, false, null, {
            mode: 'returning_th',
            assignedTileId: 'TH',
            transitRemaining: vol.transitRemaining,
            transitTotal: vol.transitRemaining,
            routeWaypoints: waypoints.slice(wpIdx),
            transitStaminaCost: computeRouteStaminaCost(waypoints.slice(wpIdx), vol),
            returningForThDuty: Boolean(vol.returningForThDuty)
          });
          eventLogs.push(pullOutRes.logLine);
          radioAlerts.push(pullOutRes.alert);
          return;
        }
      } else {
        syncBuddyPartnerState(vol);
      }
    } else {
      syncBuddyPartnerState(vol);
    }
  });

  // Tick searchers performing 30m Trailhead Duty (1 unit & 1 attempt per Buddy Team)
  thDutyVolunteers.forEach((vol) => {
    if (!isBuddyLead(vol)) return;
    const pairMembers = getBuddyPairMembers(vol);
    const teamLabel = getBuddyTeamLabel(vol);
    vol.thDutyRemaining = Math.max(0, (vol.thDutyRemaining || 0) - CONFIG.MINUTES_PER_TICK);
    syncBuddyPartnerState(vol);
    if (vol.thDutyRemaining === 0) {
      pairMembers.forEach((m) => {
        m.didThIntelDuty = true;
        m.status = 'ready';
        m.location = 'TH';
        m.thDutyRemaining = 0;
      });
      eventOccurred = true;

      const maxAttempts = CONFIG.TH_DUTY_MAX_ATTEMPTS ?? 2;
      if ((state.missionState.thDutyAttempts || 0) >= maxAttempts || (state.missionState.intel || 0) >= 10) {
        eventLogs.push(`${teamLabel} finished at Trailhead (Ready @ TH).`);
        return;
      }

      // Increment attempt counter ONCE per solo or Buddy Team check
      state.missionState.thDutyAttempts = (state.missionState.thDutyAttempts || 0) + 1;

      const rawCap = pairMembers.length > 1
        ? getBuddyTeamEffectiveStats(pairMembers[0], pairMembers[1]).capability
        : (getEffectiveVolunteerStats(vol).capability || 1);
      const effectiveCap = Math.max(1, Math.min(5, Math.round(rawCap)));
      const odds = TH_INTEL_ODDS_BY_CAP[effectiveCap] || TH_INTEL_ODDS_BY_CAP[3];
      const roll = Math.random();
      const outcomeDelta = roll < odds.minus ? -1 : roll < (odds.minus + odds.zero) ? 0 : 1;

      let outcomeKind = 'zero';
      let story = '';

      if (outcomeDelta === 1) {
        state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 1);
        recalculateAllPatientAssumedTiles();
        outcomeKind = 'plus';
        const quad = state.missionState.assumedTileId || '?';
        story = pickNoRepeat(TH_INTEL_STORIES.plus, 'th_intel_plus')({ name: teamLabel, quad });
      } else if (outcomeDelta === -1 && (state.missionState.intel || 0) > 0) {
        state.missionState.intel = Math.max(0, (state.missionState.intel || 0) - 1);
        recalculateAllPatientAssumedTiles();
        outcomeKind = 'minus';
        const quad = state.missionState.assumedTileId || '?';
        story = pickNoRepeat(TH_INTEL_STORIES.minus, 'th_intel_minus')({ name: teamLabel, quad });
      } else {
        outcomeKind = outcomeDelta === -1 ? 'floored_zero' : 'zero';
        const quad = state.missionState.assumedTileId || '?';
        story = pickNoRepeat(TH_INTEL_STORIES.zero, 'th_intel_zero')({ name: teamLabel, quad });
      }

      if (state.missionState.telemetry) {
        if (!Array.isArray(state.missionState.telemetry.thDutyRolls)) {
          state.missionState.telemetry.thDutyRolls = [];
        }
        const rollTag = outcomeKind === 'plus' ? '+1' : outcomeKind === 'minus' ? '-1' : '0';
        state.missionState.telemetry.thDutyRolls.push(rollTag);
      }

      const reportRes = generateTrailheadReportAlert(
        vol,
        outcomeKind,
        state.missionState.intel || 0,
        state.missionState.assumedTileId,
        story
      );
      eventLogs.push(reportRes.logLine);
      radioAlerts.push(reportRes.alert);
    }
  });

  // Tick searchers traveling to assist/intercept a located or extracting patient (Litter Team Assist)
  const assistingVolunteers = state.commanderState.roster.filter((v) => v.status === 'assisting_extract');
  assistingVolunteers.forEach((vol) => {
    if (!isBuddyLead(vol)) return;
    const pairMembers = getBuddyPairMembers(vol);
    const teamLabel = getBuddyTeamLabel(vol);
    const pat = patients.find(
      (p) => p.id === vol.assistingPatientId && (p.status === 'located' || p.status === 'extracting')
    );
    if (!pat) {
      pairMembers.forEach((m) => {
        m.status = 'ready';
        m.assistingPatientId = null;
        m.assignedTileId = null;
        m.transitRemaining = 0;
        m.transitTotal = 0;
        m.transitStaminaCost = 0;
        m.routeWaypoints = [];
      });
      return;
    }

    const patLoc = pat.currentTileId || pat.tileId;
    const totalMins = Math.max(1, vol.transitTotal || 1);
    const routeStmCost = Number.isFinite(Number(vol.transitStaminaCost)) ? Number(vol.transitStaminaCost) : 0.2;
    pairMembers.forEach((m) => {
      m.currentStamina = Math.max(
        0,
        Math.min(m.maxStamina || 4, (m.currentStamina ?? (m.maxStamina || 4)) - (routeStmCost / totalMins))
      );
    });
    vol.transitRemaining = Math.max(0, (vol.transitRemaining || 0) - CONFIG.MINUTES_PER_TICK);
    const elapsedTransit = totalMins - vol.transitRemaining;
    const waypoints = vol.routeWaypoints || [];

    if (vol.transitRemaining === 0 || vol.location === patLoc) {
      pairMembers.forEach((m) => {
        m.location = patLoc;
        m.assistingPatientId = null;
        m.assignedTileId = null;
        m.transitRemaining = 0;
        m.transitTotal = 0;
        m.transitStaminaCost = 0;
        m.routeWaypoints = [];
      });

      const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
      if (pat.status === 'located') {
        const { waypoints: exRoute } = findShortestExtractionPath(patLoc, pat.carryTier);
        pat.status = 'extracting';
        pat.extractionRoute = exRoute.slice();
        pat.extractionStepIndex = 0;
        pat.extractionStepProgress = 0;
        pat.carrierIds = pairMembers.slice(0, maxTeam).map((m) => m.id);
        pairMembers.slice(0, maxTeam).forEach((m) => {
          m.status = 'extracting';
          m.extractingPatientId = pat.id;
          m.assignedTileId = 'TH';
          m.loggedCarryExhaustion = false;
        });
        syncPatientExtractionEta(pat);
        eventOccurred = true;
        eventLogs.push(`${teamLabel} linked up with ${pat.name} at ${patLoc} and began extraction → TH (ETA ${formatDuration(pat.extractionEtaMinutes)}).`);
      } else if ((pat.carrierIds || []).length + pairMembers.length <= maxTeam) {
        pairMembers.forEach((m) => {
          recordUniqueLitterAssist(m.id, pat.id);
          if (!pat.carrierIds.includes(m.id)) pat.carrierIds.push(m.id);
          m.status = 'extracting';
          m.extractingPatientId = pat.id;
          m.assignedTileId = 'TH';
          m.loggedCarryExhaustion = false;
        });
        syncPatientExtractionEta(pat);
        const tb = LITTER_TEAM_BONUSES[pat.carrierIds.length] || LITTER_TEAM_BONUSES[1];
        eventLogs.push(`${teamLabel} joined ${pat.name}'s ${tb.label} at ${patLoc} (new ETA ${formatDuration(pat.extractionEtaMinutes)}).`);
        showToast(`${teamLabel} joined Litter Team (${pat.carrierIds.length}/${maxTeam})!`);
      } else {
        pairMembers.forEach((m) => {
          m.status = 'ready';
        });
        eventOccurred = true;
        eventLogs.push(`${teamLabel} reached ${patLoc}, but ${pat.name}'s Litter Team does not have enough open slots (${pat.carrierIds.length}/${maxTeam}).`);
      }
      return;
    }

    if (waypoints.length > 1) {
      const prevLoc = vol.location;
      const frac = elapsedTransit / totalMins;
      const wpIdx = Math.min(waypoints.length - 1, Math.floor(frac * (waypoints.length - 1)));
      const nextWp = waypoints[wpIdx];
      if (nextWp && nextWp !== prevLoc) {
        vol.location = nextWp;
        syncBuddyPartnerState(vol);
        if (nextWp !== 'TH' && nextWp !== 'HQ') {
          const enteredTile = state.missionState.tiles.find((t) => t.id === nextWp);
          if (enteredTile && rollQuadrantEntryRisk(vol, enteredTile)) {
            const victim = pickBuddyRiskTarget(vol);
            injuryOccurred = true;
            eventOccurred = true;
            const pullOutRes = generatePullOutTransmission(victim, enteredTile, false, null, {
              mode: 'assisting_extract',
              assistingPatientId: pat.id,
              assignedTileId: patLoc,
              transitRemaining: vol.transitRemaining,
              transitTotal: vol.transitRemaining,
              routeWaypoints: waypoints.slice(wpIdx),
              transitStaminaCost: computeRouteStaminaCost(waypoints.slice(wpIdx), vol)
            });
            eventLogs.push(pullOutRes.logLine);
            radioAlerts.push(pullOutRes.alert);
          }
        }
      } else {
        syncBuddyPartnerState(vol);
      }
    } else {
      syncBuddyPartnerState(vol);
    }
  });

  // Tick actively extracting patients (synchronized 1-3 person team step progress toward TH)
  patients.forEach((pat) => {
    if (pat.status !== 'extracting') return;
    const carriers = (pat.carrierIds || [])
      .map((id) => state.commanderState.roster.find((v) => v.id === id && v.status === 'extracting'))
      .filter(Boolean);
    if (carriers.length === 0) {
      pat.status = 'located';
      pat.carrierIds = [];
      pat.extractionRoute = [];
      pat.extractionStepIndex = 0;
      pat.extractionStepProgress = 0;
      pat.extractionEtaMinutes = 0;
      return;
    }
    pat.carrierIds = carriers.map((v) => v.id);

    const route = Array.isArray(pat.extractionRoute) && pat.extractionRoute.length >= 2
      ? pat.extractionRoute
      : findShortestExtractionPath(pat.currentTileId || pat.tileId, pat.carryTier).waypoints;
    pat.extractionRoute = route;
    const stepIdx = Math.max(0, Math.min(route.length - 2, pat.extractionStepIndex || 0));
    const fromId = route[stepIdx];
    const toId = route[stepIdx + 1];
    const stepTile = toId === 'TH'
      ? state.missionState.tiles.find((t) => t.id === fromId)
      : state.missionState.tiles.find((t) => t.id === toId);

    const stepMinutes = getTeamExtractionStepMinutes(carriers, fromId, toId, pat.carryTier);
    const stepGain = CONFIG.MINUTES_PER_TICK / Math.max(1, stepMinutes);
    pat.extractionStepProgress = (pat.extractionStepProgress || 0) + stepGain;

    // Drain scaled carry stamina across every carrier on the team (exact existing math)
    // Log-only radio notice once when a carrying searcher crosses into exhaustion (<= 0)
    const stepStmCost = getCarryStepStaminaCost(stepTile, pat.carryTier, carriers.length);
    const stmPerTick = stepStmCost / Math.max(1, stepMinutes);
    carriers.forEach((v) => {
      const prevStm = v.currentStamina ?? (v.maxStamina || 4);
      const nextStm = Math.max(0, Math.min(v.maxStamina || 4, prevStm - stmPerTick));
      v.currentStamina = nextStm;
      if (nextStm > 0) {
        v.loggedCarryExhaustion = false;
      } else if (prevStm > 0 && !v.loggedCarryExhaustion) {
        v.loggedCarryExhaustion = true;
        eventLogs.push(`${v.name} hit exhaustion during extraction — carry pace slowed.`);
      }
    });

    if (pat.extractionStepProgress >= 1) {
      pat.extractionStepProgress = 0;
      pat.extractionStepIndex = stepIdx + 1;

      if (toId === 'TH') {
        // Patient delivered safely to Trailhead EMS!
        pat.status = 'rescued';
        pat.currentTileId = 'TH';
        pat.carrierIds = [];
        pat.extractionRoute = [];
        pat.extractionEtaMinutes = 0;
        const oldTile = state.missionState.tiles.find((t) => t.id === pat.tileId);
        if (oldTile) oldTile.found = true;
        state.missionState.hasTrailheadArrival = true;
        eventOccurred = true;
        updateSearchStatus(12);

        carriers.forEach((v) => {
          v.status = 'ready';
          v.location = 'TH';
          v.assignedTileId = null;
          v.extractingPatientId = null;
          v.loggedCarryExhaustion = false;
          v.transitRemaining = 0;
          v.transitTotal = 0;
          v.transitStaminaCost = 0;
          v.routeWaypoints = [];
        });
        // Stand down any helpers still en route to this patient
        state.commanderState.roster.forEach((v) => {
          if (v.status === 'assisting_extract' && v.assistingPatientId === pat.id) {
            v.status = 'ready';
            v.assistingPatientId = null;
            v.assignedTileId = null;
            v.transitRemaining = 0;
            v.transitTotal = 0;
            v.transitStaminaCost = 0;
            v.routeWaypoints = [];
          }
        });

        eventLogs.push(`${pat.name} delivered safely to Trailhead EMS!`);
        showToast(`${pat.name} delivered safely to Trailhead EMS!`, 'emerald');
      } else {
        // Entered next grid quadrant along extraction route
        pat.currentTileId = toId;
        carriers.forEach((v) => {
          v.location = toId;
        });
        retargetAssistantsForPatient(pat);
        syncPatientExtractionEta(pat);

        const enteredTile = state.missionState.tiles.find((t) => t.id === toId);
        if (enteredTile && Math.random() < getExtractionEntryRisk(carriers, enteredTile, pat.carryTier)) {
          const victim = pick(carriers);
          injuryOccurred = true;
          eventOccurred = true;
          const pullOutRes = generatePullOutTransmission(victim, enteredTile, Boolean(enteredTile.cleared), null, {
            mode: 'extracting',
            extractingPatientId: pat.id,
            assignedTileId: 'TH',
            transitRemaining: pat.extractionEtaMinutes,
            transitTotal: pat.extractionEtaMinutes,
            routeWaypoints: pat.extractionRoute.slice(pat.extractionStepIndex),
            transitStaminaCost: 0
          });
          eventLogs.push(pullOutRes.logLine);
          radioAlerts.push(pullOutRes.alert);
        }
      }
    } else {
      syncPatientExtractionEta(pat);
    }
  });

  // Tick searchers traveling to a target quadrant / searching
  assignedVolunteers.forEach((vol) => {
    // 1. Mobilizing HQ -> Trailhead
    if (vol.assignedTileId === 'TH') {
      vol.transitRemaining = Math.max(0, vol.transitRemaining - CONFIG.MINUTES_PER_TICK);
      if (vol.transitRemaining === 0) {
        vol.location = 'TH';
        vol.assignedTileId = null;
        vol.moveOnly = false;
        vol.transitTotal = 0;
        vol.hqLegHours = 0;
        vol.routeWaypoints = [];
        state.missionState.hasTrailheadArrival = true;

        // Very-low Trailhead arrival setback check (0% on Easy starter calls)
        if (Math.random() < getTrailheadEntryRisk(vol)) {
          injuryOccurred = true;
          eventOccurred = true;
          const thPullOut = generateTrailheadPullOutTransmission(vol, false);
          eventLogs.push(thPullOut.logLine);
          radioAlerts.push(thPullOut.alert);
        } else {
          vol.status = 'ready';
          eventOccurred = true;
          eventLogs.push(`${vol.name} arrived at Trailhead (ready for orders).`);
        }
      }
      return;
    }

    const tile = state.missionState.tiles.find((t) => t.id === vol.assignedTileId);
    if (!tile) return;

    // Single-tick guard: process paired Buddy Team travel, risk, search, clues & discovery strictly once
    if (!isBuddyLead(vol)) return;
    const pairMembers = getBuddyPairMembers(vol);
    const teamLabel = getBuddyTeamLabel(vol);

    if (tile.cleared && !vol.moveOnly) {
      pairMembers.forEach((m) => {
        m.status = 'ready';
        m.assignedTileId = null;
        m.moveOnly = false;
        m.pendingBuddyTargetId = null;
      });
      eventOccurred = true;
      return;
    }

    // 2. Traveling to target quadrant (drains ~0.2 STM per step; 0.1 on trail/ATV; 0.80x when Buddy paired)
    if (vol.transitRemaining > 0) {
      const totalMins = Math.max(1, vol.transitTotal || 1);
      const routeStmCost = Number.isFinite(Number(vol.transitStaminaCost)) ? Number(vol.transitStaminaCost) : 0.2;
      pairMembers.forEach((m) => {
        m.currentStamina = Math.max(0, Math.min(m.maxStamina || 4, (m.currentStamina ?? (m.maxStamina || 4)) - (routeStmCost / totalMins)));
      });

      vol.transitRemaining = Math.max(0, vol.transitRemaining - CONFIG.MINUTES_PER_TICK);
      const elapsedTransit = totalMins - vol.transitRemaining;
      const waypoints = vol.routeWaypoints || [];
      const prevLoc = vol.location;

      if (vol.transitRemaining === 0) {
        const wasMoveOnly = Boolean(vol.moveOnly);
        const pendingPartnerId = vol.pendingBuddyTargetId;
        pairMembers.forEach((m) => {
          m.location = tile.id;
          m.routeWaypoints = [];
          m.transitStaminaCost = 0;
          m.transitRemaining = 0;
          m.transitTotal = 0;
          m.pendingBuddyTargetId = null;
        });

        // Single quadrant-entry transit risk roll on stepping into destination tile
        if (tile.id !== prevLoc && rollQuadrantEntryRisk(vol, tile)) {
          const victim = pickBuddyRiskTarget(vol);
          injuryOccurred = true;
          eventOccurred = true;
          const pullOutRes = generatePullOutTransmission(victim, tile, Boolean(tile.cleared || wasMoveOnly), null, {
            mode: 'assigned',
            assignedTileId: tile.id,
            moveOnly: wasMoveOnly,
            transitRemaining: 0,
            transitTotal: 0,
            routeWaypoints: [],
            transitStaminaCost: 0,
            returningForThDuty: false
          });
          eventLogs.push(pullOutRes.logLine);
          radioAlerts.push(pullOutRes.alert);
          return;
        }

        // Optional Move & Team Up auto link-up on field quadrant (cleared or uncleared)
        if (pendingPartnerId && !isBuddyPaired(vol)) {
          vol.moveOnly = false;
          vol.status = 'ready';
          vol.assignedTileId = null;
          if (formBuddyTeam(vol.id, pendingPartnerId, { allowWhileRunning: true, silent: true, suppressLog: true })) {
            eventOccurred = true;
            eventLogs.push(`${getBuddyTeamLabel(vol)} linked up as a Buddy Team at ${tile.id}.`);
            return;
          }
          eventOccurred = true;
          eventLogs.push(`${vol.name} arrived at ${tile.id} (ready for orders).`);
          return;
        }

        // Move-only staging to an already-cleared quadrant: arrive Ready without searching or Arrival Check-In
        if (wasMoveOnly || tile.cleared) {
          pairMembers.forEach((m) => {
            m.moveOnly = false;
            m.status = 'ready';
            m.assignedTileId = null;
          });
          eventOccurred = true;
          eventLogs.push(`${teamLabel} arrived and staging at ${tile.id} (ready for orders).`);
          return;
        }

        const fatigueThresh = CONFIG.STAMINA_FATIGUED_THRESHOLD ?? 1.0;
        const allFreshForAuto = pairMembers.every(
          (m) => (m.currentStamina ?? (m.maxStamina || 4)) > fatigueThresh
        );
        const isAutoSearch =
          state.commanderState.standingOrders === 'autosearch' && allFreshForAuto;

        if (isAutoSearch) {
          syncBuddyPartnerState(vol);
          eventLogs.push(`${teamLabel} arrived at ${tile.id} — auto-searching per standing orders.`);
        } else {
          pairMembers.forEach((m) => {
            m.status = 'ready';
            m.assignedTileId = null;
          });
          eventOccurred = true;
          const arrivalRes = generateArrivalCheckIn(vol, tile);
          eventLogs.push(arrivalRes.logLine);
          radioAlerts.push(arrivalRes.alert);
        }
      } else if (waypoints.length > 1) {
        const frac = elapsedTransit / totalMins;
        const wpIdx = Math.min(waypoints.length - 1, Math.floor(frac * (waypoints.length - 1)));
        const nextWp = waypoints[wpIdx];
        if (nextWp && nextWp !== prevLoc) {
          vol.location = nextWp;
          syncBuddyPartnerState(vol);
          if (nextWp !== 'TH' && nextWp !== 'HQ') {
            const enteredTile = state.missionState.tiles.find((t) => t.id === nextWp);
            if (enteredTile && rollQuadrantEntryRisk(vol, enteredTile)) {
              const victim = pickBuddyRiskTarget(vol);
              injuryOccurred = true;
              eventOccurred = true;
              const pullOutRes = generatePullOutTransmission(victim, enteredTile, false, null, {
                mode: 'assigned',
                assignedTileId: tile.id,
                moveOnly: Boolean(vol.moveOnly),
                transitRemaining: vol.transitRemaining,
                transitTotal: vol.transitRemaining,
                routeWaypoints: waypoints.slice(wpIdx),
                transitStaminaCost: computeRouteStaminaCost(waypoints.slice(wpIdx), vol),
                returningForThDuty: false
              });
              eventLogs.push(pullOutRes.logLine);
              radioAlerts.push(pullOutRes.alert);
              return;
            }
          }
        } else {
          syncBuddyPartnerState(vol);
        }
      } else {
        syncBuddyPartnerState(vol);
      }
      return;
    }

    // 3. Actively searching the quadrant (drains ~0.8 STM over 0% -> 100%; 0.80x per partner when Buddy paired)
    pairMembers.forEach((m) => {
      m.location = tile.id;
    });
    const prevProgress = tile.progress;
    const gain = getSearchGainPerMinute(vol, tile);
    tile.progress = Math.min(100, prevProgress + gain);
    const actualGain = Math.max(0, tile.progress - prevProgress);
    const searchStmCost = getQuadrantSearchStaminaCost(tile, vol);
    pairMembers.forEach((m) => {
      m.currentStamina = Math.max(
        0,
        Math.min(m.maxStamina || 4, (m.currentStamina ?? (m.maxStamina || 4)) - (searchStmCost * (actualGain / 100)))
      );
    });

    // Per-minute injury probability derived from effective hourly risk (minimal 5%-12% ceiling when paired)
    const hourlyRisk = getEffectiveHourlyRisk(vol, tile);
    const perMinuteRisk = 1 - Math.pow(1 - hourlyRisk, 1 / 60);
    const gotInjured = Math.random() < perMinuteRisk;

    if (tile.progress >= 100) {
      tile.cleared = true;
      state.missionState.clearedCount += 1;
      updateSearchStatus(8);
      eventOccurred = true;

      const foundPatient = patients.find((p) => p.tileId === tile.id && p.status === 'missing');
      if (foundPatient) {
        const locRes = triggerPatientLocated(vol, tile, foundPatient);
        if (locRes) {
          eventLogs.push(locRes.logLine);
          radioAlerts.push(locRes.alert);
        }
        // Skip simultaneous search-injury roll on discovery tick so PATIENT LOCATED resolves cleanly
        return;
      } else {
        const matchedAssumedPat = patients.find((p) => p.status === 'missing' && p.assumedTileId === tile.id);
        const urgentPat = getMostUrgentMissingPatient(patients);
        const cluePat = matchedAssumedPat || urgentPat;
        const targetTile = cluePat ? state.missionState.tiles.find((t) => t.id === cluePat.tileId) : null;
        if ((matchedAssumedPat || tile.id === state.missionState.assumedTileId) && targetTile) {
          const improved = Math.random() < 0.7;
          const delta = improved ? randInt(1, 2) : -1;
          state.missionState.intel = Math.max(0, Math.min(10, (state.missionState.intel || 0) + delta));
          recalculateAllPatientAssumedTiles(tile.id);
          const patLead = cluePat.assumedTileId || state.missionState.assumedTileId;
          const clueRes = generateClueStory(
            teamLabel,
            tile,
            targetTile,
            state.missionState.intel,
            patLead,
            !improved,
            patients.length > 1 ? cluePat.name : null
          );
          eventLogs.push(clueRes.logLine);
          radioAlerts.push(clueRes.alert);
        } else if ((state.missionState.intel || 0) === 0 && targetTile && Math.random() < 0.4) {
          state.missionState.intel = 1;
          recalculateAllPatientAssumedTiles(tile.id);
          const patLead = cluePat.assumedTileId || state.missionState.assumedTileId;
          const clueRes = generateClueStory(
            teamLabel,
            tile,
            targetTile,
            state.missionState.intel,
            patLead,
            false,
            patients.length > 1 ? cluePat.name : null
          );
          eventLogs.push(clueRes.logLine);
          radioAlerts.push(clueRes.alert);
        } else {
          eventLogs.push(pickNoRepeat(RADIO_SECTOR_CLEARED_LOGS, 'sector_cleared')(tile.id));
        }
      }
    }

    if (gotInjured) {
      const victim = pickBuddyRiskTarget(vol);
      injuryOccurred = true;
      eventOccurred = true;
      const pullOutRes = generatePullOutTransmission(victim, tile, tile.cleared);
      eventLogs.push(pullOutRes.logLine);
      radioAlerts.push(pullOutRes.alert);
    } else if (tile.cleared) {
      pairMembers.forEach((m) => {
        m.status = 'ready';
        m.assignedTileId = null;
        m.moveOnly = false;
      });
    }
  });

  // Sync top-level timer to most urgent active patient (across SEARCH and EXTRACT stages)
  const nextActive = getMostUrgentActivePatient(patients);
  if (nextActive) {
    state.missionState.minutesRemaining = nextActive.remaining;
    state.missionState.maxMinutes = nextActive.total;
    state.missionState.activeTimerMode = nextActive.mode;
    const nextMissing = getMostUrgentMissingPatient(patients);
    if (!nextMissing) {
      state.missionState.assumedTileId = null;
      patients.forEach((p) => { p.assumedTileId = null; });
    } else if (state.missionState.intel > 0 && !state.missionState.assumedTileId) {
      recalculateAllPatientAssumedTiles();
    }
  } else {
    state.missionState.minutesRemaining = 0;
    state.missionState.assumedTileId = null;
    allResolved = true;
  }

  const rescuedCount = patients.filter((p) => p.status === 'rescued').length;
  const anyHealthy = state.commanderState.roster.some((v) => v.status !== 'injured');

  return {
    allResolved,
    rescuedCount,
    totalPatients: patients.length,
    eventOccurred,
    injuryOccurred,
    anyHealthy,
    eventLogs,
    radioAlerts
  };
}

/**
 * Returns the real-time interval (ms) per simulated mission minute based on Mission Pace:
 * - 1x (Default): double the pre-update ms delay (half speed for tactical control)
 * - 2x: exact original v0.5.1 tick speed (CONFIG.TICK_INTERVAL_MS)
 */
function getMissionTickIntervalMs() {
  return getMissionPace() === 2 ? CONFIG.TICK_INTERVAL_MS : CONFIG.TICK_INTERVAL_MS * 2;
}

function runExecutionTick() {
  if (!state.missionState) {
    stopExecutionLoop();
    return;
  }

  const res = resolveOneMinute();

  if (res.eventLogs.length > 0) {
    if (!Array.isArray(state.missionState.fullRadioLog)) {
      state.missionState.fullRadioLog = [];
    }
    const tickElapsed = state.missionState.minutesElapsed || 0;
    state.missionState.fullRadioLog.push(
      ...res.eventLogs.map((line) => stampRadioLogLine(line, tickElapsed))
    );
    state.missionState.radioLog = [...state.missionState.radioLog, ...res.eventLogs].slice(-2);
  }

  const hasRadioAlerts = Array.isArray(res.radioAlerts) && res.radioAlerts.length > 0;
  const shouldPause =
    res.allResolved ||
    !res.anyHealthy ||
    res.eventOccurred ||
    res.injuryOccurred ||
    hasRadioAlerts;

  if (shouldPause) {
    stopExecutionLoop();
    const firstReady = state.commanderState.roster.find((v) => v.status === 'ready');
    state.selectedVolunteerId = firstReady ? (getBuddyPairMembers(firstReady)[0]?.id || firstReady.id) : null;
  }

  renderSearchScreen();

  let endConfig = null;
  if (res.allResolved) {
    if (res.rescuedCount === res.totalPatients) {
      endConfig = { outcome: 'full', reason: 'rescued', delayMs: 450 };
    } else if (res.rescuedCount > 0) {
      endConfig = { outcome: 'partial', reason: 'partial', delayMs: 450 };
    } else {
      endConfig = { outcome: 'fail', reason: 'timeout', delayMs: 0 };
    }
  } else if (!res.anyHealthy) {
    if (res.rescuedCount > 0) {
      endConfig = { outcome: 'partial', reason: 'injured_partial', delayMs: 0 };
    } else {
      endConfig = { outcome: 'fail', reason: 'injured', delayMs: 0 };
    }
  }

  if (hasRadioAlerts) {
    state.holdRequestedInBatch = false;
    // Only defer allResolved mission end; !anyHealthy is re-evaluated after Influence override choices
    if (res.allResolved && endConfig) {
      state.pendingMissionEnd = endConfig;
    }
    enqueueRadioAlerts(res.radioAlerts);
  } else if (endConfig) {
    if (endConfig.delayMs > 0) {
      setTimeout(() => endMission(endConfig.outcome, endConfig.reason), endConfig.delayMs);
    } else {
      endMission(endConfig.outcome, endConfig.reason);
    }
  }
}

/**
 * Updates the active mission clock interval immediately if Mission Pace is changed mid-run.
 */
export function refreshExecutionPace() {
  if (state.executionTimer === null || !state.missionState) return;
  clearInterval(state.executionTimer);
  state.executionTimer = setInterval(runExecutionTick, getMissionTickIntervalMs());
}

/**
 * Starts or pauses the smooth minute-by-minute Execute loop until an event occurs.
 */
export function toggleExecuteMission(options = {}) {
  if (!state.missionState) return;
  if (state.executionTimer === null && (state.activeRadioAlert || state.radioAlertQueue.length > 0)) return;

  if (state.executionTimer !== null) {
    stopExecutionLoop();
    appendMissionRadioLog('Clock paused by Incident Commander.');
    renderSearchScreen();
    return;
  }

  const forceRun = Boolean(options && options.forceRun);
  const blockingIdleNow = getBlockingIdleSearchers();
  if (forceRun && blockingIdleNow.length > 0 && state.missionState?.telemetry) {
    state.missionState.telemetry.idleOverridesUsed = (state.missionState.telemetry.idleOverridesUsed || 0) + 1;
  }
  if (!forceRun) {
    if (blockingIdleNow.length > 0) {
      const idleUnits = blockingIdleNow.filter((v) => isBuddyLead(v));
      const targetIdle = idleUnits[0] || blockingIdleNow[0];
      const targetLeadId = getBuddyPairMembers(targetIdle)[0]?.id || targetIdle.id;
      const targetName = getBuddyTeamLabel(targetIdle);
      state.selectedVolunteerId = targetLeadId;
      state.pendingAssignment = null;
      renderSearchScreen();
      pulseIdleCrewCard(targetLeadId);
      showToast(
        idleUnits.length <= 1
          ? `Assign or rest ${targetName} before starting time.`
          : `Assign or rest ${targetName} (+${idleUnits.length - 1} more) before starting time.`
      );
      return;
    }
  }

  const anyActive = state.commanderState.roster.some(
    (v) =>
      (v.status === 'assigned' && v.assignedTileId) ||
      v.status === 'resting' ||
      v.status === 'returning_th' ||
      v.status === 'th_duty' ||
      v.status === 'extracting' ||
      v.status === 'assisting_extract'
  );
  if (!anyActive) {
    const healthyCrew = state.commanderState.roster.filter((v) => v.status !== 'injured');
    const allOnStandby = healthyCrew.length > 0 && healthyCrew.every((v) => v.status === 'standby');
    showToast(
      allOnStandby
        ? 'All active crew are on Standby — assign a searcher first.'
        : 'Assign or rest at least one crew member first.',
      'slate'
    );
    return;
  }

  state.holdRequestedInBatch = false;
  state.pendingAssignment = null;

  markRealTimerResumed();
  state.executionTimer = setInterval(runExecutionTick, getMissionTickIntervalMs());

  // Immediately render "Running... (Tap to Pause)" on frame 0 now that executionTimer is active
  renderSearchScreen();
}

// Register toggleExecuteMission with shared leaf module so radioAlerts.js stays acyclic
registerResumeClockHandler(toggleExecuteMission);

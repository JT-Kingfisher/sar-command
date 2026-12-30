import {
  CONFIG,
  WEATHER_TYPES,
  COUNTY_AGENCIES,
  CARRY_TIERS,
  LITTER_TEAM_BONUSES,
  RADIO_SECTOR_CLEARED_LOGS,
  WEATHER_ATMOSPHERE_CUES,
  TH_INTEL_ODDS_BY_CAP,
  TH_INTEL_STORIES,
  getStaminaTier,
  getFieldGearStats,
  getCarryTierForCondition,
  randInt,
  pick,
  formatDuration
} from '../config.js';
import {
  state,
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
  stopExecutionLoop
} from './shared.js';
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
  generateArrivalCheckIn
} from './radioAlerts.js';
import {
  endMission
} from './debrief.js';

/* =======================================================
   MISSION SIMULATION LOOP, CLOCK & AGENCY DEPLOYMENT
   ======================================================= */

/**
 * Initializes missionState and 2D search quadrant grid from a report.
 * All searchers start at HQ and mobilize to the Trailhead first.
 */
export function startMission(report) {
  stopExecutionLoop();
  clearRadioAlerts();
  const size = report.gridSize;
  const tiles = generateTerrainMap(size, report);
  const maxMinutes = report.maxMinutes ?? Math.round((report.maxHours ?? 12) * 60);
  let baseHqTransit = report.hqToTrailheadMinutes ?? Math.round((report.hqToTrailheadHours ?? 1) * 60);
  if (hasEquipment('command_truck')) {
    baseHqTransit = Math.max(10, Math.round(baseHqTransit * 0.65));
  }

  state.commanderState.roster.forEach((v) => {
    const ms = Number.isFinite(Number(v.maxStamina))
      ? Math.max(3, Math.min(8, Math.round(Number(v.maxStamina))))
      : (v.type === 'employee' ? 6 : 4);
    v.maxStamina = ms;
    v.staminaTier = getStaminaTier(ms);
    v.currentStamina = ms;
    v.restMinutesRemaining = 0;
    v.restType = null;
    v.restResumeTileId = null;
    v.restStaminaTarget = null;
    v.restGainPerMin = 0;
    v.transitStaminaCost = 0;
    v.injuredInField = false;
    v.rtbReason = null;
    v.didThIntelDuty = false;
    v.thDutyRemaining = 0;
    v.returningForThDuty = false;
    v.extractingPatientId = null;
    v.assistingPatientId = null;
    v.loggedCarryExhaustion = false;
    delete v.tempPenalties;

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

  const currentWeather = (report.currentWeather && WEATHER_TYPES.find((w) => w.id === report.currentWeather.id))
    || pick(WEATHER_TYPES);
  const forecastWeather = (report.forecastWeather && WEATHER_TYPES.find((w) => w.id === report.forecastWeather.id && w.id !== currentWeather.id))
    || pick(WEATHER_TYPES.filter((w) => w.id !== currentWeather.id));
  const weatherShiftMinute = randInt(120, 240);
  state.selectedReportId = null;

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
  const openingLogs = [
    ...(nightLog ? [nightLog] : []),
    `Weather: ${currentWeather.name} (${currentWeather.effectText})${openWxCue ? ` — ${openWxCue}` : '.'} Forecast: ${forecastWeather.name}.`,
    `Mobilizing crew HQ → Trailhead (${formatDuration(baseHqTransit)}${truckNote}).`,
    ...(missionPatients.length > 1 ? [`REGIONAL MULTI-CASUALTY: ${missionPatients.length} patients require rescue across the ${size}x${size} grid.`] : []),
    intelLog
  ];

  state.missionState = {
    report,
    isNight,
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
    weatherShiftMinute,
    weatherShifted: false,
    agencySupport: {
      police: false,
      fire: false,
      ems: false,
      nationalGuard: false
    },
    telemetry: {
      intelStart: initialIntel,
      weatherStart: currentWeather.name,
      weatherEnd: currentWeather.name,
      restsTaken: 0,
      pullOutsFunny: 0,
      injuries: 0,
      transitSetbacks: 0,
      influenceOverrides: 0,
      thDutyRolls: [],
      litterAssists: 0,
      countedAssists: [],
      agenciesCalled: [],
      idleOverridesUsed: 0
    },
    fullRadioLog: openingLogs.map((line) => stampRadioLogLine(line, 0)),
    radioLog: openingLogs.slice(-2)
  };

  renderSearchScreen();
  showScreen('screen-search');
}

/**
 * Deploys an unlocked County Services agency during an active mission (once per mission).
 */
export function deployAgencySupport(agencyKey) {
  if (!state.missionState || !state.commanderState) return;
  const def = COUNTY_AGENCIES.find((a) => a.key === agencyKey);
  if (!def) return;

  if (!state.missionState.agencySupport) {
    state.missionState.agencySupport = { police: false, fire: false, ems: false, nationalGuard: false };
  }
  if (state.missionState.agencySupport[agencyKey]) {
    showToast(`${def.name} has already been deployed on this mission.`);
    return;
  }

  const agencyData = state.commanderState.agencies?.[agencyKey];
  const effectiveInf = Math.max(state.commanderState.influence || 0, agencyData?.influence || 0);
  const isUnlocked = Boolean(agencyData?.priority) || effectiveInf >= def.threshold;
  if (!isUnlocked) {
    showToast(`Requires ${def.threshold} Influence to unlock ${def.name}.`);
    return;
  }

  state.missionState.agencySupport[agencyKey] = true;
  if (state.missionState.telemetry) {
    if (!Array.isArray(state.missionState.telemetry.agenciesCalled)) {
      state.missionState.telemetry.agenciesCalled = [];
    }
    state.missionState.telemetry.agenciesCalled.push(def.name);
  }
  let logMsg = '';
  const urgentPat = getMostUrgentMissingPatient(state.missionState.patients);
  const urgentTile = urgentPat ? state.missionState.tiles.find((t) => t.id === urgentPat.tileId) : null;

  if (agencyKey === 'police') {
    state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 3);
    recalculateAllPatientAssumedTiles();
    let spedUpCount = 0;
    state.commanderState.roster.forEach((v) => {
      if (v.status === 'assigned' && v.assignedTileId === 'TH' && v.transitRemaining > 0) {
        v.transitRemaining = Math.max(1, Math.round(v.transitRemaining * 0.5));
        v.transitTotal = Math.max(v.transitRemaining, Math.round((v.transitTotal || v.transitRemaining) * 0.5));
        spedUpCount++;
      }
    });
    const transitNote = spedUpCount > 0 ? ' HQ → TH transit cut in half.' : '';
    logMsg = `Police Support: Perimeter set! Intel boosted to ${state.missionState.intel}/10 (Lead: ${state.missionState.assumedTileId || '?'}).${transitNote}`;
  } else if (agencyKey === 'fire') {
    logMsg = `Fire Support: Brush & rope crews deployed — crew injury risk reduced by 50% on Fire, Ridge & Timber quadrants.`;
  } else if (agencyKey === 'ems') {
    const missingPatients = (state.missionState.patients || []).filter((p) => p.status === 'missing');
    const extractingPatients = (state.missionState.patients || []).filter(
      (p) => p.status === 'located' || p.status === 'extracting'
    );
    missingPatients.forEach((p) => {
      p.minutesRemaining += 180;
      p.maxMinutes += 180;
    });
    extractingPatients.forEach((p) => {
      p.extractionMinutesRemaining = (p.extractionMinutesRemaining || 0) + 180;
      p.extractionMinutesTotal = (p.extractionMinutesTotal || 0) + 180;
    });
    const refreshedUrgent = getMostUrgentActivePatient(state.missionState.patients);
    if (refreshedUrgent) {
      state.missionState.minutesRemaining = refreshedUrgent.remaining;
      state.missionState.maxMinutes = refreshedUrgent.total;
      state.missionState.activeTimerMode = refreshedUrgent.mode;
    } else {
      state.missionState.minutesRemaining += 180;
      state.missionState.maxMinutes += 180;
    }
    const activeTotal = missingPatients.length + extractingPatients.length;
    const targetDesc = activeTotal > 1 ? `all ${activeTotal} active patients` : state.missionState.report.victimName;
    logMsg = `EMS Support: Paramedics stabilized ${targetDesc} — Search & Extraction timers extended by +3h!`;
  } else if (agencyKey === 'nationalGuard') {
    const emptyUncleared = state.missionState.tiles.filter((t) => !t.cleared && !t.hasTarget);
    const unassignedEmpty = emptyUncleared.filter(
      (t) => !state.commanderState.roster.some((v) => v.assignedTileId === t.id)
    );
    const sweepMin = state.missionState.gridSize >= 5 ? 4 : 3;
    const sweepMax = state.missionState.gridSize >= 5 ? 5 : 4;
    const sweepCount = Math.min(emptyUncleared.length, randInt(sweepMin, sweepMax));
    const pool = unassignedEmpty.length >= sweepCount ? [...unassignedEmpty] : [...emptyUncleared];
    const clearedIds = [];

    for (let i = 0; i < sweepCount && pool.length > 0; i++) {
      const pickIdx = Math.floor(Math.random() * pool.length);
      const tile = pool.splice(pickIdx, 1)[0];
      tile.cleared = true;
      tile.progress = 100;
      state.missionState.clearedCount += 1;
      clearedIds.push(tile.id);

      state.commanderState.roster.forEach((v) => {
        if (v.assignedTileId === tile.id) {
          v.status = 'ready';
          v.assignedTileId = null;
          v.transitRemaining = 0;
          v.transitTotal = 0;
          v.routeWaypoints = [];
        }
      });
    }

    state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 2);
    recalculateAllPatientAssumedTiles();
    const clearedText = clearedIds.length > 0 ? `cleared ${clearedIds.join(', ')}` : 'scanned remaining terrain';
    logMsg = `National Guard: Thermal heli sweep ${clearedText}! Sector narrowed (Intel ${state.missionState.intel}/10 → ${state.missionState.assumedTileId || '?'}).`;
  }

  if (logMsg) {
    appendMissionRadioLog(logMsg);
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
  showToast(`${def.name} support deployed!`);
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

  // Tapping an already-cleared sector simply opens/toggles Sector Info (no error toast)
  if (tile.cleared) {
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

  // Procedural weather transition
  if (!state.missionState.weatherShifted && state.missionState.minutesElapsed >= state.missionState.weatherShiftMinute) {
    state.missionState.currentWeather = state.missionState.forecastWeather;
    state.missionState.weatherShifted = true;
    if (state.missionState.telemetry) {
      state.missionState.telemetry.weatherEnd = state.missionState.currentWeather.name;
    }
    const wxCuePool = WEATHER_ATMOSPHERE_CUES[state.missionState.currentWeather.id];
    const wxCue = wxCuePool ? pickNoRepeat(wxCuePool, `wx_cue_${state.missionState.currentWeather.id}`) : '';
    eventLogs.push(
      `Weather shift: ${state.missionState.currentWeather.icon} ${state.missionState.currentWeather.name} (${state.missionState.currentWeather.effectText})${wxCue ? ` — ${wxCue}` : '.'}`
    );
    if (getWeatherAlertsEnabled()) {
      eventOccurred = true;
      radioAlerts.push(
        generateWeatherAlert(state.missionState.currentWeather, state.missionState.report?.location)
      );
    }
  }

  // Tick resting crew members (20m Quick Rest / 90m Full Rest)
  restingVolunteers.forEach((vol) => {
    const maxStm = vol.maxStamina || 4;
    const targetStm = Number.isFinite(Number(vol.restStaminaTarget)) ? Math.min(maxStm, Number(vol.restStaminaTarget)) : maxStm;
    const gainPerMin = Number.isFinite(Number(vol.restGainPerMin)) ? Number(vol.restGainPerMin) : 0;

    vol.restMinutesRemaining = Math.max(0, (vol.restMinutesRemaining || 0) - CONFIG.MINUTES_PER_TICK);
    vol.currentStamina = Math.max(0, Math.min(targetStm, (vol.currentStamina || 0) + gainPerMin));

    if (vol.restMinutesRemaining === 0) {
      vol.currentStamina = Math.min(maxStm, targetStm);
      const resumeTileId = vol.restResumeTileId;
      vol.restType = null;
      vol.restResumeTileId = null;
      vol.restStaminaTarget = null;
      vol.restGainPerMin = 0;

      if (resumeTileId) {
        const resumeTile = state.missionState.tiles.find((t) => t.id === resumeTileId);
        if (resumeTile && !resumeTile.cleared) {
          vol.status = 'assigned';
          vol.assignedTileId = resumeTile.id;
          vol.location = resumeTile.id;
          vol.transitRemaining = 0;
          vol.transitTotal = 0;
          vol.transitStaminaCost = 0;
          eventLogs.push(
            `${vol.name} finished resting (STM ${vol.currentStamina.toFixed(1)}/${maxStm}) and started searching ${resumeTile.id}.`
          );
          return;
        }
      }

      vol.status = 'ready';
      vol.assignedTileId = null;
      eventOccurred = true;
      eventLogs.push(
        `${vol.name} finished resting at ${vol.location || 'TH'} (STM ${vol.currentStamina.toFixed(1)}/${maxStm}) — ready for orders.`
      );
    }
  });

  // Tick searchers returning from a quadrant back to the Trailhead
  returningThVolunteers.forEach((vol) => {
    const totalMins = Math.max(1, vol.transitTotal || 1);
    const routeStmCost = Number.isFinite(Number(vol.transitStaminaCost)) ? Number(vol.transitStaminaCost) : 0.2;
    vol.currentStamina = Math.max(
      0,
      Math.min(vol.maxStamina || 4, (vol.currentStamina ?? (vol.maxStamina || 4)) - (routeStmCost / totalMins))
    );

    vol.transitRemaining = Math.max(0, (vol.transitRemaining || 0) - CONFIG.MINUTES_PER_TICK);
    const elapsedTransit = totalMins - vol.transitRemaining;
    const waypoints = vol.routeWaypoints || [];

    if (vol.transitRemaining === 0) {
      const queuedForDuty = Boolean(vol.returningForThDuty);
      vol.location = 'TH';
      vol.assignedTileId = null;
      vol.transitTotal = 0;
      vol.transitStaminaCost = 0;
      vol.routeWaypoints = [];
      vol.returningForThDuty = false;
      state.missionState.hasTrailheadArrival = true;

      // Very-low Trailhead arrival setback check (0% on Easy starter calls)
      if (Math.random() < getTrailheadEntryRisk(vol)) {
        injuryOccurred = true;
        eventOccurred = true;
        const thPullOut = generateTrailheadPullOutTransmission(vol, queuedForDuty && canStartThDuty(vol, vol.id));
        eventLogs.push(thPullOut.logLine);
        radioAlerts.push(thPullOut.alert);
        return;
      }

      // Re-check strict once-per-searcher & 2-attempt per-mission cap upon arrival
      if (queuedForDuty && canStartThDuty(vol, vol.id)) {
        const dutyMins = CONFIG.TH_INTEL_DUTY_MINUTES ?? 30;
        vol.status = 'th_duty';
        vol.thDutyRemaining = dutyMins;
        eventLogs.push(`${vol.name} arrived at Trailhead — beginning ${dutyMins}m witness & register check.`);
      } else {
        // Ready is always the default post-task status
        vol.status = 'ready';
        vol.thDutyRemaining = 0;
        eventOccurred = true;
        eventLogs.push(`${vol.name} arrived at Trailhead (Ready @ TH).`);
      }
    } else if (waypoints.length > 1) {
      const prevLoc = vol.location;
      const frac = elapsedTransit / totalMins;
      const wpIdx = Math.min(waypoints.length - 1, Math.floor(frac * (waypoints.length - 1)));
      const nextWp = waypoints[wpIdx];
      if (nextWp && nextWp !== 'TH' && nextWp !== prevLoc) {
        vol.location = nextWp;
        const enteredTile = state.missionState.tiles.find((t) => t.id === nextWp);
        if (enteredTile && rollQuadrantEntryRisk(vol, enteredTile)) {
          injuryOccurred = true;
          eventOccurred = true;
          const pullOutRes = generatePullOutTransmission(vol, enteredTile, false, null, {
            mode: 'returning_th',
            assignedTileId: 'TH',
            transitRemaining: vol.transitRemaining,
            transitTotal: vol.transitRemaining,
            routeWaypoints: waypoints.slice(wpIdx),
            transitStaminaCost: computeRouteStaminaCost(waypoints.slice(wpIdx)),
            returningForThDuty: Boolean(vol.returningForThDuty)
          });
          eventLogs.push(pullOutRes.logLine);
          radioAlerts.push(pullOutRes.alert);
          return;
        }
      }
    }
  });

  // Tick searchers performing 30m Trailhead Duty (strict once-per-searcher & 2-attempt per-mission cap)
  thDutyVolunteers.forEach((vol) => {
    vol.thDutyRemaining = Math.max(0, (vol.thDutyRemaining || 0) - CONFIG.MINUTES_PER_TICK);
    if (vol.thDutyRemaining === 0) {
      vol.didThIntelDuty = true;
      vol.status = 'ready';
      vol.location = 'TH';
      eventOccurred = true;

      const maxAttempts = CONFIG.TH_DUTY_MAX_ATTEMPTS ?? 2;
      if ((state.missionState.thDutyAttempts || 0) >= maxAttempts || (state.missionState.intel || 0) >= 10) {
        eventLogs.push(`${vol.name} finished at Trailhead (Ready @ TH).`);
        return;
      }

      // Increment attempt counter regardless of +1 / 0 / -1 outcome
      state.missionState.thDutyAttempts = (state.missionState.thDutyAttempts || 0) + 1;

      const effectiveCap = Math.max(
        1,
        Math.min(5, Math.round(getEffectiveVolunteerStats(vol).capability || 1))
      );
      const odds = TH_INTEL_ODDS_BY_CAP[effectiveCap] || TH_INTEL_ODDS_BY_CAP[3];
      const roll = Math.random();
      const outcomeDelta = roll < odds.minus ? -1 : roll < (odds.minus + odds.zero) ? 0 : 1;

      const urgentPat = getMostUrgentMissingPatient(patients);
      const targetTile = urgentPat ? state.missionState.tiles.find((t) => t.id === urgentPat.tileId) : null;

      let outcomeKind = 'zero';
      let story = '';

      if (outcomeDelta === 1) {
        state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 1);
        recalculateAllPatientAssumedTiles();
        outcomeKind = 'plus';
        const quad = state.missionState.assumedTileId || '?';
        story = pickNoRepeat(TH_INTEL_STORIES.plus, 'th_intel_plus')({ name: vol.name, quad });
      } else if (outcomeDelta === -1 && (state.missionState.intel || 0) > 0) {
        state.missionState.intel = Math.max(0, (state.missionState.intel || 0) - 1);
        recalculateAllPatientAssumedTiles();
        outcomeKind = 'minus';
        const quad = state.missionState.assumedTileId || '?';
        story = pickNoRepeat(TH_INTEL_STORIES.minus, 'th_intel_minus')({ name: vol.name, quad });
      } else {
        // 0 Intel outcome (or -1 rolled while Intel was already 0 -> floored cleanly at 0 with dead-end story)
        outcomeKind = outcomeDelta === -1 ? 'floored_zero' : 'zero';
        const quad = state.missionState.assumedTileId || '?';
        story = pickNoRepeat(TH_INTEL_STORIES.zero, 'th_intel_zero')({ name: vol.name, quad });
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
    const pat = patients.find(
      (p) => p.id === vol.assistingPatientId && (p.status === 'located' || p.status === 'extracting')
    );
    if (!pat) {
      vol.status = 'ready';
      vol.assistingPatientId = null;
      vol.assignedTileId = null;
      vol.transitRemaining = 0;
      vol.transitTotal = 0;
      vol.transitStaminaCost = 0;
      vol.routeWaypoints = [];
      return;
    }

    const patLoc = pat.currentTileId || pat.tileId;
    const totalMins = Math.max(1, vol.transitTotal || 1);
    const routeStmCost = Number.isFinite(Number(vol.transitStaminaCost)) ? Number(vol.transitStaminaCost) : 0.2;
    vol.currentStamina = Math.max(
      0,
      Math.min(vol.maxStamina || 4, (vol.currentStamina ?? (vol.maxStamina || 4)) - (routeStmCost / totalMins))
    );
    vol.transitRemaining = Math.max(0, (vol.transitRemaining || 0) - CONFIG.MINUTES_PER_TICK);
    const elapsedTransit = totalMins - vol.transitRemaining;
    const waypoints = vol.routeWaypoints || [];

    if (vol.transitRemaining === 0 || vol.location === patLoc) {
      vol.location = patLoc;
      vol.assistingPatientId = null;
      vol.assignedTileId = null;
      vol.transitRemaining = 0;
      vol.transitTotal = 0;
      vol.transitStaminaCost = 0;
      vol.routeWaypoints = [];

      const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
      if (pat.status === 'located') {
        const { waypoints: exRoute } = findShortestExtractionPath(patLoc, pat.carryTier);
        pat.status = 'extracting';
        pat.extractionRoute = exRoute.slice();
        pat.extractionStepIndex = 0;
        pat.extractionStepProgress = 0;
        pat.carrierIds = [vol.id];
        vol.status = 'extracting';
        vol.extractingPatientId = pat.id;
        vol.assignedTileId = 'TH';
        vol.loggedCarryExhaustion = false;
        syncPatientExtractionEta(pat);
        eventOccurred = true;
        eventLogs.push(`${vol.name} linked up with ${pat.name} at ${patLoc} and began extraction → TH (ETA ${formatDuration(pat.extractionEtaMinutes)}).`);
      } else if ((pat.carrierIds || []).length < maxTeam) {
        recordUniqueLitterAssist(vol.id, pat.id);
        if (!pat.carrierIds.includes(vol.id)) pat.carrierIds.push(vol.id);
        vol.status = 'extracting';
        vol.extractingPatientId = pat.id;
        vol.assignedTileId = 'TH';
        vol.loggedCarryExhaustion = false;
        syncPatientExtractionEta(pat);
        const tb = LITTER_TEAM_BONUSES[pat.carrierIds.length] || LITTER_TEAM_BONUSES[1];
        eventLogs.push(`${vol.name} joined ${pat.name}'s ${tb.label} at ${patLoc} (new ETA ${formatDuration(pat.extractionEtaMinutes)}).`);
        showToast(`${vol.name} joined Litter Team (${pat.carrierIds.length}/${maxTeam})!`);
      } else {
        vol.status = 'ready';
        eventOccurred = true;
        eventLogs.push(`${vol.name} reached ${patLoc}, but ${pat.name}'s Litter Team is already full (${maxTeam}/${maxTeam}).`);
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
        if (nextWp !== 'TH' && nextWp !== 'HQ') {
          const enteredTile = state.missionState.tiles.find((t) => t.id === nextWp);
          if (enteredTile && rollQuadrantEntryRisk(vol, enteredTile)) {
            injuryOccurred = true;
            eventOccurred = true;
            const pullOutRes = generatePullOutTransmission(vol, enteredTile, false, null, {
              mode: 'assisting_extract',
              assistingPatientId: pat.id,
              assignedTileId: patLoc,
              transitRemaining: vol.transitRemaining,
              transitTotal: vol.transitRemaining,
              routeWaypoints: waypoints.slice(wpIdx),
              transitStaminaCost: computeRouteStaminaCost(waypoints.slice(wpIdx))
            });
            eventLogs.push(pullOutRes.logLine);
            radioAlerts.push(pullOutRes.alert);
          }
        }
      }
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
          return;
        }

        vol.status = 'ready';
        eventOccurred = true;
        eventLogs.push(`${vol.name} arrived at Trailhead (ready for orders).`);
      }
      return;
    }

    const tile = state.missionState.tiles.find((t) => t.id === vol.assignedTileId);
    if (!tile) return;

    if (tile.cleared) {
      vol.status = 'ready';
      vol.assignedTileId = null;
      eventOccurred = true;
      return;
    }

    // 2. Traveling to target quadrant (drains ~0.2 STM per step; 0.1 on trail/ATV)
    if (vol.transitRemaining > 0) {
      const totalMins = Math.max(1, vol.transitTotal || 1);
      const routeStmCost = Number.isFinite(Number(vol.transitStaminaCost)) ? Number(vol.transitStaminaCost) : 0.2;
      vol.currentStamina = Math.max(0, Math.min(vol.maxStamina || 4, (vol.currentStamina ?? (vol.maxStamina || 4)) - (routeStmCost / totalMins)));

      vol.transitRemaining = Math.max(0, vol.transitRemaining - CONFIG.MINUTES_PER_TICK);
      const elapsedTransit = totalMins - vol.transitRemaining;
      const waypoints = vol.routeWaypoints || [];
      const prevLoc = vol.location;

      if (vol.transitRemaining === 0) {
        vol.location = tile.id;
        vol.routeWaypoints = [];
        vol.transitStaminaCost = 0;

        // Single quadrant-entry transit risk roll on stepping into destination tile
        if (tile.id !== prevLoc && rollQuadrantEntryRisk(vol, tile)) {
          injuryOccurred = true;
          eventOccurred = true;
          const pullOutRes = generatePullOutTransmission(vol, tile, false, null, {
            mode: 'assigned',
            assignedTileId: tile.id,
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

        const isAutoSearch =
          state.commanderState.standingOrders === 'autosearch' &&
          (vol.currentStamina ?? (vol.maxStamina || 4)) > (CONFIG.STAMINA_FATIGUED_THRESHOLD ?? 1.0);

        if (isAutoSearch) {
          eventLogs.push(`${vol.name} arrived at ${tile.id} — auto-searching per standing orders.`);
        } else {
          vol.status = 'ready';
          vol.assignedTileId = null;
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
          if (nextWp !== 'TH' && nextWp !== 'HQ') {
            const enteredTile = state.missionState.tiles.find((t) => t.id === nextWp);
            if (enteredTile && rollQuadrantEntryRisk(vol, enteredTile)) {
              injuryOccurred = true;
              eventOccurred = true;
              const pullOutRes = generatePullOutTransmission(vol, enteredTile, false, null, {
                mode: 'assigned',
                assignedTileId: tile.id,
                transitRemaining: vol.transitRemaining,
                transitTotal: vol.transitRemaining,
                routeWaypoints: waypoints.slice(wpIdx),
                transitStaminaCost: computeRouteStaminaCost(waypoints.slice(wpIdx)),
                returningForThDuty: false
              });
              eventLogs.push(pullOutRes.logLine);
              radioAlerts.push(pullOutRes.alert);
              return;
            }
          }
        }
      }
      return;
    }

    // 3. Actively searching the quadrant (drains ~0.8 STM over 0% -> 100%, scaled by difficulty)
    vol.location = tile.id;
    const prevProgress = tile.progress;
    const gain = getSearchGainPerMinute(vol, tile);
    tile.progress = Math.min(100, prevProgress + gain);
    const actualGain = Math.max(0, tile.progress - prevProgress);
    const searchStmCost = getQuadrantSearchStaminaCost(tile);
    vol.currentStamina = Math.max(
      0,
      Math.min(vol.maxStamina || 4, (vol.currentStamina ?? (vol.maxStamina || 4)) - (searchStmCost * (actualGain / 100)))
    );

    // Per-minute injury probability derived from effective hourly risk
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
            vol.name,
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
            vol.name,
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
      injuryOccurred = true;
      eventOccurred = true;
      const pullOutRes = generatePullOutTransmission(vol, tile, tile.cleared);
      eventLogs.push(pullOutRes.logLine);
      radioAlerts.push(pullOutRes.alert);
    } else if (tile.cleared) {
      vol.status = 'ready';
      vol.assignedTileId = null;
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
    state.selectedVolunteerId = firstReady ? firstReady.id : null;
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
      const targetIdle = blockingIdleNow[0];
      state.selectedVolunteerId = targetIdle.id;
      state.pendingAssignment = null;
      renderSearchScreen();
      pulseIdleCrewCard(targetIdle.id);
      showToast(
        blockingIdleNow.length === 1
          ? `Assign or rest ${targetIdle.name} before starting time.`
          : `Assign or rest ${targetIdle.name} (+${blockingIdleNow.length - 1} more) before starting time.`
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

  state.executionTimer = setInterval(runExecutionTick, getMissionTickIntervalMs());

  // Immediately render "Running... (Tap to Pause)" on frame 0 now that executionTimer is active
  renderSearchScreen();
}

// Register toggleExecuteMission with shared leaf module so radioAlerts.js stays acyclic
registerResumeClockHandler(toggleExecuteMission);

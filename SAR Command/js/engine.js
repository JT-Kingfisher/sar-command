import {
  CONFIG,
  MATURE_CONTENT_CHANCE,
  HQ_TIERS,
  EQUIPMENT_CATALOG,
  WEATHER_TYPES,
  NOAA_WEATHER_BULLETINS,
  COUNTY_AGENCIES,
  CARRY_TIERS,
  LITTER_TEAM_BONUSES,
  PATIENT_LOCATED_STORIES,
  PULLOUT_FUNNY_CHANCE_BY_RISK,
  RADIO_PULLOUT_STORIES,
  RADIO_IC_PULLOUT_RESPONSES,
  RADIO_TRAILHEAD_PULLOUTS,
  RADIO_CLUE_EXTRA_FOUND,
  RADIO_ARRIVAL_STORIES,
  RADIO_SECTOR_CLEARED_LOGS,
  WEATHER_ATMOSPHERE_CUES,
  TH_INTEL_ODDS_BY_CAP,
  TH_INTEL_STORIES,
  AGENCY_ADMIN_REVIEWS,
  getCommanderRank,
  getStaminaTier,
  getCarryTierForCondition,
  inferGenderFromName,
  randInt,
  pick,
  formatClockHHMM,
  formatDuration
} from './config.js';
import {
  state,
  saveGame,
  clearSavedGame,
  hasEquipment,
  getMissionPace,
  getWeatherAlertsEnabled,
  getDefaultOperationMode,
  getMatureContentEnabled,
  getMaxDispatchMissions,
  generateIncidentReport,
  populateDispatchBoard
} from './state.js';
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
  estimateExtractionRemainingMinutes,
  computeExtractionWindowMinutes,
  getCarryStepStaminaCost,
  getExtractionEntryRisk,
  buildAssignmentPreview,
  buildReturnToTrailheadPreview,
  buildExtractionPreview,
  isPatientActive,
  getMostUrgentMissingPatient,
  getMostUrgentActivePatient,
  hasPendingCrewTasks,
  computeAssumedQuadrant,
  getDirectionAndProximity
} from './mapEngine.js';
import {
  showScreen,
  showToast,
  renderSearchScreen,
  pulseIdleCrewCard,
  renderAgencySupportModal,
  renderDebriefScreen,
  updateRadioAlertQueuePill,
  hideRadioAlertModal,
  renderActiveRadioAlert
} from './ui.js';

/* =======================================================
   MISSION SIMULATION, RADIO ALERTS & TURN ENGINE
   ======================================================= */
// Short post-order cooldown preventing mobile layout-shift ghost taps onto shifted crew cards
let lastCrewOrderAtMs = 0;
function markCrewOrderIssued() {
  lastCrewOrderAtMs = Date.now();
}

/**
 * Single source of truth for Litter Assist telemetry: counts each unique (searcherId, patientId)
 * assist strictly once so duplicate/canceled re-dispatches or link-ups never inflate Litter Assists.
 */
function recordUniqueLitterAssist(volId, patientId) {
  if (!state.missionState?.telemetry || !volId || !patientId) return;
  if (!Array.isArray(state.missionState.telemetry.countedAssists)) {
    state.missionState.telemetry.countedAssists = [];
  }
  const key = `${volId}:${patientId}`;
  if (!state.missionState.telemetry.countedAssists.includes(key)) {
    state.missionState.telemetry.countedAssists.push(key);
    state.missionState.telemetry.litterAssists = state.missionState.telemetry.countedAssists.length;
  }
}

/**
 * Single delegated click handler for crew cards inside #search-volunteer-bar (bound once in main.js).
 */
export function handleCrewCardClick(volId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol) return;

  const patients = state.missionState.patients || [];
  const maxStm = vol.maxStamina || 4;
  const curStm = Number.isFinite(Number(vol.currentStamina)) ? Number(vol.currentStamina) : maxStm;

  if (vol.status === 'ready' || vol.status === 'standby') {
    if (state.selectedVolunteerId === vol.id) {
      state.selectedVolunteerId = null;
      state.pendingAssignment = null;
    } else {
      state.selectedVolunteerId = vol.id;
      if (state.pendingAssignment && !state.pendingAssignment.isReturnToTh && !state.pendingAssignment.isExtractionOrder) {
        state.pendingAssignment = buildAssignmentPreview(vol, state.pendingAssignment.tileId);
      } else if (state.inspectedTileId) {
        const iTile = state.missionState.tiles.find((t) => t.id === state.inspectedTileId);
        const hasAssigned = state.commanderState.roster.some((r) => r.assignedTileId === state.inspectedTileId);
        if (iTile && !iTile.cleared && !hasAssigned) {
          state.pendingAssignment = buildAssignmentPreview(vol, iTile.id);
        }
      }
    }
    renderSearchScreen();
    return;
  }

  if (vol.status === 'extracting') {
    const extPat = patients.find((p) => p.id === vol.extractingPatientId);
    state.inspectedTileId = extPat ? (extPat.currentTileId || extPat.tileId) : vol.location;
    state.pendingAssignment = null;
    renderSearchScreen();
    return;
  }

  // Guard against mobile layout-shift ghost taps right after #idle-rest-bar collapses
  if (Date.now() - lastCrewOrderAtMs < 220) return;

  if (vol.status === 'assisting_extract') {
    vol.status = 'ready';
    vol.assistingPatientId = null;
    vol.assignedTileId = null;
    vol.transitRemaining = 0;
    vol.transitTotal = 0;
    vol.transitStaminaCost = 0;
    vol.routeWaypoints = [];
    state.selectedVolunteerId = vol.id;
    state.pendingAssignment = null;
    showToast(`${vol.name} canceled Assist Extract.`);
    renderSearchScreen();
  } else if (vol.status === 'returning_th' || vol.status === 'th_duty') {
    const wasDuty = vol.status === 'th_duty';
    vol.status = 'ready';
    vol.assignedTileId = null;
    vol.transitRemaining = 0;
    vol.transitTotal = 0;
    vol.transitStaminaCost = 0;
    vol.routeWaypoints = [];
    vol.thDutyRemaining = 0;
    vol.returningForThDuty = false;
    state.selectedVolunteerId = vol.id;
    state.pendingAssignment = null;
    showToast(wasDuty ? `${vol.name} paused Trailhead Duty.` : `${vol.name} canceled Return to TH.`);
    renderSearchScreen();
  } else if (vol.status === 'resting') {
    vol.status = 'ready';
    vol.restMinutesRemaining = 0;
    vol.restType = null;
    vol.restResumeTileId = null;
    vol.restStaminaTarget = null;
    vol.restGainPerMin = 0;
    state.selectedVolunteerId = vol.id;
    state.pendingAssignment = null;
    showToast(`${vol.name} ended rest early (STM ${curStm.toFixed(1)}/${maxStm}).`);
    renderSearchScreen();
  } else if (vol.status === 'assigned') {
    if (vol.assignedTileId === 'TH') {
      showToast('Searchers must arrive at Trailhead first.');
      return;
    }
    vol.status = 'ready';
    vol.assignedTileId = null;
    vol.transitRemaining = 0;
    vol.transitTotal = 0;
    vol.transitStaminaCost = 0;
    vol.routeWaypoints = [];
    state.selectedVolunteerId = vol.id;
    state.pendingAssignment = null;
    renderSearchScreen();
  }
}

export function confirmPendingAssignment() {
  if (!state.missionState || !state.pendingAssignment) return;
  if (state.pendingAssignment.isExtractionOrder) {
    const { extractAction, patientId, volunteerId } = state.pendingAssignment;
    state.pendingAssignment = null;
    state.inspectedTileId = null;
    if (extractAction === 'begin') {
      beginPatientExtraction(patientId, volunteerId, true);
    } else {
      orderAssistExtraction(volunteerId, patientId);
    }
    return;
  }
  if (state.pendingAssignment.isReturnToTh) {
    const volId = state.pendingAssignment.volunteerId;
    state.pendingAssignment = null;
    state.inspectedTileId = null;
    orderReturnToTrailhead(volId);
    return;
  }

  const vol = state.commanderState.roster.find((v) => v.id === state.pendingAssignment.volunteerId);
  if (!vol || (vol.status !== 'ready' && vol.status !== 'standby')) {
    state.pendingAssignment = null;
    renderSearchScreen();
    return;
  }

  vol.status = 'assigned';
  vol.assignedTileId = state.pendingAssignment.tileId;
  vol.transitRemaining = state.pendingAssignment.travelMinutes;
  vol.transitTotal = state.pendingAssignment.travelMinutes;
  vol.routeWaypoints = state.pendingAssignment.waypoints.slice();
  vol.transitStaminaCost = computeRouteStaminaCost(vol.routeWaypoints);
  vol.restMinutesRemaining = 0;
  vol.restType = null;
  vol.restResumeTileId = null;
  vol.restStaminaTarget = null;
  vol.restGainPerMin = 0;
  vol.thDutyRemaining = 0;
  vol.returningForThDuty = false;

  state.pendingAssignment = null;
  state.inspectedTileId = null;
  markCrewOrderIssued();

  const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? nextReady.id : null;

  renderSearchScreen();
}

/**
 * Counts how many searchers are currently running or queued en route specifically for TH Duty.
 * Prevents exceeding the 2-attempt per-mission cap via simultaneous queuing.
 */
function getInFlightThDutyCount(excludeVolId = null) {
  const roster = state.commanderState?.roster || [];
  return roster.filter(
    (v) =>
      v.id !== excludeVolId &&
      (v.status === 'th_duty' || (v.status === 'returning_th' && v.returningForThDuty))
  ).length;
}

/**
 * Returns true if the given searcher is allowed to start a Trailhead Duty Intel check
 * (strictly once per searcher AND max 2 attempts per mission regardless of outcome).
 */
export function canStartThDuty(vol, excludeVolId = null) {
  if (!vol || !state.missionState) return false;
  const maxAttempts = CONFIG.TH_DUTY_MAX_ATTEMPTS ?? 2;
  const totalUsedOrQueued = (state.missionState.thDutyAttempts || 0) + getInFlightThDutyCount(excludeVolId ?? vol.id);
  return Boolean(
    !vol.didThIntelDuty &&
    totalUsedOrQueued < maxAttempts &&
    (state.missionState.intel || 0) < 10
  );
}

/**
 * Places a Ready searcher on Standby at their current location (any quadrant or Trailhead).
 * Standby crew do not block Execute/auto-resume and do NOT passively recover stamina.
 */
export function orderStandby(volId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return false;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol || vol.status === 'standby' || vol.status !== 'ready') return false;

  state.pendingAssignment = null;
  state.inspectedTileId = null;
  markCrewOrderIssued();

  vol.status = 'standby';
  vol.assignedTileId = null;
  vol.transitRemaining = 0;
  vol.transitTotal = 0;
  vol.transitStaminaCost = 0;
  vol.routeWaypoints = [];
  vol.thDutyRemaining = 0;
  vol.returningForThDuty = false;

  const locLabel = vol.location || 'TH';
  appendMissionRadioLog(`${vol.name} placed on Standby @ ${locLabel}.`);
  showToast(`${vol.name} is now on Standby @ ${locLabel}.`, 'slate');

  const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? nextReady.id : null;
  renderSearchScreen();
  return true;
}

/**
 * Wakes a Standby searcher immediately back to Ready at their current location.
 */
export function cancelStandby(volId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return false;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol || vol.status === 'ready' || vol.status !== 'standby') return false;

  markCrewOrderIssued();
  vol.status = 'ready';
  state.selectedVolunteerId = vol.id;
  state.pendingAssignment = null;
  const locLabel = vol.location || 'TH';
  appendMissionRadioLog(`${vol.name} came off Standby — Ready @ ${locLabel}.`);
  showToast(`${vol.name} is Ready @ ${locLabel}.`, 'emerald');
  renderSearchScreen();
  return true;
}

/**
 * Orders a Ready or Standby searcher back to the Trailhead (or into 30m TH Duty if already at TH).
 */
export function orderReturnToTrailhead(volId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return false;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol) return false;
  // Defensive guard: never double-trigger TH Duty or Return to TH on an already-tasked searcher
  if (vol.status === 'th_duty' || vol.status === 'returning_th') return false;
  if (vol.status !== 'ready' && vol.status !== 'standby') return false;

  state.pendingAssignment = null;
  state.inspectedTileId = null;

  if ((vol.location || 'TH') === 'TH') {
    if (vol.didThIntelDuty || !canStartThDuty(vol, vol.id)) {
      showToast('Trailhead Duty is unavailable for this searcher.', 'slate');
      return false;
    }
    markCrewOrderIssued();
    vol.restMinutesRemaining = 0;
    vol.restType = null;
    vol.restResumeTileId = null;
    vol.restStaminaTarget = null;
    vol.restGainPerMin = 0;
    const dutyMins = CONFIG.TH_INTEL_DUTY_MINUTES ?? 30;
    vol.assignedTileId = null;
    vol.transitRemaining = 0;
    vol.transitTotal = 0;
    vol.transitStaminaCost = 0;
    vol.routeWaypoints = [];
    vol.returningForThDuty = false;
    vol.status = 'th_duty';
    vol.thDutyRemaining = dutyMins;
    appendMissionRadioLog(`${vol.name} began Trailhead Duty witness & register check (${dutyMins}m).`);
    showToast(`${vol.name}: Trailhead Duty (${dutyMins}m).`);
  } else {
    markCrewOrderIssued();
    vol.restMinutesRemaining = 0;
    vol.restType = null;
    vol.restResumeTileId = null;
    vol.restStaminaTarget = null;
    vol.restGainPerMin = 0;
    const { waypoints, rawMinutes } = findShortestPath(vol.location, 'TH');
    const travelMins = Math.max(1, getEffectiveTransitMinutes(vol, rawMinutes));
    const wantsDuty = canStartThDuty(vol, vol.id);
    vol.status = 'returning_th';
    vol.assignedTileId = 'TH';
    vol.transitRemaining = travelMins;
    vol.transitTotal = travelMins;
    vol.routeWaypoints = waypoints.slice();
    vol.transitStaminaCost = computeRouteStaminaCost(vol.routeWaypoints);
    vol.thDutyRemaining = 0;
    vol.returningForThDuty = wantsDuty;
    appendMissionRadioLog(`${vol.name} returning to Trailhead (${formatDuration(travelMins)}).`);
    showToast(`${vol.name}: Returning to Trailhead (${formatDuration(travelMins)}).`);
  }

  const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? nextReady.id : null;
  renderSearchScreen();
  return true;
}

/**
 * Handles tapping the centered Trailhead quadrant (#trailhead-quad-wrapper) to preview
 * returning a Ready/Standby searcher on the grid back to TH, or starting TH Duty if already at TH.
 */
export function handleTrailheadTap() {
  if (!state.missionState || !state.commanderState || state.executionTimer !== null) return;
  const vol = state.commanderState.roster.find(
    (v) => v.id === state.selectedVolunteerId && (v.status === 'ready' || v.status === 'standby')
  );
  if (!vol) {
    showToast('Select a Ready or Standby searcher to order Return to TH / TH Duty.');
    return;
  }

  if (state.pendingAssignment && state.pendingAssignment.isReturnToTh && state.pendingAssignment.volunteerId === vol.id) {
    state.pendingAssignment = null;
    renderSearchScreen();
    return;
  }

  if ((vol.location || 'TH') === 'TH') {
    if (canStartThDuty(vol, vol.id)) {
      orderReturnToTrailhead(vol.id);
    } else {
      showToast('Trailhead Duty already used or capped (max 2/mission).', 'slate');
    }
    return;
  }

  state.inspectedTileId = null;
  state.pendingAssignment = buildReturnToTrailheadPreview(vol);
  renderSearchScreen();
}

/**
 * Builds the incoming VHF Radio Alert payload when a searcher finishes 30m Trailhead Duty.
 */
function generateTrailheadReportAlert(vol, outcomeKind, intelVal, assumedId, story) {
  let statusLabel = `NO NEW INTEL • ${intelVal}/10`;
  let statusTone = 'slate';
  let metaLabel = null;

  if (outcomeKind === 'plus') {
    statusLabel = `INTEL +1 • ${intelVal}/10`;
    statusTone = 'emerald';
    metaLabel = `Lead → ${assumedId || '?'}`;
  } else if (outcomeKind === 'minus') {
    statusLabel = `INTEL -1 • ${intelVal}/10`;
    statusTone = 'rose';
    metaLabel = `Lead → ${assumedId || '?'}`;
  } else if (outcomeKind === 'floored_zero') {
    statusLabel = 'NO LEAD • 0/10';
    statusTone = 'slate';
  }

  const logLine = `${vol.name} (TH — ${statusLabel}): "${story}"`;
  const alert = {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: 'trailhead_report',
    headerText: 'VHF CH 16 // TRAILHEAD REPORT',
    callerLabel: 'Unit Callsign',
    callerDisplay: `${vol.name} — Trailhead (TH)`,
    statusLabel,
    statusTone,
    metaLabel,
    message: story,
    choices: [
      { id: 'acknowledge', label: 'Acknowledge', style: 'primary', resume: false }
    ],
    context: {
      volunteerId: vol.id,
      volunteerName: vol.name,
      outcomeKind,
      intel: intelVal,
      assumedTileId: assumedId
    }
  };

  return { logLine, alert };
}

export function cancelPendingAssignment() {
  state.pendingAssignment = null;
  state.inspectedTileId = null;
  renderSearchScreen();
}

export function closeSectorInspector() {
  state.inspectedTileId = null;
  state.pendingAssignment = null;
  renderSearchScreen();
}

export function unassignCrewFromSector(volId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol) return;
  if (vol.status === 'assigned' && vol.assignedTileId && vol.assignedTileId !== 'TH') {
    vol.status = 'ready';
    vol.assignedTileId = null;
    vol.transitRemaining = 0;
    vol.transitTotal = 0;
    vol.transitStaminaCost = 0;
    vol.routeWaypoints = [];
    state.selectedVolunteerId = vol.id;
    state.pendingAssignment = null;
    renderSearchScreen();
  }
}

/**
 * Recomputes and syncs a patient's live extraction ETA and remaining route onto all carriers.
 */
function syncPatientExtractionEta(patient) {
  if (!patient || !state.commanderState) return;
  const roster = state.commanderState.roster || [];
  const carriers = (patient.carrierIds || [])
    .map((id) => roster.find((v) => v.id === id && v.status !== 'injured'))
    .filter(Boolean);
  patient.carrierIds = carriers.map((v) => v.id);
  const route = Array.isArray(patient.extractionRoute) ? patient.extractionRoute : [];
  const stepIdx = Math.max(0, Math.min(Math.max(0, route.length - 2), patient.extractionStepIndex || 0));
  const eta = carriers.length > 0 && route.length >= 2
    ? estimateExtractionRemainingMinutes(carriers, route, stepIdx, patient.extractionStepProgress || 0, patient.carryTier)
    : 0;
  patient.extractionEtaMinutes = eta;
  const remainingWps = route.slice(stepIdx);
  carriers.forEach((v) => {
    v.transitRemaining = eta;
    v.transitTotal = Math.max(v.transitTotal || eta, eta);
    v.routeWaypoints = remainingWps.slice();
  });
}

/**
 * Dynamically re-routes any in-flight 'assisting_extract' helpers when a patient moves a tile.
 */
function retargetAssistantsForPatient(patient) {
  if (!patient || !state.commanderState) return;
  const targetTileId = patient.currentTileId || patient.tileId;
  state.commanderState.roster.forEach((v) => {
    if (v.status !== 'assisting_extract' || v.assistingPatientId !== patient.id) return;
    if (v.location === targetTileId) {
      v.assignedTileId = targetTileId;
      v.transitRemaining = 0;
      v.transitTotal = 0;
      v.routeWaypoints = [targetTileId];
      return;
    }
    const { waypoints, rawMinutes } = findShortestPath(v.location || 'TH', targetTileId);
    const travelMins = Math.max(1, getEffectiveTransitMinutes(v, rawMinutes));
    v.assignedTileId = targetTileId;
    v.routeWaypoints = waypoints.slice();
    v.transitRemaining = travelMins;
    v.transitTotal = travelMins;
    v.transitStaminaCost = computeRouteStaminaCost(waypoints);
  });
}

/**
 * Starts extracting a 'located' patient toward the Trailhead ('TH').
 * Optionally links up other Ready crew standing on the patient's tile (up to MAX_LITTER_TEAM_SIZE).
 */
export function beginPatientExtraction(patientId, leadVolId, includeReadyOnTile = false) {
  if (!state.missionState || !state.commanderState) return false;
  const patient = (state.missionState.patients || []).find((p) => p.id === patientId && p.status === 'located');
  if (!patient) return false;

  const roster = state.commanderState.roster || [];
  const leadVol = roster.find((v) => v.id === leadVolId && v.status !== 'injured');
  if (!leadVol || leadVol.status === 'extracting' || (patient.carrierIds || []).includes(leadVol.id)) return false;

  markCrewOrderIssued();
  const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
  const patTileId = patient.currentTileId || patient.tileId;
  const extraReady = includeReadyOnTile
    ? roster.filter((v) => v.id !== leadVol.id && v.status === 'ready' && v.location === patTileId)
    : [];
  const team = [leadVol, ...extraReady].slice(0, maxTeam);

  const { waypoints } = findShortestExtractionPath(patTileId, patient.carryTier);
  patient.status = 'extracting';
  patient.currentTileId = patTileId;
  patient.extractionRoute = waypoints.slice();
  patient.extractionStepIndex = 0;
  patient.extractionStepProgress = 0;
  patient.carrierIds = team.map((v) => v.id);

  team.forEach((v) => {
    v.status = 'extracting';
    v.extractingPatientId = patient.id;
    v.assistingPatientId = null;
    v.assignedTileId = 'TH';
    v.location = patTileId;
    v.loggedCarryExhaustion = false;
    v.restMinutesRemaining = 0;
    v.restType = null;
    v.restResumeTileId = null;
    v.restStaminaTarget = null;
    v.restGainPerMin = 0;
    v.thDutyRemaining = 0;
    v.returningForThDuty = false;
    v.transitStaminaCost = 0;
    v.transitTotal = 0;
  });

  syncPatientExtractionEta(patient);
  const tier = CARRY_TIERS[patient.carryTier] || CARRY_TIERS.assisted;
  const names = team.map((v) => v.name).join(' & ');
  appendMissionRadioLog(
    `${names} began extracting ${patient.name} (${tier.label}) from ${patTileId} → TH (ETA ${formatDuration(patient.extractionEtaMinutes)}).`
  );
  showToast(`Extraction started: ${patient.name} → TH (~${formatDuration(patient.extractionEtaMinutes)}).`);

  const nextReady = roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? nextReady.id : null;
  state.pendingAssignment = null;
  renderSearchScreen();
  return true;
}

/**
 * Orders a Ready or Standby searcher to intercept and join a patient's extraction Litter Team (up to 3 total).
 */
export function orderAssistExtraction(volId, patientId) {
  if (!state.missionState || !state.commanderState || state.executionTimer !== null) return false;
  const roster = state.commanderState.roster || [];
  const vol = roster.find((v) => v.id === volId);
  const patient = (state.missionState.patients || []).find(
    (p) => p.id === patientId && (p.status === 'located' || p.status === 'extracting')
  );
  if (!vol || !patient) return false;
  // Defensive guards: never double-trigger if already assisting or carrying this patient
  if (vol.status === 'assisting_extract' && vol.assistingPatientId === patient.id) return false;
  if (vol.status === 'extracting' && vol.extractingPatientId === patient.id) return false;
  if (Array.isArray(patient.carrierIds) && patient.carrierIds.includes(vol.id)) return false;
  if (vol.status !== 'ready' && vol.status !== 'standby') return false;

  const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
  const activeCount = Array.isArray(patient.carrierIds) ? patient.carrierIds.length : 0;
  const inFlightAssistants = roster.filter(
    (v) => v.id !== vol.id && v.status === 'assisting_extract' && v.assistingPatientId === patient.id
  ).length;
  if (activeCount + inFlightAssistants >= maxTeam) {
    showToast(`Litter Team for ${patient.name} is already full (${maxTeam}/${maxTeam}).`, 'slate');
    return false;
  }

  markCrewOrderIssued();
  state.pendingAssignment = null;
  state.inspectedTileId = null;

  vol.restMinutesRemaining = 0;
  vol.restType = null;
  vol.restResumeTileId = null;
  vol.restStaminaTarget = null;
  vol.restGainPerMin = 0;
  vol.thDutyRemaining = 0;
  vol.returningForThDuty = false;

  const targetTileId = patient.currentTileId || patient.tileId;
  if ((vol.location || 'TH') === targetTileId) {
    if (patient.status === 'located') {
      return beginPatientExtraction(patient.id, vol.id, true);
    }
    recordUniqueLitterAssist(vol.id, patient.id);
    if (!patient.carrierIds.includes(vol.id)) {
      patient.carrierIds.push(vol.id);
    }
    vol.status = 'extracting';
    vol.extractingPatientId = patient.id;
    vol.assistingPatientId = null;
    vol.assignedTileId = 'TH';
    vol.loggedCarryExhaustion = false;
    vol.transitStaminaCost = 0;
    syncPatientExtractionEta(patient);
    const teamBonus = LITTER_TEAM_BONUSES[patient.carrierIds.length] || LITTER_TEAM_BONUSES[1];
    appendMissionRadioLog(
      `${vol.name} joined ${patient.name}'s ${teamBonus.label} at ${targetTileId} (new ETA ${formatDuration(patient.extractionEtaMinutes)}).`
    );
    showToast(`${vol.name} joined Litter Team (${patient.carrierIds.length}/${maxTeam})!`);
  } else {
    recordUniqueLitterAssist(vol.id, patient.id);
    const { waypoints, rawMinutes } = findShortestPath(vol.location || 'TH', targetTileId);
    const travelMins = Math.max(1, getEffectiveTransitMinutes(vol, rawMinutes));
    vol.status = 'assisting_extract';
    vol.assistingPatientId = patient.id;
    vol.extractingPatientId = null;
    vol.assignedTileId = targetTileId;
    vol.routeWaypoints = waypoints.slice();
    vol.transitRemaining = travelMins;
    vol.transitTotal = travelMins;
    vol.transitStaminaCost = computeRouteStaminaCost(waypoints);
    appendMissionRadioLog(
      `${vol.name} en route to assist ${patient.name}'s extraction @ ${targetTileId} (${formatDuration(travelMins)}).`
    );
    showToast(`${vol.name} assisting ${patient.name} → ${targetTileId} (${formatDuration(travelMins)}).`);
  }

  const nextReady = roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? nextReady.id : null;
  renderSearchScreen();
  return true;
}

/**
 * Intentionally pauses an active extraction on the patient's current tile, returning all
 * carriers to Ready on that quadrant (e.g., so exhausted carriers can rest mid-haul).
 */
export function stabilizeAndPauseExtraction(patientId) {
  if (!state.missionState || !state.commanderState || state.executionTimer !== null) return false;
  const patient = (state.missionState.patients || []).find((p) => p.id === patientId && p.status === 'extracting');
  if (!patient) return false;

  const roster = state.commanderState.roster || [];
  const holdTileId = patient.currentTileId || patient.tileId;
  const formerIds = [...(patient.carrierIds || [])];
  patient.status = 'located';
  patient.carrierIds = [];
  patient.extractionRoute = [];
  patient.extractionStepIndex = 0;
  patient.extractionStepProgress = 0;
  patient.extractionEtaMinutes = 0;

  formerIds.forEach((id) => {
    const v = roster.find((r) => r.id === id);
    if (!v || v.status === 'injured') return;
    v.status = 'ready';
    v.extractingPatientId = null;
    v.loggedCarryExhaustion = false;
    v.assignedTileId = null;
    v.location = holdTileId;
    v.transitRemaining = 0;
    v.transitTotal = 0;
    v.routeWaypoints = [];
  });

  state.selectedVolunteerId = formerIds[0] || state.selectedVolunteerId;
  appendMissionRadioLog(`${patient.name} stabilized on ${holdTileId} — carriers standing by.`);
  showToast(`${patient.name} stabilized @ ${holdTileId}.`, 'slate');
  renderSearchScreen();
  return true;
}

/**
 * Recomputes individual assumedTileId leads for every currently 'missing' patient
 * (clearing located/extracting/rescued/lost patients to null) and syncs missionState.assumedTileId.
 */
function recalculateAllPatientAssumedTiles(excludeTileId = null) {
  if (!state.missionState) return;
  const intel = Math.max(0, Math.min(10, Number(state.missionState.intel) || 0));
  const tiles = state.missionState.tiles || [];
  const patients = state.missionState.patients || [];
  let firstAssumed = null;

  patients.forEach((p) => {
    if (!p) return;
    if (p.status !== 'missing' || intel <= 0) {
      p.assumedTileId = null;
      return;
    }
    const targetTile = tiles.find((t) => t.id === p.tileId) || null;
    p.assumedTileId = targetTile
      ? computeAssumedQuadrant(intel, tiles, excludeTileId, targetTile)
      : null;
    if (!firstAssumed && p.assumedTileId) {
      firstAssumed = p.assumedTileId;
    }
  });

  state.missionState.assumedTileId = firstAssumed;
}

/**
 * Transitions a 'missing' patient to 'located', locks in their mathematically fair Extraction Window,
 * recalculates assumed quadrant toward any remaining 'missing' patient, and builds the
 * VHF CH 16 // PATIENT LOCATED radio alert payload (also reused by Dev Tools Instant Locate).
 */
export function triggerPatientLocated(vol, tile, patient) {
  if (!state.missionState || !vol || !tile || !patient) return null;

  const tierId = patient.carryTier || getCarryTierForCondition(patient.severity);
  patient.carryTier = tierId;
  const tier = CARRY_TIERS[tierId] || CARRY_TIERS.assisted;

  patient.status = 'located';
  patient.currentTileId = tile.id;
  patient.carrierIds = [];
  patient.extractionRoute = [];
  patient.extractionStepIndex = 0;
  patient.extractionStepProgress = 0;

  if (!tile.cleared) {
    tile.cleared = true;
    tile.progress = 100;
    state.missionState.clearedCount = (state.missionState.clearedCount || 0) + 1;
  }
  tile.found = true;

  const isTutorial = Boolean(state.missionState.report?.isTutorial);
  const win = computeExtractionWindowMinutes(tile.id, tierId, isTutorial);
  patient.extractionMinutesTotal = win.totalMinutes;
  patient.extractionMinutesRemaining = win.totalMinutes;

  const patients = state.missionState.patients || [];
  patient.assumedTileId = null;
  recalculateAllPatientAssumedTiles(tile.id);

  const urgentActive = getMostUrgentActivePatient(patients);
  if (urgentActive) {
    state.missionState.minutesRemaining = urgentActive.remaining;
    state.missionState.maxMinutes = urgentActive.total;
    state.missionState.activeTimerMode = urgentActive.mode;
  }

  const { waypoints } = findShortestExtractionPath(tile.id, tierId);
  const soloEta = estimateExtractionRemainingMinutes([vol], waypoints, 0, 0, tierId);
  const storyPool = PATIENT_LOCATED_STORIES[tierId] || PATIENT_LOCATED_STORIES.assisted;
  const story = pick(storyPool)({
    patient: patient.name,
    condition: patient.severity,
    quad: tile.id
  });

  vol.status = 'ready';
  vol.assignedTileId = null;
  vol.location = tile.id;
  vol.transitRemaining = 0;
  vol.transitTotal = 0;
  vol.transitStaminaCost = 0;
  vol.routeWaypoints = [];
  state.selectedVolunteerId = vol.id;

  const medNote = win.medKitBonus > 0 ? ` • +${win.medKitBonus}m Med Kit Stabilization` : '';
  const banner = `${patient.name} (${patient.severity}) • Extraction Window: ${formatDuration(win.totalMinutes)}${medNote}`;
  const logLine = `${vol.name} LOCATED ${patient.name} in ${tile.id} (${tier.label}) — Extraction Window: ${formatDuration(win.totalMinutes)}${medNote}.`;

  const alert = {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: 'patient_located',
    layout: 'patient_located',
    headerText: 'VHF CH 16 // PATIENT LOCATED',
    callerLabel: 'Locating Unit',
    callerName: vol.name,
    quadrant: tile.id,
    statusLabel: 'PATIENT LOCATED',
    statusTone: 'emerald',
    metaLabel: tier.label.toUpperCase(),
    metaTone: tier.id === 'litter' ? 'rose' : tier.id === 'assisted' ? 'amber' : 'emerald',
    weatherBanner: banner,
    message: story,
    choices: [
      {
        id: 'begin_extract',
        label: 'Begin Extraction → TH',
        subtext: `Solo carry ETA: ~${formatDuration(soloEta)} • ${tier.label}`,
        style: 'primary',
        role: 'begin_extract',
        resume: true
      },
      {
        id: 'stabilize_hold',
        label: 'Stabilize & Hold',
        subtext: `Keep ${patient.name} on ${tile.id} (timer ticking) • Rest or send Litter Team`,
        style: 'secondary',
        role: 'stabilize_hold',
        resume: false
      }
    ],
    context: {
      volunteerId: vol.id,
      patientId: patient.id,
      tileId: tile.id,
      carryTier: tierId,
      extractionWindow: win.totalMinutes
    },
    onChoice: (choiceId) => {
      if (!state.commanderState || !state.missionState) return 'hold';
      const targetVol = state.commanderState.roster.find((v) => v.id === vol.id);
      if (!targetVol) return 'hold';

      if (choiceId === 'begin_extract') {
        beginPatientExtraction(patient.id, targetVol.id, false);
        return 'auto_resume';
      }

      // Stabilize & Hold: patient stays 'located' on tile with Extraction Timer ticking
      targetVol.status = 'ready';
      targetVol.assignedTileId = null;
      targetVol.location = tile.id;
      state.selectedVolunteerId = targetVol.id;
      state.holdRequestedInBatch = true;
      appendMissionRadioLog(
        `IC → ${targetVol.name}: Stabilize ${patient.name} at ${tile.id} and hold for support.`
      );
      renderSearchScreen();
      return 'hold';
    }
  };

  return { logLine, alert };
}

/**
 * Lightweight per-mission anti-repeat selector so the exact same flavor entry
 * is not picked back-to-back within the same mission whenever pool.length > 1.
 */
function pickNoRepeat(pool, poolKey) {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  if (pool.length === 1) return pool[0];
  const ms = state.missionState;
  if (!ms) return pick(pool);
  if (!ms.recentNarrativeMap || typeof ms.recentNarrativeMap !== 'object') {
    ms.recentNarrativeMap = {};
  }
  const lastIdx = ms.recentNarrativeMap[poolKey];
  let idx = Math.floor(Math.random() * pool.length);
  if (idx === lastIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length;
  }
  ms.recentNarrativeMap[poolKey] = idx;
  return pool[idx];
}

/**
 * Returns true on a centralized ~1 in 6 random chance ONLY when Mature Content is enabled in Game Settings.
 */
function shouldUseMatureVariant() {
  if (!getMatureContentEnabled()) return false;
  return Math.random() < MATURE_CONTENT_CHANCE;
}

/**
 * Selects a Standard or (when enabled, ~42% chance) Mature IC Pull-Out response pair
 * carrying compact 430px-safe Pause/Resume button labels and the full radio reply line.
 */
function pickPullOutIcReply() {
  const useMature = shouldUseMatureVariant();
  const pool = useMature ? RADIO_IC_PULLOUT_RESPONSES.mature : RADIO_IC_PULLOUT_RESPONSES.standard;
  return pickNoRepeat(pool, useMature ? 'ic_pullout_mature' : 'ic_pullout_std') || RADIO_IC_PULLOUT_RESPONSES.standard[0];
}

/**
 * Generates a procedural field radio clue story + structured radio alert payload
 * after searching a suspected quadrant or uncovering a fresh lead at Intel 0.
 */
export function generateClueStory(volName, tile, targetTile, newIntel, newAssumedId, dropped, patientName = null) {
  const leadBadge = `Intel ${newIntel}/10 → ${newAssumedId || '?'}`;
  const patNote = patientName ? ` (${patientName.split(' ')[0]})` : '';
  const tileLabel = `${tile.id}${patNote}`;
  let story = '';

  if (dropped) {
    const coldLines = [
      `Searched ${tile.id}${patNote}, trail went cold and tracks washed out. Re-evaluating leads now.`,
      `Nothing in ${tile.id}${patNote}—wind scattered whatever sign was here. That lead didn't pan out.`,
      `Cleared ${tile.id}${patNote} with no sign; earlier report may have been a false sighting.`
    ];
    story = pickNoRepeat(coldLines, 'clue_cold');
  } else {
    const { dir, prox } = getDirectionAndProximity(tile, targetTile);
    const clueLines = [
      `Searched ${tile.id}${patNote} and heard shouting coming from the ${dir}—${prox}!`,
      `Found fresh boot prints leaving ${tile.id}${patNote} heading ${dir} (${prox}).`,
      `Spotted a torn jacket snag in ${tile.id}${patNote} and heard a whistle to the ${dir}—${prox}!`,
      `Cleared ${tile.id}${patNote}; picked up a faint SOS call echoing from the ${dir}, ${prox}.`,
      ...RADIO_CLUE_EXTRA_FOUND.map((fn) => fn({ tileLabel, dir }))
    ];
    story = pickNoRepeat(clueLines, 'clue_found');
  }

  const logLine = `${volName} — ${story} (${leadBadge})`;
  const alert = {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: dropped ? 'clue_cold' : 'clue_found',
    callerName: volName,
    quadrant: tile.id,
    statusLabel: 'INTEL UPDATE',
    statusTone: dropped ? 'amber' : 'emerald',
    metaLabel: leadBadge,
    message: story,
    choices: [
      { id: 'copy', label: 'Copy', style: 'secondary', resume: false },
      { id: 'understood', label: 'Understood', style: 'primary', resume: true }
    ],
    context: {
      volunteerName: volName,
      tileId: tile.id,
      intel: newIntel,
      assumedTileId: newAssumedId,
      dropped
    }
  };

  return { story, logLine, alert };
}

/**
 * Formats an elapsed minute count as zero-padded [HH:MM] and prepends it to a
 * radio transcript line without ever double-prefixing.
 */
function stampRadioLogLine(msg, elapsedMinutes = 0) {
  const text = String(msg ?? '').trim();
  if (!text) return '';
  if (/^\[\d{2,}:\d{2}\]\s/.test(text)) return text;
  return `[${formatClockHHMM(elapsedMinutes || 0)}] ${text}`;
}

/**
 * Appends a single entry to both the timestamped full mission transcript and the
 * uncluttered compact 2-line Field Radio Log preview.
 */
function appendMissionRadioLog(msg) {
  if (!state.missionState || !msg) return;
  if (!Array.isArray(state.missionState.fullRadioLog)) {
    state.missionState.fullRadioLog = [];
  }
  const stamped = stampRadioLogLine(msg, state.missionState.minutesElapsed || 0);
  if (stamped) {
    const lastEntry = state.missionState.fullRadioLog[state.missionState.fullRadioLog.length - 1];
    if (lastEntry === stamped) return;
    state.missionState.fullRadioLog.push(stamped);
  }
  state.missionState.radioLog = [...(state.missionState.radioLog || []), msg].slice(-2);
}

/**
 * Generates a risk-weighted failed risk check transmission (Field Injury vs. Funny Pull-Out)
 * along with its log line and structured Influence-override radio alert payload.
 */
export function generatePullOutTransmission(vol, tile, wasTileCleared = false, forceType = null, transitResume = null) {
  const volId = typeof vol === 'object' && vol ? vol.id : null;
  const volName = typeof vol === 'object' && vol ? vol.name : String(vol || 'Searcher');
  const volGender = (typeof vol === 'object' && vol && (vol.gender === 'male' || vol.gender === 'female'))
    ? vol.gender
    : inferGenderFromName(volName);
  const risk = Math.max(1, Math.min(5, Number(tile.risk) || 1));
  const funnyChance = PULLOUT_FUNNY_CHANCE_BY_RISK[risk] ?? 0.25;
  const isFunny = forceType === 'funny'
    ? true
    : forceType === 'injury'
      ? false
      : Math.random() < funnyChance;

  let story = '';
  let tier = 'funny';
  let overrideCost = 1;
  let penalties = null;
  let penaltyText = '';
  let overrideLabel = 'Stay in Field (-1 Inf)';
  let overrideSubtext = transitResume && transitResume.transitRemaining > 0
    ? 'No stat penalties • Continue route'
    : 'No stat penalties • Keep searching';

  let icReply = null;

  if (isFunny) {
    const eligibleFunny = RADIO_PULLOUT_STORIES.funny.filter(
      (entry) => entry.gender === 'neutral' || (volGender && entry.gender === volGender)
    );
    const activePool = eligibleFunny.length > 0 ? eligibleFunny : RADIO_PULLOUT_STORIES.funny;
    const maturePool = activePool.filter((entry) => entry && typeof entry.matureBuild === 'function');
    if (shouldUseMatureVariant() && maturePool.length > 0) {
      const chosenMature = pickNoRepeat(maturePool, 'pullout_funny_mature');
      story = chosenMature.matureBuild(tile.id);
    } else {
      const chosenEntry = pickNoRepeat(activePool, 'pullout_funny_std');
      story = typeof chosenEntry === 'function' ? chosenEntry(tile.id) : chosenEntry.build(tile.id);
    }
    icReply = pickPullOutIcReply();
  } else {
    tier = risk <= 2 ? 'low' : risk === 3 ? 'medium' : 'high';
    const tierPool = RADIO_PULLOUT_STORIES.injuries[tier] || [];
    const matureTierPool = tierPool.filter((entry) => entry && typeof entry === 'object' && entry.mature);
    if (shouldUseMatureVariant() && matureTierPool.length > 0) {
      const chosenMature = pickNoRepeat(matureTierPool, `injury_mature_${tier}`);
      story = chosenMature.mature;
    } else {
      const chosenEntry = pickNoRepeat(tierPool, `injury_std_${tier}`);
      story = typeof chosenEntry === 'function' ? chosenEntry(tile.id) : chosenEntry.standard;
    }

    if (tier === 'low') {
      overrideCost = 4;
      penalties = { travelSpeed: 1, searchSpeed: 1, capability: 0 };
      penaltyText = '-1 TRV, -1 SRC';
    } else if (tier === 'medium') {
      overrideCost = 4;
      penalties = { travelSpeed: 1, searchSpeed: 1, capability: 1 };
      penaltyText = '-1 TRV, -1 SRC, -1 CAP';
    } else {
      overrideCost = 7;
      penalties = { travelSpeed: 2, searchSpeed: 1, capability: 1 };
      penaltyText = '-2 TRV, -1 SRC, -1 CAP';
    }
    overrideLabel = `Push Through (-${overrideCost} Inf)`;
    overrideSubtext = `Injured in field: ${penaltyText} (this mission)`;
  }

  const tag = isFunny ? 'Pulled Out - RTB' : `Injured - RTB (R:${risk})`;
  if (state.missionState?.telemetry) {
    if (isFunny) state.missionState.telemetry.pullOutsFunny = (state.missionState.telemetry.pullOutsFunny || 0) + 1;
    else state.missionState.telemetry.injuries = (state.missionState.telemetry.injuries || 0) + 1;
    if (transitResume) state.missionState.telemetry.transitSetbacks = (state.missionState.telemetry.transitSetbacks || 0) + 1;
  }
  const logLine = `${volName} (${tile.id}, ${tag}): "${story}"`;
  const alert = {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: isFunny ? 'pullout_funny' : 'pullout_injury',
    callerName: volName,
    quadrant: tile.id,
    statusLabel: 'CREW PULL-OUT',
    statusTone: isFunny ? 'amber' : 'rose',
    metaLabel: isFunny ? `NON-INJURY • R:${risk}` : `FIELD INJURY • R:${risk}`,
    message: story,
    choices: [
      {
        id: 'override_stay',
        label: overrideLabel,
        subtext: overrideSubtext,
        influenceCost: overrideCost,
        style: 'override',
        resume: true
      },
      { id: 'copy_rtb', label: icReply ? icReply.pauseLabel : 'Copy — RTB', style: 'secondary', resume: false },
      { id: 'understood_rtb', label: icReply ? icReply.resumeLabel : 'Understood — RTB', style: 'primary', resume: true }
    ],
    context: {
      volunteerId: volId,
      volunteerName: volName,
      tileId: tile.id,
      risk,
      tier,
      isFunny,
      overrideCost,
      penalties
    },
    onChoice: (choiceId) => {
      if (!state.commanderState || !state.missionState) return;
      const targetVol = state.commanderState.roster.find((v) =>
        volId ? v.id === volId : v.name === volName
      );
      if (!targetVol) return;

      if (choiceId === 'override_stay') {
        const curInf = state.commanderState.influence || 0;
        if (curInf < overrideCost) return false;

        state.commanderState.influence = Math.max(0, curInf - overrideCost);
        state.commanderState.rank = getCommanderRank(state.commanderState.influence).title;
        if (state.missionState?.telemetry) {
          state.missionState.telemetry.influenceOverrides = (state.missionState.telemetry.influenceOverrides || 0) + 1;
        }

        const targetTile = state.missionState.tiles.find((t) => t.id === tile.id);
        const isCleared = Boolean(wasTileCleared || targetTile?.cleared);
        targetVol.location = tile.id;

        if (transitResume && transitResume.mode === 'extracting' && transitResume.extractingPatientId) {
          const extPat = (state.missionState.patients || []).find(
            (p) => p.id === transitResume.extractingPatientId && p.status === 'extracting'
          );
          if (extPat) {
            targetVol.status = 'extracting';
            targetVol.extractingPatientId = extPat.id;
            targetVol.assistingPatientId = null;
            targetVol.assignedTileId = 'TH';
            if (!extPat.carrierIds.includes(targetVol.id)) {
              extPat.carrierIds.push(targetVol.id);
            }
          } else {
            targetVol.status = 'ready';
            targetVol.assignedTileId = null;
            targetVol.extractingPatientId = null;
          }
        } else if (transitResume && transitResume.mode === 'assisting_extract' && transitResume.assistingPatientId) {
          const astPat = (state.missionState.patients || []).find(
            (p) => p.id === transitResume.assistingPatientId && (p.status === 'located' || p.status === 'extracting')
          );
          if (astPat && transitResume.transitRemaining > 0) {
            targetVol.status = 'assisting_extract';
            targetVol.assistingPatientId = astPat.id;
            targetVol.assignedTileId = astPat.currentTileId || astPat.tileId;
            targetVol.transitRemaining = transitResume.transitRemaining;
            targetVol.transitTotal = transitResume.transitTotal;
            targetVol.routeWaypoints = Array.isArray(transitResume.routeWaypoints)
              ? transitResume.routeWaypoints.slice()
              : [];
            targetVol.transitStaminaCost = transitResume.transitStaminaCost || 0;
          } else {
            targetVol.status = 'ready';
            targetVol.assignedTileId = null;
            targetVol.assistingPatientId = null;
          }
        } else if (transitResume && transitResume.transitRemaining > 0) {
          targetVol.status = transitResume.mode;
          targetVol.assignedTileId = transitResume.assignedTileId;
          targetVol.transitRemaining = transitResume.transitRemaining;
          targetVol.transitTotal = transitResume.transitTotal;
          targetVol.routeWaypoints = Array.isArray(transitResume.routeWaypoints)
            ? transitResume.routeWaypoints.slice()
            : [];
          targetVol.transitStaminaCost = transitResume.transitStaminaCost || 0;
          targetVol.returningForThDuty = Boolean(transitResume.returningForThDuty);
        } else {
          targetVol.transitRemaining = 0;
          targetVol.transitTotal = 0;
          targetVol.transitStaminaCost = 0;
          targetVol.routeWaypoints = [];
          targetVol.returningForThDuty = false;
          if (isCleared || (transitResume && transitResume.mode === 'returning_th')) {
            targetVol.status = 'ready';
            targetVol.assignedTileId = null;
          } else {
            targetVol.status = 'assigned';
            targetVol.assignedTileId = tile.id;
          }
        }

        targetVol.rtbReason = null;
        if (!isFunny && penalties) {
          targetVol.injuredInField = true;
          if (!targetVol.tempPenalties) {
            targetVol.tempPenalties = { travelSpeed: 0, searchSpeed: 0, capability: 0 };
          }
          targetVol.tempPenalties.travelSpeed += penalties.travelSpeed || 0;
          targetVol.tempPenalties.searchSpeed += penalties.searchSpeed || 0;
          targetVol.tempPenalties.capability += penalties.capability || 0;
          appendMissionRadioLog(
            `IC Override (-${overrideCost} Inf): Kept ${targetVol.name} pushing through injury in ${tile.id} (${penaltyText}).`
          );
        } else {
          appendMissionRadioLog(
            `IC Override (-${overrideCost} Inf): Persuaded ${targetVol.name} to stay on task in ${tile.id}.`
          );
        }

        if (transitResume && transitResume.mode === 'extracting' && transitResume.extractingPatientId) {
          const extPat = (state.missionState.patients || []).find((p) => p.id === transitResume.extractingPatientId);
          if (extPat) syncPatientExtractionEta(extPat);
        }

        const firstReady = state.commanderState.roster.find((v) => v.status === 'ready');
        state.selectedVolunteerId = firstReady ? firstReady.id : null;
        renderSearchScreen();
        return 'auto_resume';
      }

      // Standard acknowledgement: pull the searcher out of the field to HQ (with mid-carry setback safety)
      const droppedPatientId = targetVol.extractingPatientId || (transitResume?.mode === 'extracting' ? transitResume.extractingPatientId : null);
      targetVol.status = 'injured';
      targetVol.rtbReason = isFunny ? 'pulled_out' : 'injured';
      targetVol.assignedTileId = null;
      targetVol.extractingPatientId = null;
      targetVol.assistingPatientId = null;
      targetVol.location = 'HQ';
      targetVol.transitRemaining = 0;
      targetVol.transitTotal = 0;
      targetVol.transitStaminaCost = 0;
      targetVol.routeWaypoints = [];
      targetVol.returningForThDuty = false;
      targetVol.thDutyRemaining = 0;
      updateSearchStatus(-12);
      if (isFunny && icReply) {
        appendMissionRadioLog(`IC → ${targetVol.name}: ${icReply.fullLine}`);
      } else {
        appendMissionRadioLog(
          `IC → ${targetVol.name}: ${choiceId === 'understood_rtb' ? 'Understood' : 'Copy'}, ${isFunny ? 'Pulled Out - RTB' : 'Injured - RTB'}.`
        );
      }

      let holdForDroppedPatient = false;
      if (droppedPatientId) {
        const extPat = (state.missionState.patients || []).find(
          (p) => p.id === droppedPatientId && p.status === 'extracting'
        );
        if (extPat) {
          extPat.carrierIds = (extPat.carrierIds || []).filter((id) => id !== targetVol.id);
          if (extPat.carrierIds.length > 0) {
            syncPatientExtractionEta(extPat);
            const remNames = extPat.carrierIds
              .map((id) => state.commanderState.roster.find((r) => r.id === id)?.name)
              .filter(Boolean)
              .join(' & ');
            appendMissionRadioLog(
              `${remNames} continuing ${extPat.name}'s carry (new ETA ${formatDuration(extPat.extractionEtaMinutes)}).`
            );
          } else {
            extPat.status = 'located';
            extPat.extractionRoute = [];
            extPat.extractionStepIndex = 0;
            extPat.extractionStepProgress = 0;
            extPat.extractionEtaMinutes = 0;
            holdForDroppedPatient = true;
            const holdTile = extPat.currentTileId || extPat.tileId;
            appendMissionRadioLog(
              `${extPat.name} stabilized at ${holdTile} — awaiting pickup!`
            );
            showToast(`${extPat.name} stabilized at ${holdTile} — awaiting pickup!`);
          }
        }
      }

      const firstReady = state.commanderState.roster.find((v) => v.status === 'ready');
      state.selectedVolunteerId = firstReady ? firstReady.id : null;
      renderSearchScreen();
      if (holdForDroppedPatient) return 'hold';
      return choiceId === 'understood_rtb' ? 'auto_resume' : 'hold';
    }
  };

  return { isFunny, story, logLine, alert };
}

/**
 * Computes the very-low Trailhead arrival setback probability (0% on Easy starter calls,
 * CAP-scaled 0.8%–2.4%, nudged slightly in severe weather/night, capped <= 3.5%).
 */
function getTrailheadEntryRisk(vol) {
  if (!state.commanderState || !state.missionState) return 0;
  if (state.commanderState.difficulty !== 'hard' && !state.commanderState.firstMissionDone) {
    return 0;
  }
  const effectiveCap = Math.max(1, Math.min(5, Math.round(getEffectiveVolunteerStats(vol).capability || 1)));
  const baseByCap = { 1: 0.024, 2: 0.020, 3: 0.016, 4: 0.012, 5: 0.008 };
  let risk = baseByCap[effectiveCap] ?? 0.016;
  const wxId = state.missionState.currentWeather?.id;
  if (wxId === 'storm' || wxId === 'winds') risk += 0.005;
  if (state.missionState.isNight && !hasEquipment('headlamps')) risk += 0.004;
  return Math.min(0.035, risk);
}

/**
 * Generates a Trailhead arrival pull-out transmission (75% funny/personal, 25% minor TH injury)
 * displaying Trailhead (TH) with full Influence Stay-in-Field override support.
 */
function generateTrailheadPullOutTransmission(vol, resumeAsThDuty = false) {
  const volId = vol.id;
  const volName = vol.name;
  const volGender = (vol.gender === 'male' || vol.gender === 'female')
    ? vol.gender
    : inferGenderFromName(volName);
  const isFunny = Math.random() < 0.75;

  let story = '';
  let overrideCost = 1;
  let penalties = null;
  let penaltyText = '';
  let overrideLabel = 'Stay in Field (-1 Inf)';
  let overrideSubtext = 'No stat penalties • Keep at Trailhead';

  let icReply = null;

  if (isFunny) {
    const standardFunny = RADIO_PULLOUT_STORIES.funny.filter(
      (entry) => entry.gender === 'neutral' || (volGender && entry.gender === volGender)
    );
    const thPool = [...RADIO_TRAILHEAD_PULLOUTS.funny, ...standardFunny];
    const activeThPool = thPool.length > 0 ? thPool : RADIO_TRAILHEAD_PULLOUTS.funny;
    const matureThPool = activeThPool.filter((entry) => entry && typeof entry.matureBuild === 'function');
    if (shouldUseMatureVariant() && matureThPool.length > 0) {
      const chosenMature = pickNoRepeat(matureThPool, 'th_pullout_funny_mature');
      story = chosenMature.matureBuild('the Trailhead');
    } else {
      const chosenEntry = pickNoRepeat(activeThPool, 'th_pullout_funny_std');
      story = typeof chosenEntry === 'function' ? chosenEntry('the Trailhead') : chosenEntry.build('the Trailhead');
    }
    icReply = pickPullOutIcReply();
  } else {
    story = pickNoRepeat(RADIO_TRAILHEAD_PULLOUTS.injuries, 'th_pullout_injury')();
    overrideCost = 4;
    penalties = { travelSpeed: 1, searchSpeed: 1, capability: 0 };
    penaltyText = '-1 TRV, -1 SRC';
    overrideLabel = `Push Through (-${overrideCost} Inf)`;
    overrideSubtext = `Injured in field: ${penaltyText} (this mission)`;
  }

  const tag = isFunny ? 'Pulled Out - RTB' : 'Injured - RTB (TH)';
  if (state.missionState?.telemetry) {
    if (isFunny) state.missionState.telemetry.pullOutsFunny = (state.missionState.telemetry.pullOutsFunny || 0) + 1;
    else state.missionState.telemetry.injuries = (state.missionState.telemetry.injuries || 0) + 1;
    state.missionState.telemetry.transitSetbacks = (state.missionState.telemetry.transitSetbacks || 0) + 1;
  }
  const logLine = `${volName} (Trailhead, ${tag}): "${story}"`;
  const alert = {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: isFunny ? 'pullout_funny' : 'pullout_injury',
    callerLabel: 'Unit Callsign',
    callerDisplay: `${volName} — Trailhead (TH)`,
    statusLabel: 'CREW PULL-OUT',
    statusTone: isFunny ? 'amber' : 'rose',
    metaLabel: isFunny ? 'NON-INJURY • TH' : 'MINOR INJURY • TH',
    message: story,
    choices: [
      {
        id: 'override_stay',
        label: overrideLabel,
        subtext: overrideSubtext,
        influenceCost: overrideCost,
        style: 'override',
        resume: true
      },
      { id: 'copy_rtb', label: icReply ? icReply.pauseLabel : 'Copy — RTB', style: 'secondary', resume: false },
      { id: 'understood_rtb', label: icReply ? icReply.resumeLabel : 'Understood — RTB', style: 'primary', resume: true }
    ],
    context: {
      volunteerId: volId,
      volunteerName: volName,
      tileId: 'TH',
      isFunny,
      overrideCost,
      penalties
    },
    onChoice: (choiceId) => {
      if (!state.commanderState || !state.missionState) return;
      const targetVol = state.commanderState.roster.find((v) => v.id === volId);
      if (!targetVol) return;

      if (choiceId === 'override_stay') {
        const curInf = state.commanderState.influence || 0;
        if (curInf < overrideCost) return false;

        state.commanderState.influence = Math.max(0, curInf - overrideCost);
        state.commanderState.rank = getCommanderRank(state.commanderState.influence).title;
        if (state.missionState?.telemetry) {
          state.missionState.telemetry.influenceOverrides = (state.missionState.telemetry.influenceOverrides || 0) + 1;
        }

        targetVol.location = 'TH';
        targetVol.assignedTileId = null;
        targetVol.transitRemaining = 0;
        targetVol.transitTotal = 0;
        targetVol.transitStaminaCost = 0;
        targetVol.routeWaypoints = [];
        targetVol.returningForThDuty = false;
        targetVol.rtbReason = null;

        if (!isFunny && penalties) {
          targetVol.injuredInField = true;
          if (!targetVol.tempPenalties) {
            targetVol.tempPenalties = { travelSpeed: 0, searchSpeed: 0, capability: 0 };
          }
          targetVol.tempPenalties.travelSpeed += penalties.travelSpeed || 0;
          targetVol.tempPenalties.searchSpeed += penalties.searchSpeed || 0;
          targetVol.tempPenalties.capability += penalties.capability || 0;
          appendMissionRadioLog(
            `IC Override (-${overrideCost} Inf): Kept ${targetVol.name} pushing through minor TH injury (${penaltyText}).`
          );
        } else {
          appendMissionRadioLog(
            `IC Override (-${overrideCost} Inf): Persuaded ${targetVol.name} to stay on mission at Trailhead.`
          );
        }

        if (resumeAsThDuty && canStartThDuty(targetVol, targetVol.id)) {
          const dutyMins = CONFIG.TH_INTEL_DUTY_MINUTES ?? 30;
          targetVol.status = 'th_duty';
          targetVol.thDutyRemaining = dutyMins;
          appendMissionRadioLog(`${targetVol.name} proceeded into Trailhead Duty (${dutyMins}m).`);
        } else {
          targetVol.status = 'ready';
          state.selectedVolunteerId = targetVol.id;
        }
        renderSearchScreen();
        return 'auto_resume';
      }

      // Standard acknowledgement: pull the searcher out to HQ
      targetVol.status = 'injured';
      targetVol.rtbReason = isFunny ? 'pulled_out' : 'injured';
      targetVol.assignedTileId = null;
      targetVol.location = 'HQ';
      targetVol.transitRemaining = 0;
      targetVol.transitTotal = 0;
      targetVol.transitStaminaCost = 0;
      targetVol.routeWaypoints = [];
      targetVol.returningForThDuty = false;
      targetVol.thDutyRemaining = 0;
      updateSearchStatus(-12);
      if (isFunny && icReply) {
        appendMissionRadioLog(`IC → ${targetVol.name}: ${icReply.fullLine}`);
      } else {
        appendMissionRadioLog(
          `IC → ${targetVol.name}: ${choiceId === 'understood_rtb' ? 'Understood' : 'Copy'}, ${isFunny ? 'Pulled Out - RTB' : 'Injured - RTB'}.`
        );
      }

      const firstReady = state.commanderState.roster.find((v) => v.status === 'ready');
      state.selectedVolunteerId = firstReady ? firstReady.id : null;
      renderSearchScreen();
      return choiceId === 'understood_rtb' ? 'auto_resume' : 'hold';
    }
  };

  return { isFunny, story, logLine, alert };
}

/**
 * Single quadrant-entry transit risk roll (30% of effective hourly risk, halved on Easy starter calls).
 */
function rollQuadrantEntryRisk(vol, enteredTile) {
  if (!vol || !enteredTile) return false;
  let entryRisk = getEffectiveHourlyRisk(vol, enteredTile) * 0.30;
  if (state.commanderState?.difficulty !== 'hard' && !state.commanderState?.firstMissionDone) {
    entryRisk *= 0.50;
  }
  return Math.random() < entryRisk;
}

/**
 * Generates a NOAA Weather Radio Alert payload for #modal-radio-alert when
 * procedural mission weather shifts.
 */
export function generateWeatherAlert(weather, locationName) {
  const wx = weather || WEATHER_TYPES[0];
  const loc = locationName || 'local';
  const bulletin = NOAA_WEATHER_BULLETINS[wx.id] || {
    statusLabel: 'WEATHER ADVISORY',
    statusTone: 'sky',
    buildBody: (area) => `Affected Area: ${area} backcountry corridor. Changing weather conditions reported across the operational sector (${wx.effectText}).`
  };

  return {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: 'noaa_weather',
    headerText: 'NOAA WEATHER RADIO // ALL HAZARDS',
    callerLabel: 'Broadcast Source',
    callerDisplay: 'NOAA Weather Alert',
    statusLabel: bulletin.statusLabel,
    statusTone: bulletin.statusTone,
    metaLabel: null,
    weatherBanner: `${wx.icon} ${wx.name} • ${wx.effectText}`,
    message: bulletin.buildBody(loc),
    rawBody: true,
    choices: [
      { id: 'copy', label: 'Copy', style: 'secondary', resume: false },
      { id: 'understood', label: 'Understood', style: 'primary', resume: true }
    ],
    context: {
      weatherId: wx.id,
      weatherName: wx.name,
      effectText: wx.effectText,
      location: loc
    }
  };
}

/**
 * Orders a crew member to take a Quick Rest (20m, +1.0 STM) or Full Rest (90m, max STM).
 * If resumeTileId is provided, they will automatically transition into searching that quadrant once rest ends.
 */
export function orderCrewRest(volId, restType, resumeTileId = null) {
  if (!state.commanderState || !state.missionState) return false;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol || vol.status === 'injured' || vol.status === 'resting') return false;

  const maxStm = vol.maxStamina || 4;
  const curStm = Number.isFinite(Number(vol.currentStamina)) ? Number(vol.currentStamina) : maxStm;
  if (curStm >= maxStm - 0.01) {
    showToast(`${vol.name} is already at full stamina.`);
    return false;
  }

  markCrewOrderIssued();
  const isFull = restType === 'full';
  const restMins = isFull ? (CONFIG.REST_FULL_MINUTES || 90) : (CONFIG.REST_QUICK_MINUTES || 20);
  const targetStm = isFull ? maxStm : Math.min(maxStm, curStm + (CONFIG.REST_QUICK_GAIN || 1.0));

  vol.status = 'resting';
  vol.assignedTileId = null;
  vol.transitRemaining = 0;
  vol.transitTotal = 0;
  vol.transitStaminaCost = 0;
  vol.routeWaypoints = [];
  vol.restType = isFull ? 'full' : 'quick';
  vol.restMinutesRemaining = restMins;
  vol.restResumeTileId = resumeTileId || null;
  vol.restStaminaTarget = targetStm;
  vol.restGainPerMin = (targetStm - curStm) / Math.max(1, restMins);
  if (state.missionState?.telemetry) {
    state.missionState.telemetry.restsTaken = (state.missionState.telemetry.restsTaken || 0) + 1;
  }

  if (!resumeTileId) {
    state.pendingAssignment = null;
    appendMissionRadioLog(
      `${vol.name} ordered to ${isFull ? 'Full Rest (1h 30m)' : 'Quick Rest (20m)'} at ${vol.location || 'TH'}.`
    );
    const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
    state.selectedVolunteerId = nextReady ? nextReady.id : null;
    renderSearchScreen();
  }
  return true;
}

/**
 * Generates an Arrival Radio Check-In alert payload when a searcher reaches their target quadrant.
 */
export function generateArrivalCheckIn(vol, tile) {
  const maxStm = vol.maxStamina || 4;
  const curStm = Number.isFinite(Number(vol.currentStamina)) ? Number(vol.currentStamina) : maxStm;
  const isTired = curStm <= (CONFIG.STAMINA_LOW_THRESHOLD ?? 1.5);
  const isFullStamina = curStm >= maxStm - 0.01;
  const story = pickNoRepeat(
    isTired ? RADIO_ARRIVAL_STORIES.tired : RADIO_ARRIVAL_STORIES.fresh,
    isTired ? 'arrival_tired' : 'arrival_fresh'
  )(tile.id);
  const logLine = `${vol.name} arrived at ${tile.id} (STM ${curStm.toFixed(1)}/${maxStm}) — awaiting search order.`;

  const alert = {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: 'sector_arrival',
    layout: 'arrival',
    headerText: 'VHF CH 16 // SECTOR ARRIVAL',
    callerName: vol.name,
    quadrant: tile.id,
    statusLabel: 'ON SECTOR',
    statusTone: isTired ? 'amber' : 'sky',
    metaLabel: `STM ${curStm.toFixed(1)}/${maxStm}`,
    message: story,
    choices: [
      { id: 'start_search', label: 'Start Searching', style: 'primary', role: 'start_search' },
      { id: 'rest_quick', label: 'Rest 20m (+1 STM)', style: 'secondary', role: 'rest', disabled: isFullStamina },
      { id: 'rest_full', label: 'Full Rest 1h 30m', style: 'secondary', role: 'rest', disabled: isFullStamina },
      { id: 'hold_orders', label: 'Hold for Orders', style: 'secondary', role: 'hold' }
    ],
    context: {
      volunteerId: vol.id,
      volunteerName: vol.name,
      tileId: tile.id,
      currentStamina: curStm,
      maxStamina: maxStm
    },
    onChoice: (choiceId) => {
      if (!state.commanderState || !state.missionState) return 'hold';
      const targetVol = state.commanderState.roster.find((v) => v.id === vol.id);
      const targetTile = state.missionState.tiles.find((t) => t.id === tile.id);
      if (!targetVol || !targetTile) return 'hold';

      if (choiceId === 'start_search') {
        if (targetTile.cleared) {
          targetVol.status = 'ready';
          targetVol.assignedTileId = null;
          targetVol.location = tile.id;
          renderSearchScreen();
          return 'hold';
        }
        targetVol.status = 'assigned';
        targetVol.assignedTileId = tile.id;
        targetVol.transitRemaining = 0;
        targetVol.transitTotal = 0;
        targetVol.transitStaminaCost = 0;
        targetVol.location = tile.id;
        targetVol.routeWaypoints = [];
        appendMissionRadioLog(`IC → ${targetVol.name}: Cleared to start searching ${tile.id}.`);
        renderSearchScreen();
        return 'auto_resume';
      }

      if (choiceId === 'rest_quick' || choiceId === 'rest_full') {
        const cur = Number.isFinite(Number(targetVol.currentStamina)) ? Number(targetVol.currentStamina) : maxStm;
        if (cur >= (targetVol.maxStamina || maxStm) - 0.01) return false;
        const rType = choiceId === 'rest_full' ? 'full' : 'quick';
        orderCrewRest(targetVol.id, rType, targetTile.cleared ? null : tile.id);
        appendMissionRadioLog(
          `IC → ${targetVol.name}: Take a ${rType === 'full' ? '1h 30m full rest' : '20m quick rest'} at ${tile.id}${targetTile.cleared ? '.' : ', then begin searching.'}`
        );
        renderSearchScreen();
        return 'auto_resume';
      }

      // Hold for Orders: set ready at quadrant and keep clock paused
      targetVol.status = 'ready';
      targetVol.assignedTileId = null;
      targetVol.location = tile.id;
      targetVol.transitRemaining = 0;
      targetVol.routeWaypoints = [];
      state.selectedVolunteerId = targetVol.id;
      state.holdRequestedInBatch = true;
      appendMissionRadioLog(`IC → ${targetVol.name}: Hold position at ${tile.id} and await orders.`);
      renderSearchScreen();
      return 'hold';
    }
  };

  return { story, logLine, alert };
}

/**
 * Clears any queued or active incoming radio pop-up alerts and pending mission-end transitions.
 */
export function clearRadioAlerts() {
  state.radioAlertQueue = [];
  state.activeRadioAlert = null;
  state.pendingMissionEnd = null;
  state.holdRequestedInBatch = false;
  hideRadioAlertModal();
}

/**
 * Enqueues one or more radio alerts and opens the modal if none is currently displayed.
 */
export function enqueueRadioAlerts(alerts) {
  if (!Array.isArray(alerts) || alerts.length === 0) return;
  state.radioAlertQueue.push(...alerts);
  if (!state.activeRadioAlert) {
    showNextRadioAlert();
  } else {
    updateRadioAlertQueuePill();
  }
}

/**
 * Pops the next queued transmission and displays it via #modal-radio-alert.
 */
export function showNextRadioAlert() {
  if (state.radioAlertQueue.length === 0) {
    state.activeRadioAlert = null;
    hideRadioAlertModal();
    return;
  }

  const alert = state.radioAlertQueue.shift();
  state.activeRadioAlert = alert;
  renderActiveRadioAlert(alert);
}

/**
 * Returns all active mission searchers currently sitting idle/available for orders ('ready').
 * Never counts mobilizing, traveling, searching, resting, or RTB/sidelined crew.
 */
export function getIdleSearchers() {
  if (!state.commanderState || !Array.isArray(state.commanderState.roster)) return [];
  return state.commanderState.roster.filter((v) => v.status === 'ready');
}

/**
 * Soft-lock safeguard delegates to shared mapEngine.hasPendingCrewTasks().
 */
export function hasUnassignedUnclearedTiles() {
  return hasPendingCrewTasks();
}

function getBlockingIdleSearchers() {
  return hasPendingCrewTasks() ? getIdleSearchers() : [];
}

/**
 * Shared safety guardrail verifying whether it is safe to auto-resume the mission clock
 * after a radio alert is dismissed via a primary "resume" button.
 */
export function canResumeMissionClock() {
  if (!state.missionState || !state.commanderState) return false;
  if (state.executionTimer !== null) return false;
  if (state.activeRadioAlert || state.radioAlertQueue.length > 0) return false;
  if (state.pendingMissionEnd) return false;

  const patients = state.missionState.patients || [];
  const anyActivePatient = patients.some(isPatientActive);
  if (!anyActivePatient) return false;

  const anyHealthy = state.commanderState.roster.some((v) => v.status !== 'injured');
  if (!anyHealthy) return false;

  if (getBlockingIdleSearchers().length > 0) return false;

  return state.commanderState.roster.some(
    (v) =>
      (v.status === 'assigned' && v.assignedTileId) ||
      v.status === 'resting' ||
      v.status === 'returning_th' ||
      v.status === 'th_duty' ||
      v.status === 'extracting' ||
      v.status === 'assisting_extract'
  );
}

/**
 * Structured response handler for #modal-radio-alert buttons.
 * Enforces unified Pause ("Copy" / "Hold") vs. Auto-Resume ("Understood" / "Start Searching" / Override) rules.
 */
export function handleRadioAlertChoice(choiceId) {
  const current = state.activeRadioAlert;
  if (!current) return;

  const matchedChoice = Array.isArray(current.choices)
    ? current.choices.find((c) => c.id === choiceId)
    : null;

  let result = matchedChoice?.resume === true ? 'auto_resume' : 'hold';
  if (typeof current.onChoice === 'function') {
    const cbRes = current.onChoice(choiceId, current);
    if (cbRes === false) return;
    if (cbRes === 'auto_resume' || cbRes === 'hold') {
      result = cbRes;
    }
  }

  if (result !== 'auto_resume') {
    state.holdRequestedInBatch = true;
  }

  state.activeRadioAlert = null;

  if (state.radioAlertQueue.length > 0) {
    showNextRadioAlert();
    return;
  }

  const shouldAutoResume = !state.holdRequestedInBatch && result === 'auto_resume';
  state.holdRequestedInBatch = false;
  hideRadioAlertModal();

  if (state.pendingMissionEnd) {
    const endCfg = state.pendingMissionEnd;
    state.pendingMissionEnd = null;
    if (endCfg.delayMs > 0) {
      setTimeout(() => endMission(endCfg.outcome, endCfg.reason), endCfg.delayMs);
    } else {
      endMission(endCfg.outcome, endCfg.reason);
    }
    return;
  }

  // Re-evaluate healthy crew after all pull-out override choices are resolved
  if (state.missionState && state.commanderState) {
    const anyHealthy = state.commanderState.roster.some((v) => v.status !== 'injured');
    if (!anyHealthy) {
      const rescuedCount = (state.missionState.patients || []).filter((p) => p.status === 'rescued').length;
      if (rescuedCount > 0) {
        endMission('partial', 'injured_partial');
      } else {
        endMission('fail', 'injured');
      }
      return;
    }

    // Safely auto-resume mission clock when requested and no crew member is left idle
    if (shouldAutoResume) {
      if (canResumeMissionClock()) {
        toggleExecuteMission();
      } else {
        const blockingIdle = getBlockingIdleSearchers();
        if (blockingIdle.length > 0) {
          const idleVol = blockingIdle[0];
          state.selectedVolunteerId = idleVol.id;
          state.pendingAssignment = null;
          renderSearchScreen();
          pulseIdleCrewCard(idleVol.id);
          showToast(
            blockingIdle.length === 1
              ? `Clock paused — ${idleVol.name} is still Ready for orders.`
              : `Clock paused — ${idleVol.name} (+${blockingIdle.length - 1} more) still Ready for orders.`
          );
        }
      }
    }
  }
}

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
  const nightLog = isNight
    ? (hasEquipment('headlamps')
        ? `NIGHT OPERATION: Advanced Headlamps active (-10% Search, +15% Risk, normal travel). ${openNightCue || ''}`.trim()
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

export function updateSearchStatus(delta) {
  if (!state.missionState) return;
  state.missionState.searchStatus = Math.max(0, Math.min(100, state.missionState.searchStatus + delta));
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

export function stopExecutionLoop() {
  if (state.executionTimer !== null) {
    clearInterval(state.executionTimer);
    state.executionTimer = null;
  }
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

/**
 * Finalizes the mission (full, partial, or fail), tracks outcomeReason and consecutive
 * failure strikes, applies escalating Agency penalties, saves (or clears on termination),
 * and opens the After-Action Debrief.
 */
export function endMission(outcomeOrBool, reason) {
  stopExecutionLoop();
  clearRadioAlerts();
  const outcome = outcomeOrBool === true ? 'full' : outcomeOrBool === false ? 'fail' : outcomeOrBool;
  const rep = state.missionState.report;
  const patients = state.missionState.patients || [];
  const totalPatients = Math.max(1, patients.length);
  const rescuedCount = patients.filter((p) => p.status === 'rescued').length;
  // Record lossStage for any unresolved patients on timeout/abort/sidelined mission end
  patients.forEach((p) => {
    if (p.status === 'missing' && !p.lossStage) p.lossStage = 'search';
    else if ((p.status === 'located' || p.status === 'extracting') && !p.lossStage) p.lossStage = 'extraction';
  });
  const extractionLosses = patients.filter((p) => p.status !== 'rescued' && p.lossStage === 'extraction').length;
  const searchLosses = patients.filter((p) => p.status !== 'rescued' && p.lossStage === 'search').length;

  const outcomeReason = outcome === 'full'
    ? 'full_success'
    : outcome === 'partial'
      ? 'partial_success'
      : reason === 'injured'
        ? 'crew_sidelined'
        : extractionLosses > 0
          ? 'extraction_expired'
          : 'timer_expired';

  const cmd = state.commanderState;
  const isNight = Boolean(state.missionState?.isNight || rep.isNight);
  const standingStep = isNight ? 2 : 1;
  const wasFirstMission = !cmd.firstMissionDone;
  const previousStreak = cmd.consecutiveFailures || 0;
  const maxStanding = CONFIG.AGENCY_STANDING_MAX ?? 15;
  const previousStanding = Number.isFinite(Number(cmd.agencyStanding))
    ? Math.max(CONFIG.AGENCY_STANDING_MIN ?? 0, Math.min(maxStanding, Math.round(Number(cmd.agencyStanding))))
    : (CONFIG.AGENCY_STANDING_START ?? 3);
  const maxStrikes = CONFIG.MAX_CONSECUTIVE_FAILURES || 4;
  const stationLvl = cmd.station?.level || 1;

  cmd.firstMissionDone = true;
  cmd.dispatchRefreshedThisCycle = false;
  cmd.patientsRescued = (cmd.patientsRescued || 0) + rescuedCount;

  let pay = rep.failPay;
  let inf = 0;
  let graceTriggered = false;
  let standingDelta = 0;
  let standingAtMax = false;

  if (outcome === 'full') {
    pay = rep.successPay;
    inf = rep.influenceReward;
    cmd.missionsCompleted = (cmd.missionsCompleted || 0) + 1;
    cmd.consecutiveFailures = 0;
    const nextStanding = Math.min(maxStanding, previousStanding + standingStep);
    standingDelta = nextStanding - previousStanding;
    standingAtMax = previousStanding >= maxStanding;
    cmd.agencyStanding = nextStanding;
  } else if (outcome === 'partial' && rescuedCount > 0) {
    const ratio = rescuedCount / totalPatients;
    pay = Math.round((rep.failPay + (rep.successPay - rep.failPay) * ratio) / 10) * 10;
    inf = Math.max(1, Math.round(rep.influenceReward * ratio));
    cmd.missionsCompleted = (cmd.missionsCompleted || 0) + 1;
    // Partial success holds both consecutiveFailures and agencyStanding steady
    cmd.agencyStanding = previousStanding;
    standingDelta = 0;
  } else {
    cmd.missionsFailed = (cmd.missionsFailed || 0) + 1;
    const nextStanding = Math.max(CONFIG.AGENCY_STANDING_MIN ?? 0, previousStanding - standingStep);
    standingDelta = nextStanding - previousStanding;
    cmd.agencyStanding = nextStanding;

    // Easy-Mode First-Failure Grace Rule: absorbs strike, fine, crew walkout, and Influence loss once
    if (cmd.difficulty !== 'hard' && !cmd.firstFailureGraceUsed) {
      graceTriggered = true;
      cmd.firstFailureGraceUsed = true;
    } else {
      cmd.consecutiveFailures = Math.min(maxStrikes, previousStreak + 1);
    }
  }

  // Capture pre-walkout crew composition for immutable Playtest Report snapshot
  const crewCountsSnapshot = {
    total: cmd.roster.length,
    paid: cmd.roster.filter((v) => v.type === 'employee').length,
    vol: cmd.roster.filter((v) => v.type !== 'employee').length
  };

  // Snapshot mission crew statuses before resetting roster for After-Action Debrief
  const crewSummary = cmd.roster.map((v) => {
    let finalStatus = 'active';
    if (v.status === 'injured') {
      finalStatus = v.rtbReason === 'pulled_out' ? 'pulled_out_rtb' : 'injured_rtb';
    } else if (v.injuredInField) {
      finalStatus = 'injured_in_field';
    }
    return {
      name: v.name,
      type: v.type,
      role: v.role || 'Local Volunteer',
      finalStatus
    };
  });
  const injuredRtbCount = crewSummary.filter((c) => c.finalStatus === 'injured_rtb').length;
  const pulledOutRtbCount = crewSummary.filter((c) => c.finalStatus === 'pulled_out_rtb').length;

  // Reset field crew statuses, full stamina, and baseline stats before Strike 3 evaluation
  cmd.roster.forEach((v) => {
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
    v.status = 'ready';
    v.rtbReason = null;
    v.didThIntelDuty = false;
    v.thDutyRemaining = 0;
    v.returningForThDuty = false;
    v.extractingPatientId = null;
    v.assistingPatientId = null;
    v.loggedCarryExhaustion = false;
    v.assignedTileId = null;
    v.location = 'HQ';
    v.transitRemaining = 0;
    v.transitTotal = 0;
    v.hqLegHours = 0;
    v.routeWaypoints = [];
    v.injuredInField = false;
    delete v.tempPenalties;
  });
  state.pendingAssignment = null;
  state.inspectedTileId = null;

  // Standing 10 (+10% Mission Money Bonus — includes the mission that reaches Standing 10)
  const standingPayBonus = (cmd.agencyStanding >= (CONFIG.AGENCY_STANDING_PAY_BONUS_MIN ?? 10) && pay > 0)
    ? Math.round(pay * 0.10)
    : 0;

  // Allow negative money (debt): add pay + standing bonus without clamping to $0
  cmd.money = (cmd.money || 0) + pay + standingPayBonus;

  const strikes = cmd.consecutiveFailures || 0;
  let fineAmount = 0;
  let infDelta = inf;
  let departedCrew = null;
  let nearWalkoutCrew = null;
  let terminated = false;
  let terminationReason = null;
  const penaltyNotes = [];

  if (outcome === 'full' || (outcome === 'partial' && rescuedCount > 0)) {
    cmd.influence = Math.max(0, (cmd.influence || 0) + inf);
  } else if (graceTriggered) {
    infDelta = 0;
    penaltyNotes.push(
      `First-Failure Grace (Easy Mode): SAR Agency Standing ${standingDelta} as a warning. No strike, fine, or Influence loss applied — future failures carry full strikes and penalties.`
    );
  } else {
    const extraNightInf = isNight ? 1 : 0;
    const fineMult = isNight ? 1.5 : 1.0;

    // Escalating 4-strike consecutive failure consequences (with Night Ops +50% fines & -1 extra Inf)
    if (strikes === 1) {
      const infLoss = Math.min(cmd.influence || 0, 1 + extraNightInf);
      cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
      infDelta = -infLoss;
      penaltyNotes.push('Strike 1 of 4: Formal Agency warning placed on your command file.');
      if (infLoss > 0) penaltyNotes.push(`-${infLoss} Influence (${isNight ? 'Agency dip + Night Ops penalty' : 'Agency confidence dip'}).`);
    } else if (strikes === 2) {
      const rawFine = Math.round((150 + (stationLvl - 1) * 100) * fineMult);
      fineAmount = rawFine;
      cmd.money -= fineAmount;
      const infLoss = Math.min(cmd.influence || 0, 2 + extraNightInf);
      cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
      infDelta = -infLoss;
      penaltyNotes.push(
        `Strike 2 of 4: Agency Oversight Fine (-$${fineAmount.toLocaleString()}${isNight ? ', +50% Night Ops' : ''}) deducted from unit funds${cmd.money < 0 ? ' (account now in debt)' : ''}.`
      );
      if (infLoss > 0) penaltyNotes.push(`-${infLoss} Influence (${isNight ? 'oversight + Night Ops penalty' : 'oversight penalty'}).`);
    } else if (strikes === 3) {
      if (cmd.roster.length > 1) {
        const volPool = cmd.roster.filter((m) => m.type !== 'employee');
        const quitter = volPool.length > 0 ? pick(volPool) : pick(cmd.roster);
        cmd.roster = cmd.roster.filter((m) => m.id !== quitter.id);
        departedCrew = {
          name: quitter.name,
          role: quitter.type === 'employee' ? (quitter.role || 'SAR Specialist') : 'Local Volunteer'
        };
        const infLoss = Math.min(cmd.influence || 0, 2 + extraNightInf);
        cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
        infDelta = -infLoss;
        penaltyNotes.push(`Strike 3 of 4 (Morale Crisis): ${departedCrew.name} (${departedCrew.role}) resigned and walked off the roster.`);
        if (infLoss > 0) penaltyNotes.push(`-${infLoss} Influence (${isNight ? 'morale + Night Ops penalty' : 'roster morale breakdown'}).`);
      } else {
        // Soft-lock safeguard: never drop roster to 0
        nearWalkoutCrew = cmd.roster[0]?.name || 'Your last volunteer';
        const rawFine = Math.round((200 + (stationLvl - 1) * 100) * fineMult);
        fineAmount = rawFine;
        cmd.money -= fineAmount;
        const infLoss = Math.min(cmd.influence || 0, 3 + extraNightInf);
        cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
        infDelta = -infLoss;
        penaltyNotes.push(
          `Strike 3 of 4 (Final Warning): ${nearWalkoutCrew} nearly walked out over safety concerns. Agency Probation Fine (-$${fineAmount.toLocaleString()}${isNight ? ', +50% Night Ops' : ''}) deducted${cmd.money < 0 ? ' (account now in debt)' : ''}.`
        );
        if (infLoss > 0) penaltyNotes.push(`-${infLoss} Influence (${isNight ? 'probation + Night Ops penalty' : 'probation penalty'}).`);
      }
    } else if (strikes >= maxStrikes) {
      const infLoss = Math.min(cmd.influence || 0, 4 + extraNightInf);
      cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
      infDelta = -infLoss;
      penaltyNotes.push(`Strike ${maxStrikes} of ${maxStrikes}: County SAR Oversight Board has permanently revoked your command.`);
    }

    if (isNight) {
      penaltyNotes.push('Night Operations Failure Stakes: -50% fail stipend, -2 SAR Agency Standing, -1 extra Influence, and +50% Strike 2+ oversight fines.');
    }
  }

  // Dual Game Over Termination Check: SAR Agency Standing 0/10 OR 4 Consecutive Failures
  const hitMaxStrikes = !graceTriggered && strikes >= maxStrikes;
  const hitZeroStanding = cmd.agencyStanding <= (CONFIG.AGENCY_STANDING_MIN ?? 0);
  if (hitMaxStrikes || hitZeroStanding) {
    terminated = true;
    terminationReason = (hitMaxStrikes && hitZeroStanding)
      ? 'both'
      : hitZeroStanding
        ? 'standing_zero'
        : 'consecutive_failures';
    if (hitZeroStanding) {
      penaltyNotes.push('SAR Agency Standing reached 0/15: County SAR Oversight Board has permanently revoked your command.');
    }
  }

  // First-Time Campaign Victory Check (SAR Agency Standing >= 15, non-repeating for Endless Mode)
  const victoryMin = CONFIG.AGENCY_STANDING_VICTORY_MIN ?? 15;
  const victoryJustAchieved = !terminated && cmd.agencyStanding >= victoryMin && !cmd.victoryAchieved;
  if (victoryJustAchieved) {
    cmd.victoryAchieved = true;
  }

  cmd.rank = getCommanderRank(cmd.influence).title;
  if (cmd.agencies && typeof cmd.agencies === 'object') {
    COUNTY_AGENCIES.forEach((def) => {
      if (!cmd.agencies[def.key]) {
        cmd.agencies[def.key] = { influence: 0, priority: false };
      }
      cmd.agencies[def.key].influence = Math.max(
        cmd.agencies[def.key].influence || 0,
        cmd.influence
      );
      if (cmd.influence >= def.threshold) {
        cmd.agencies[def.key].priority = true;
      }
    });
  }

  // After the first starter mission, replace the whole board with normal-scaling county reports
  if (wasFirstMission) {
    populateDispatchBoard();
  } else {
    state.dispatchReports = state.dispatchReports.filter((r) => r.id !== rep.id);
    const maxCalls = getMaxDispatchMissions();
    while (state.dispatchReports.length < maxCalls) {
      state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports));
    }
  }

  const brokeStreak = outcomeReason === 'full_success' && previousStreak > 0;
  const difficultyLabel = cmd.difficulty === 'hard' ? 'Hard Mode' : 'Easy Mode';
  const reviewContext = {
    townName: cmd.townName,
    commanderName: cmd.commanderName,
    difficultyLabel,
    rescuedCount,
    totalPatients,
    repType: rep.type,
    location: rep.location,
    previousStreak,
    outcomeReason,
    injuredRtbCount,
    pulledOutRtbCount,
    extractionLosses,
    searchLosses,
    wasFirstMission
  };

  let reviewPool;
  if (victoryJustAchieved) {
    reviewPool = AGENCY_ADMIN_REVIEWS.victory;
  } else if (graceTriggered && !terminated) {
    reviewPool = AGENCY_ADMIN_REVIEWS.first_failure_grace;
  } else if (wasFirstMission) {
    reviewPool = (outcome === 'full' || (outcome === 'partial' && rescuedCount > 0))
      ? AGENCY_ADMIN_REVIEWS.first_mission_pass
      : AGENCY_ADMIN_REVIEWS.first_mission_fail;
  } else if (brokeStreak) {
    reviewPool = AGENCY_ADMIN_REVIEWS.streak_broken;
  } else {
    reviewPool = AGENCY_ADMIN_REVIEWS[outcomeReason] || AGENCY_ADMIN_REVIEWS.timer_expired;
  }
  const adminQuote = pick(reviewPool)(reviewContext);
  const victoryCommendation = victoryJustAchieved
    ? pick(AGENCY_ADMIN_REVIEWS.victory)(reviewContext)
    : null;

  let terminationNotice = null;
  if (terminated) {
    const termPool = terminationReason === 'both'
      ? AGENCY_ADMIN_REVIEWS.termination_both
      : terminationReason === 'standing_zero'
        ? AGENCY_ADMIN_REVIEWS.termination_standing_zero
        : AGENCY_ADMIN_REVIEWS.termination;
    terminationNotice = pick(termPool)(reviewContext);
  }

  let adminBadge = 'COMMENDATION';
  let adminTone = 'emerald';
  if (terminated) {
    adminBadge = 'TERMINATION NOTICE';
    adminTone = 'rose';
  } else if (victoryJustAchieved) {
    adminBadge = 'CAMPAIGN VICTORY';
    adminTone = 'emerald';
  } else if (graceTriggered) {
    adminBadge = 'FIRST-FAILURE GRACE';
    adminTone = 'amber';
  } else if (outcomeReason === 'partial_success') {
    adminBadge = 'OPERATIONAL CAUTION';
    adminTone = 'amber';
  } else if (outcome === 'fail') {
    adminBadge = strikes >= 3 ? 'FINAL WARNING' : 'FORMAL REPRIMAND';
    adminTone = strikes >= 3 ? 'rose' : 'amber';
  }

  const tel = state.missionState.telemetry || {};
  const outcomeLabel = outcome === 'full'
    ? 'Full Success'
    : outcome === 'partial'
      ? 'Partial Success'
      : 'Failure';
  const missionSnapshot = {
    commander: {
      commanderName: cmd.commanderName || 'Commander',
      townName: cmd.townName || 'Unknown',
      difficulty: cmd.difficulty === 'hard' ? 'Hard' : 'Easy',
      hqLevel: cmd.station?.level || 1,
      agencyStanding: cmd.agencyStanding ?? (CONFIG.AGENCY_STANDING_START ?? 3),
      standingMax: CONFIG.AGENCY_STANDING_MAX ?? 15,
      standingDelta,
      strikes,
      maxStrikes,
      money: cmd.money || 0,
      influence: cmd.influence || 0,
      ownedEquipmentNames: EQUIPMENT_CATALOG.filter((item) => hasEquipment(item.id)).map((item) => item.name)
    },
    report: {
      type: rep.type || 'Unknown Incident',
      gridSize: state.missionState.gridSize || rep.gridSize || 4,
      isNight,
      location: rep.location || 'Backcountry',
      maxMinutes: rep.maxMinutes ?? Math.round((rep.maxHours ?? 12) * 60)
    },
    telemetry: {
      intelStart: tel.intelStart ?? (rep.intel || 0),
      weatherStart: tel.weatherStart || state.missionState.currentWeather?.name || 'Clear Skies',
      weatherEnd: tel.weatherEnd || state.missionState.currentWeather?.name || 'Clear Skies',
      restsTaken: tel.restsTaken || 0,
      pullOutsFunny: tel.pullOutsFunny || 0,
      injuries: tel.injuries || 0,
      transitSetbacks: tel.transitSetbacks || 0,
      influenceOverrides: tel.influenceOverrides || 0,
      thDutyRolls: Array.isArray(tel.thDutyRolls) ? [...tel.thDutyRolls] : [],
      litterAssists: tel.litterAssists || 0,
      agenciesCalled: Array.isArray(tel.agenciesCalled) ? [...tel.agenciesCalled] : [],
      idleOverridesUsed: tel.idleOverridesUsed || 0
    },
    intelEnd: state.missionState.intel || 0,
    minutesElapsed: state.missionState.minutesElapsed || 0,
    outcomeLabel,
    patients: patients.map((p) => ({
      name: p.name,
      severity: p.severity,
      carryTier: p.carryTier || 'assisted',
      status: p.status,
      lossStage: p.lossStage || null,
      tileId: p.tileId,
      currentTileId: p.currentTileId || p.tileId,
      minutesRemaining: p.minutesRemaining ?? 0,
      extractionMinutesRemaining: p.extractionMinutesRemaining ?? null
    })),
    crewCounts: crewCountsSnapshot,
    fullRadioLog: Array.isArray(state.missionState.fullRadioLog) ? [...state.missionState.fullRadioLog] : []
  };

  const debriefSummary = {
    outcome,
    reason,
    outcomeReason,
    isNight,
    pay,
    standingPayBonus,
    fineAmount,
    netPay: pay + standingPayBonus - fineAmount,
    infDelta,
    previousStreak,
    strikes,
    maxStrikes,
    brokeStreak,
    previousStanding,
    agencyStanding: cmd.agencyStanding,
    standingDelta,
    standingAtMax,
    victoryJustAchieved,
    victoryCommendation,
    graceTriggered,
    adminBadge,
    adminTone,
    adminQuote,
    penaltyNotes,
    departedCrew,
    nearWalkoutCrew,
    terminated,
    terminationReason,
    terminationNotice,
    crewSummary,
    injuredRtbCount,
    pulledOutRtbCount,
    extractionLosses,
    searchLosses,
    missionSnapshot
  };
  state.lastDebrief = debriefSummary;

  if (terminated) {
    clearSavedGame();
  } else {
    saveGame(false);
  }

  renderDebriefScreen(debriefSummary);
  showScreen('screen-debrief');
}

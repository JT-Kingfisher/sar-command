import {
  CONFIG,
  formatClockHHMM
} from '../config.js';
import {
  state
} from '../state.js';
import {
  getEffectiveTransitMinutes,
  findShortestPath,
  findShortestExtractionPath,
  estimateExtractionRemainingMinutes,
  computeRouteStaminaCost,
  isPatientActive,
  hasPendingCrewTasks,
  computeAssumedQuadrant
} from '../mapEngine.js';
import {
  updateRadioAlertQueuePill,
  hideRadioAlertModal,
  renderActiveRadioAlert
} from '../ui.js';

/* =======================================================
   ENGINE SHARED LEAF HELPERS (ZERO SIBLING IMPORTS)
   ======================================================= */
let resumeClockHandler = null;

/**
 * Registers the clock resume callback from simulation.js so radioAlerts.js can
 * auto-resume without creating a circular dependency.
 */
export function registerResumeClockHandler(fn) {
  resumeClockHandler = fn;
}

export function requestResumeMissionClock() {
  if (typeof resumeClockHandler === 'function') {
    resumeClockHandler();
  }
}

/**
 * Single source of truth for Litter Assist telemetry: counts each unique (searcherId, patientId)
 * assist strictly once so duplicate/canceled re-dispatches or link-ups never inflate Litter Assists.
 */
export function recordUniqueLitterAssist(volId, patientId) {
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
 * Counts how many searchers are currently running or queued en route specifically for TH Duty.
 * Prevents exceeding the 2-attempt per-mission cap via simultaneous queuing.
 */
export function getInFlightThDutyCount(excludeVolId = null) {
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
 * Recomputes and syncs a patient's live extraction ETA and remaining route onto all carriers.
 */
export function syncPatientExtractionEta(patient) {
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
export function retargetAssistantsForPatient(patient) {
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
 * Recomputes individual assumedTileId leads for every currently 'missing' patient
 * (clearing located/extracting/rescued/lost patients to null) and syncs missionState.assumedTileId.
 */
export function recalculateAllPatientAssumedTiles(excludeTileId = null) {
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
 * Formats an elapsed minute count as zero-padded [HH:MM] and prepends it to a
 * radio transcript line without ever double-prefixing.
 */
export function stampRadioLogLine(msg, elapsedMinutes = 0) {
  const text = String(msg ?? '').trim();
  if (!text) return '';
  if (/^\[\d{2,}:\d{2}\]\s/.test(text)) return text;
  return `[${formatClockHHMM(elapsedMinutes || 0)}] ${text}`;
}

/**
 * Appends a single entry to both the timestamped full mission transcript and the
 * uncluttered compact 2-line Field Radio Log preview.
 */
export function appendMissionRadioLog(msg) {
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

export function getBlockingIdleSearchers() {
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

export function updateSearchStatus(delta) {
  if (!state.missionState) return;
  state.missionState.searchStatus = Math.max(0, Math.min(100, state.missionState.searchStatus + delta));
}

export function stopExecutionLoop() {
  if (state.executionTimer !== null) {
    clearInterval(state.executionTimer);
    state.executionTimer = null;
  }
}

import {
  CONFIG,
  formatClockHHMM
} from '../config.js';
import {
  state
} from '../state.js';
import {
  getEffectiveTransitMinutes,
  getEffectiveVolunteerStats,
  findShortestPath,
  findShortestExtractionPath,
  estimateExtractionRemainingMinutes,
  computeRouteStaminaCost,
  isPatientActive,
  hasPendingCrewTasks,
  computeAssumedQuadrant,
  getBuddyPartner,
  isBuddyPaired,
  getBuddyPairMembers,
  isBuddyLead,
  getBuddyTeamLabel,
  getBuddyTeamEffectiveStats
} from '../mapEngine.js';

export {
  getBuddyPartner,
  isBuddyPaired,
  getBuddyPairMembers,
  isBuddyLead,
  getBuddyTeamLabel,
  getBuddyTeamEffectiveStats
};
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
 * Cleanly dissolves a Buddy Team link on both partners and optionally logs the reason.
 */
export function dissolveBuddyTeam(vol, logReason = null) {
  if (!vol) return null;
  const roster = state.commanderState?.roster || [];
  const partner = vol.buddyPartnerId
    ? roster.find((v) => v && v.id === vol.buddyPartnerId && v.id !== vol.id)
    : null;
  vol.buddyPartnerId = null;
  vol.pendingBuddyTargetId = null;
  if (partner) {
    if (partner.buddyPartnerId === vol.id) {
      partner.buddyPartnerId = null;
    }
    partner.pendingBuddyTargetId = null;
  }
  if (logReason) {
    appendMissionRadioLog(logReason);
  }
  return partner || null;
}

/**
 * Mirrors lockstep movement/order fields from the canonical Buddy Lead onto their partner.
 */
export function syncBuddyPartnerState(lead) {
  const partner = getBuddyPartner(lead);
  if (!partner) return null;
  partner.status = lead.status;
  partner.location = lead.location;
  partner.assignedTileId = lead.assignedTileId;
  partner.moveOnly = Boolean(lead.moveOnly);
  partner.transitRemaining = lead.transitRemaining;
  partner.transitTotal = lead.transitTotal;
  partner.routeWaypoints = Array.isArray(lead.routeWaypoints) ? lead.routeWaypoints.slice() : [];
  partner.transitStaminaCost = lead.transitStaminaCost;
  partner.returningForThDuty = Boolean(lead.returningForThDuty);
  partner.thDutyRemaining = lead.thDutyRemaining;
  partner.extractingPatientId = lead.extractingPatientId;
  partner.assistingPatientId = lead.assistingPatientId;
  partner.pendingBuddyTargetId = null;
  return partner;
}

/**
 * Selects which member of a Buddy Team is affected when a rare 5%-12% risk roll fails,
 * slightly weighted toward the partner with lower Capability or lower Stamina.
 */
export function pickBuddyRiskTarget(vol) {
  const members = getBuddyPairMembers(vol);
  if (members.length <= 1) return vol;
  const weightOf = (m) => {
    const cap = getEffectiveVolunteerStats(m).capability || 1;
    const stm = Number.isFinite(Number(m.currentStamina)) ? Number(m.currentStamina) : (m.maxStamina || 4);
    const maxStm = m.maxStamina || 4;
    const stmDeficit = Math.max(0, 1 - (stm / Math.max(1, maxStm)));
    return Math.max(0.4, (6 - cap) * 0.35 + stmDeficit * 0.9 + 0.5);
  };
  const w0 = weightOf(members[0]);
  const w1 = weightOf(members[1]);
  return Math.random() < (w0 / (w0 + w1)) ? members[0] : members[1];
}

/**
 * Counts how many searcher units (solo or 2-person Buddy Team) are currently running or queued
 * en route specifically for TH Duty. Prevents exceeding the 2-attempt per-mission cap.
 */
export function getInFlightThDutyCount(excludeVolId = null) {
  const roster = state.commanderState?.roster || [];
  const excludedIds = new Set();
  if (excludeVolId) {
    excludedIds.add(excludeVolId);
    const exVol = roster.find((v) => v.id === excludeVolId);
    const exPartner = getBuddyPartner(exVol);
    if (exPartner) excludedIds.add(exPartner.id);
  }
  return roster.filter(
    (v) =>
      !excludedIds.has(v.id) &&
      isBuddyLead(v) &&
      (v.status === 'th_duty' || (v.status === 'returning_th' && v.returningForThDuty))
  ).length;
}

/**
 * Returns true if the given searcher (or paired Buddy Team) is allowed to start a Trailhead Duty
 * Intel check (strictly once per searcher/pair AND max 2 attempts per mission regardless of outcome).
 */
export function canStartThDuty(vol, excludeVolId = null) {
  if (!vol || !state.missionState) return false;
  const members = getBuddyPairMembers(vol);
  const maxAttempts = CONFIG.TH_DUTY_MAX_ATTEMPTS ?? 2;
  const totalUsedOrQueued = (state.missionState.thDutyAttempts || 0) + getInFlightThDutyCount(excludeVolId ?? vol.id);
  return Boolean(
    members.some((m) => !m.didThIntelDuty) &&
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
    v.transitStaminaCost = computeRouteStaminaCost(waypoints, v);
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

/**
 * Marks the real-life mission wall-clock as actively running (closing any open paused interval).
 */
export function markRealTimerResumed() {
  const tel = state.missionState?.telemetry;
  if (!tel || tel.realEndMs !== null) return;
  if (Number.isFinite(Number(tel.realPauseStartedAtMs))) {
    tel.realPausedMs = (Number(tel.realPausedMs) || 0) + Math.max(0, Date.now() - Number(tel.realPauseStartedAtMs));
    tel.realPauseStartedAtMs = null;
  }
}

/**
 * Marks the real-life mission wall-clock as paused (opening a paused/planning interval if not already open).
 */
export function markRealTimerPaused() {
  const tel = state.missionState?.telemetry;
  if (!tel || tel.realEndMs !== null) return;
  if (tel.realPauseStartedAtMs === null || tel.realPauseStartedAtMs === undefined) {
    tel.realPauseStartedAtMs = Date.now();
  }
}

/**
 * Freezes the real-life wall-clock mission timer once at mission completion (idempotent).
 */
export function finalizeRealMissionTimer() {
  const tel = state.missionState?.telemetry;
  if (!tel || tel.realEndMs !== null) return;
  const now = Date.now();
  if (Number.isFinite(Number(tel.realPauseStartedAtMs))) {
    tel.realPausedMs = (Number(tel.realPausedMs) || 0) + Math.max(0, now - Number(tel.realPauseStartedAtMs));
    tel.realPauseStartedAtMs = null;
  }
  const startMs = Number.isFinite(Number(tel.realStartMs)) ? Number(tel.realStartMs) : now;
  tel.realEndMs = now;
  tel.realTotalMs = Math.max(0, now - startMs);
  tel.realPausedMs = Math.max(0, Math.min(Number(tel.realPausedMs) || 0, tel.realTotalMs));
  tel.realActiveMs = Math.max(0, tel.realTotalMs - tel.realPausedMs);
}

export function stopExecutionLoop() {
  if (state.executionTimer !== null) {
    clearInterval(state.executionTimer);
    state.executionTimer = null;
    markRealTimerPaused();
  }
}

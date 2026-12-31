import {
  CONFIG,
  CARRY_TIERS,
  LITTER_TEAM_BONUSES,
  formatDuration
} from '../config.js';
import {
  state
} from '../state.js';
import {
  getEffectiveTransitMinutes,
  computeRouteStaminaCost,
  findShortestPath,
  findShortestExtractionPath,
  buildAssignmentPreview,
  buildReturnToTrailheadPreview
} from '../mapEngine.js';
import {
  showToast,
  renderSearchScreen
} from '../ui.js';
import {
  recordUniqueLitterAssist,
  canStartThDuty,
  syncPatientExtractionEta,
  appendMissionRadioLog
} from './shared.js';

/* =======================================================
   CREW ORDERS, ASSIGNMENTS, REST & EXTRACTION COMMANDS
   ======================================================= */

// Short post-order cooldown preventing mobile layout-shift ghost taps onto shifted crew cards
let lastCrewOrderAtMs = 0;
function markCrewOrderIssued() {
  lastCrewOrderAtMs = Date.now();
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
    vol.moveOnly = false;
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
    vol.moveOnly = false;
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

  const isMoveOnly = Boolean(state.pendingAssignment.moveOnly);
  vol.status = 'assigned';
  vol.assignedTileId = state.pendingAssignment.tileId;
  vol.moveOnly = isMoveOnly;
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

  if (isMoveOnly) {
    appendMissionRadioLog(
      `${vol.name} moving to cleared sector ${vol.assignedTileId} (ETA ${formatDuration(vol.transitRemaining)}).`
    );
  }

  state.pendingAssignment = null;
  state.inspectedTileId = null;
  markCrewOrderIssued();

  const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? nextReady.id : null;

  renderSearchScreen();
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
    vol.moveOnly = false;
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

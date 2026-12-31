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
  appendMissionRadioLog,
  getBuddyPartner,
  isBuddyPaired,
  getBuddyPairMembers,
  getBuddyTeamLabel,
  dissolveBuddyTeam,
  syncBuddyPartnerState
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
 * Links two solo Ready/Standby searchers at the exact same location (TH or same quadrant)
 * into a 2-Person Buddy Team. Defensive against double-clicks and >2 team sizes.
 */
export function formBuddyTeam(searcherId, partnerId, options = {}) {
  if (!state.commanderState || !state.missionState) return false;
  if (!options.allowWhileRunning && state.executionTimer !== null) return false;
  if (!searcherId || !partnerId || searcherId === partnerId) return false;

  const roster = state.commanderState.roster || [];
  const a = roster.find((v) => v.id === searcherId);
  const b = roster.find((v) => v.id === partnerId);
  if (!a || !b) return false;
  if (a.status === 'injured' || b.status === 'injured') return false;
  if (isBuddyPaired(a) || isBuddyPaired(b)) return false;
  if (a.status !== 'ready' && a.status !== 'standby') return false;
  if (b.status !== 'ready' && b.status !== 'standby') return false;

  const locA = a.location || 'TH';
  const locB = b.location || 'TH';
  if (locA !== locB) return false;

  markCrewOrderIssued();
  a.buddyPartnerId = b.id;
  b.buddyPartnerId = a.id;
  a.pendingBuddyTargetId = null;
  b.pendingBuddyTargetId = null;
  a.status = 'ready';
  b.status = 'ready';
  a.assignedTileId = null;
  b.assignedTileId = null;
  a.moveOnly = false;
  b.moveOnly = false;
  a.transitRemaining = 0;
  b.transitRemaining = 0;
  a.transitTotal = 0;
  b.transitTotal = 0;
  a.routeWaypoints = [];
  b.routeWaypoints = [];
  a.returningForThDuty = false;
  b.returningForThDuty = false;
  a.thDutyRemaining = 0;
  b.thDutyRemaining = 0;

  if (state.missionState.telemetry) {
    state.missionState.telemetry.buddyTeamsFormed = (state.missionState.telemetry.buddyTeamsFormed || 0) + 1;
  }

  const members = getBuddyPairMembers(a);
  const lead = members[0] || a;
  const label = getBuddyTeamLabel(lead);
  const locDisplay = locA === 'TH' ? 'TH' : locA;
  const logLine = `${label} linked up as a Buddy Team at ${locDisplay}.`;

  if (!options.suppressLog) {
    appendMissionRadioLog(logLine);
  }
  if (!options.silent) {
    state.selectedVolunteerId = lead.id;
    state.pendingAssignment = null;
    state.inspectedTileId = null;
    showToast(`Buddy Team formed: ${members[0].name.split(' ')[0]} & ${members[1].name.split(' ')[0]} @ ${locDisplay}!`, 'emerald');
    renderSearchScreen();
  }
  return true;
}

/**
 * Splits a paired Buddy Team back into two solo Ready searchers at their current location.
 * Only valid when both partners are in Ready or Standby status.
 */
export function splitBuddyTeam(searcherId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return false;
  const roster = state.commanderState.roster || [];
  const vol = roster.find((v) => v.id === searcherId);
  if (!vol || !isBuddyPaired(vol)) return false;

  const members = getBuddyPairMembers(vol);
  if (members.length < 2) return false;
  const canSplit = members.every((m) => m.status === 'ready' || m.status === 'standby');
  if (!canSplit) {
    showToast('Buddy Team can only split when Ready or on Standby.', 'slate');
    return false;
  }

  markCrewOrderIssued();
  const label = getBuddyTeamLabel(vol);
  const locDisplay = (members[0].location || 'TH');
  dissolveBuddyTeam(vol);
  members.forEach((m) => {
    m.status = 'ready';
    m.assignedTileId = null;
    m.moveOnly = false;
    m.pendingBuddyTargetId = null;
  });

  appendMissionRadioLog(`${label} split back into solo searchers at ${locDisplay}.`);
  showToast(`Split Team @ ${locDisplay} — both searchers Ready.`, 'slate');
  state.selectedVolunteerId = members[0].id;
  state.pendingAssignment = null;
  state.inspectedTileId = null;
  renderSearchScreen();
  return true;
}

/**
 * Dispatches a solo Ready/Standby searcher via Dijkstra travel to link up with a solo
 * Ready/Standby teammate on another quadrant or at the Trailhead.
 */
export function orderMoveAndTeamUp(searcherId, partnerId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return false;
  if (!searcherId || !partnerId || searcherId === partnerId) return false;

  const roster = state.commanderState.roster || [];
  const vol = roster.find((v) => v.id === searcherId);
  const partner = roster.find((v) => v.id === partnerId);
  if (!vol || !partner) return false;
  if (vol.status === 'injured' || partner.status === 'injured') return false;
  if (isBuddyPaired(vol) || isBuddyPaired(partner)) return false;
  if ((vol.status !== 'ready' && vol.status !== 'standby') || (partner.status !== 'ready' && partner.status !== 'standby')) {
    return false;
  }

  const startLoc = vol.location || 'TH';
  const targetLoc = partner.location || 'TH';
  if (startLoc === targetLoc) {
    return formBuddyTeam(vol.id, partner.id);
  }

  markCrewOrderIssued();
  state.pendingAssignment = null;
  state.inspectedTileId = null;

  const { waypoints, rawMinutes } = findShortestPath(startLoc, targetLoc);
  const travelMins = Math.max(1, getEffectiveTransitMinutes(vol, rawMinutes));
  vol.restMinutesRemaining = 0;
  vol.restType = null;
  vol.restResumeTileId = null;
  vol.restStaminaTarget = null;
  vol.restGainPerMin = 0;
  vol.thDutyRemaining = 0;
  vol.returningForThDuty = false;
  vol.pendingBuddyTargetId = partner.id;
  vol.transitRemaining = travelMins;
  vol.transitTotal = travelMins;
  vol.routeWaypoints = waypoints.slice();
  vol.transitStaminaCost = computeRouteStaminaCost(waypoints, vol);

  if (targetLoc === 'TH') {
    vol.status = 'returning_th';
    vol.assignedTileId = 'TH';
    vol.moveOnly = false;
  } else {
    vol.status = 'assigned';
    vol.assignedTileId = targetLoc;
    vol.moveOnly = true;
  }

  appendMissionRadioLog(
    `${vol.name} moving to ${targetLoc} to team up with ${partner.name} (ETA ${formatDuration(travelMins)}).`
  );
  showToast(`${vol.name.split(' ')[0]} en route to Team Up w/ ${partner.name.split(' ')[0]} @ ${targetLoc} (${formatDuration(travelMins)}).`);

  const nextReady = roster.find((v) => v.status === 'ready' && v.id !== vol.id && v.id !== partner.id)
    || roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? nextReady.id : null;
  renderSearchScreen();
  return true;
}

/**
 * Single delegated click handler for crew cards inside #search-volunteer-bar (bound once in main.js).
 */
export function handleCrewCardClick(volId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol) return;

  const pairMembers = getBuddyPairMembers(vol);
  const lead = pairMembers[0] || vol;
  const teamLabel = getBuddyTeamLabel(lead);
  const patients = state.missionState.patients || [];
  const maxStm = vol.maxStamina || 4;
  const curStm = Number.isFinite(Number(vol.currentStamina)) ? Number(vol.currentStamina) : maxStm;

  if (vol.status === 'ready' || vol.status === 'standby') {
    const isCurrentlySelected = pairMembers.some((m) => m.id === state.selectedVolunteerId);
    if (isCurrentlySelected) {
      state.selectedVolunteerId = null;
      state.pendingAssignment = null;
    } else {
      state.selectedVolunteerId = lead.id;
      if (state.pendingAssignment && !state.pendingAssignment.isReturnToTh && !state.pendingAssignment.isExtractionOrder) {
        state.pendingAssignment = buildAssignmentPreview(lead, state.pendingAssignment.tileId);
      } else if (state.inspectedTileId) {
        const iTile = state.missionState.tiles.find((t) => t.id === state.inspectedTileId);
        const hasAssigned = state.commanderState.roster.some((r) => r.assignedTileId === state.inspectedTileId);
        if (iTile && !iTile.cleared && !hasAssigned) {
          state.pendingAssignment = buildAssignmentPreview(lead, iTile.id);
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
    pairMembers.forEach((m) => {
      m.status = 'ready';
      m.assistingPatientId = null;
      m.assignedTileId = null;
      m.transitRemaining = 0;
      m.transitTotal = 0;
      m.transitStaminaCost = 0;
      m.routeWaypoints = [];
      m.pendingBuddyTargetId = null;
    });
    state.selectedVolunteerId = lead.id;
    state.pendingAssignment = null;
    showToast(`${teamLabel} canceled Assist Extract.`);
    renderSearchScreen();
  } else if (vol.status === 'returning_th' || vol.status === 'th_duty') {
    const wasDuty = vol.status === 'th_duty';
    pairMembers.forEach((m) => {
      m.status = 'ready';
      m.assignedTileId = null;
      m.moveOnly = false;
      m.transitRemaining = 0;
      m.transitTotal = 0;
      m.transitStaminaCost = 0;
      m.routeWaypoints = [];
      m.thDutyRemaining = 0;
      m.returningForThDuty = false;
      m.pendingBuddyTargetId = null;
    });
    state.selectedVolunteerId = lead.id;
    state.pendingAssignment = null;
    showToast(wasDuty ? `${teamLabel} paused Trailhead Duty.` : `${teamLabel} canceled Return to TH.`);
    renderSearchScreen();
  } else if (vol.status === 'resting') {
    pairMembers.forEach((m) => {
      m.status = 'ready';
      m.restMinutesRemaining = 0;
      m.restType = null;
      m.restResumeTileId = null;
      m.restStaminaTarget = null;
      m.restGainPerMin = 0;
    });
    state.selectedVolunteerId = lead.id;
    state.pendingAssignment = null;
    showToast(
      pairMembers.length > 1
        ? `${teamLabel} ended rest early.`
        : `${vol.name} ended rest early (STM ${curStm.toFixed(1)}/${maxStm}).`
    );
    renderSearchScreen();
  } else if (vol.status === 'assigned') {
    if (vol.assignedTileId === 'TH') {
      showToast('Searchers must arrive at Trailhead first.');
      return;
    }
    pairMembers.forEach((m) => {
      m.status = 'ready';
      m.assignedTileId = null;
      m.moveOnly = false;
      m.transitRemaining = 0;
      m.transitTotal = 0;
      m.transitStaminaCost = 0;
      m.routeWaypoints = [];
      m.pendingBuddyTargetId = null;
    });
    state.selectedVolunteerId = lead.id;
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

  const pairMembers = getBuddyPairMembers(vol);
  const lead = pairMembers[0] || vol;
  const teamLabel = getBuddyTeamLabel(lead);
  const isMoveOnly = Boolean(state.pendingAssignment.moveOnly);
  const targetTileId = state.pendingAssignment.tileId;
  const travelMins = state.pendingAssignment.travelMinutes;
  const wps = state.pendingAssignment.waypoints.slice();
  const routeStm = computeRouteStaminaCost(wps, lead);

  pairMembers.forEach((m) => {
    m.status = 'assigned';
    m.assignedTileId = targetTileId;
    m.moveOnly = isMoveOnly;
    m.transitRemaining = travelMins;
    m.transitTotal = travelMins;
    m.routeWaypoints = wps.slice();
    m.transitStaminaCost = routeStm;
    m.restMinutesRemaining = 0;
    m.restType = null;
    m.restResumeTileId = null;
    m.restStaminaTarget = null;
    m.restGainPerMin = 0;
    m.thDutyRemaining = 0;
    m.returningForThDuty = false;
    m.pendingBuddyTargetId = null;
  });

  if (isMoveOnly) {
    appendMissionRadioLog(
      `${teamLabel} moving to cleared sector ${targetTileId} (ETA ${formatDuration(travelMins)}).`
    );
  } else if (pairMembers.length > 1) {
    appendMissionRadioLog(
      `${teamLabel} deploying to ${targetTileId} as a Buddy Team (ETA ${formatDuration(travelMins)}).`
    );
  }

  state.pendingAssignment = null;
  state.inspectedTileId = null;
  markCrewOrderIssued();

  const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? (getBuddyPairMembers(nextReady)[0]?.id || nextReady.id) : null;

  renderSearchScreen();
}

/**
 * Places a Ready searcher (or paired Buddy Team) on Standby at their current location.
 * Standby crew do not block Execute/auto-resume and do NOT passively recover stamina.
 */
export function orderStandby(volId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return false;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol || vol.status === 'standby' || vol.status !== 'ready') return false;

  const pairMembers = getBuddyPairMembers(vol);
  const teamLabel = getBuddyTeamLabel(vol);
  state.pendingAssignment = null;
  state.inspectedTileId = null;
  markCrewOrderIssued();

  pairMembers.forEach((m) => {
    m.status = 'standby';
    m.assignedTileId = null;
    m.moveOnly = false;
    m.transitRemaining = 0;
    m.transitTotal = 0;
    m.transitStaminaCost = 0;
    m.routeWaypoints = [];
    m.thDutyRemaining = 0;
    m.returningForThDuty = false;
    m.pendingBuddyTargetId = null;
  });

  const locLabel = vol.location || 'TH';
  appendMissionRadioLog(`${teamLabel} placed on Standby @ ${locLabel}.`);
  showToast(`${teamLabel} on Standby @ ${locLabel}.`, 'slate');

  const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? (getBuddyPairMembers(nextReady)[0]?.id || nextReady.id) : null;
  renderSearchScreen();
  return true;
}

/**
 * Wakes a Standby searcher (or paired Buddy Team) immediately back to Ready at their current location.
 */
export function cancelStandby(volId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return false;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol || vol.status === 'ready' || vol.status !== 'standby') return false;

  const pairMembers = getBuddyPairMembers(vol);
  const lead = pairMembers[0] || vol;
  const teamLabel = getBuddyTeamLabel(lead);
  markCrewOrderIssued();
  pairMembers.forEach((m) => {
    m.status = 'ready';
  });
  state.selectedVolunteerId = lead.id;
  state.pendingAssignment = null;
  const locLabel = lead.location || 'TH';
  appendMissionRadioLog(`${teamLabel} came off Standby — Ready @ ${locLabel}.`);
  showToast(`${teamLabel} Ready @ ${locLabel}.`, 'emerald');
  renderSearchScreen();
  return true;
}

/**
 * Orders a Ready or Standby searcher (or paired Buddy Team) back to the Trailhead
 * (or into 30m TH Duty if already at TH).
 */
export function orderReturnToTrailhead(volId) {
  if (!state.commanderState || !state.missionState || state.executionTimer !== null) return false;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol) return false;
  if (vol.status === 'th_duty' || vol.status === 'returning_th') return false;
  if (vol.status !== 'ready' && vol.status !== 'standby') return false;

  const pairMembers = getBuddyPairMembers(vol);
  const lead = pairMembers[0] || vol;
  const teamLabel = getBuddyTeamLabel(lead);

  state.pendingAssignment = null;
  state.inspectedTileId = null;

  if ((lead.location || 'TH') === 'TH') {
    if (!canStartThDuty(lead, lead.id)) {
      showToast('Trailhead Duty is unavailable for this unit.', 'slate');
      return false;
    }
    markCrewOrderIssued();
    const dutyMins = CONFIG.TH_INTEL_DUTY_MINUTES ?? 30;
    pairMembers.forEach((m) => {
      m.restMinutesRemaining = 0;
      m.restType = null;
      m.restResumeTileId = null;
      m.restStaminaTarget = null;
      m.restGainPerMin = 0;
      m.assignedTileId = null;
      m.moveOnly = false;
      m.transitRemaining = 0;
      m.transitTotal = 0;
      m.transitStaminaCost = 0;
      m.routeWaypoints = [];
      m.returningForThDuty = false;
      m.pendingBuddyTargetId = null;
      m.status = 'th_duty';
      m.thDutyRemaining = dutyMins;
    });
    appendMissionRadioLog(`${teamLabel} began Trailhead Duty witness & register check (${dutyMins}m).`);
    showToast(`${teamLabel}: Trailhead Duty (${dutyMins}m).`);
  } else {
    markCrewOrderIssued();
    const { waypoints, rawMinutes } = findShortestPath(lead.location, 'TH');
    const travelMins = Math.max(1, getEffectiveTransitMinutes(lead, rawMinutes));
    const wantsDuty = canStartThDuty(lead, lead.id);
    const routeStm = computeRouteStaminaCost(waypoints, lead);
    pairMembers.forEach((m) => {
      m.restMinutesRemaining = 0;
      m.restType = null;
      m.restResumeTileId = null;
      m.restStaminaTarget = null;
      m.restGainPerMin = 0;
      m.status = 'returning_th';
      m.assignedTileId = 'TH';
      m.moveOnly = false;
      m.transitRemaining = travelMins;
      m.transitTotal = travelMins;
      m.routeWaypoints = waypoints.slice();
      m.transitStaminaCost = routeStm;
      m.thDutyRemaining = 0;
      m.returningForThDuty = wantsDuty;
      m.pendingBuddyTargetId = null;
    });
    appendMissionRadioLog(`${teamLabel} returning to Trailhead (${formatDuration(travelMins)}).`);
    showToast(`${teamLabel}: Returning to Trailhead (${formatDuration(travelMins)}).`);
  }

  const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? (getBuddyPairMembers(nextReady)[0]?.id || nextReady.id) : null;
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
    const pairMembers = getBuddyPairMembers(vol);
    const lead = pairMembers[0] || vol;
    pairMembers.forEach((m) => {
      m.status = 'ready';
      m.assignedTileId = null;
      m.moveOnly = false;
      m.transitRemaining = 0;
      m.transitTotal = 0;
      m.transitStaminaCost = 0;
      m.routeWaypoints = [];
      m.pendingBuddyTargetId = null;
    });
    state.selectedVolunteerId = lead.id;
    state.pendingAssignment = null;
    renderSearchScreen();
  }
}

/**
 * Starts extracting a 'located' patient toward the Trailhead ('TH').
 * Always includes a paired Buddy Team partner (instant 2-person Litter Team!), and
 * optionally links up other Ready crew standing on the patient's tile (up to MAX_LITTER_TEAM_SIZE).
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
  const pairMembers = getBuddyPairMembers(leadVol);
  const pairIds = new Set(pairMembers.map((m) => m.id));
  const extraReady = includeReadyOnTile
    ? roster.filter((v) => !pairIds.has(v.id) && v.status === 'ready' && v.location === patTileId)
    : [];
  const team = [...pairMembers, ...extraReady].slice(0, maxTeam);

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
    v.moveOnly = false;
    v.pendingBuddyTargetId = null;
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
  state.selectedVolunteerId = nextReady ? (getBuddyPairMembers(nextReady)[0]?.id || nextReady.id) : null;
  state.pendingAssignment = null;
  renderSearchScreen();
  return true;
}

/**
 * Orders a Ready or Standby searcher (or paired Buddy Team) to intercept and join a patient's
 * extraction Litter Team (up to 3 total).
 */
export function orderAssistExtraction(volId, patientId) {
  if (!state.missionState || !state.commanderState || state.executionTimer !== null) return false;
  const roster = state.commanderState.roster || [];
  const vol = roster.find((v) => v.id === volId);
  const patient = (state.missionState.patients || []).find(
    (p) => p.id === patientId && (p.status === 'located' || p.status === 'extracting')
  );
  if (!vol || !patient) return false;
  if (vol.status === 'assisting_extract' && vol.assistingPatientId === patient.id) return false;
  if (vol.status === 'extracting' && vol.extractingPatientId === patient.id) return false;
  if (Array.isArray(patient.carrierIds) && patient.carrierIds.includes(vol.id)) return false;
  if (vol.status !== 'ready' && vol.status !== 'standby') return false;

  const pairMembers = getBuddyPairMembers(vol);
  const lead = pairMembers[0] || vol;
  const pairIds = new Set(pairMembers.map((m) => m.id));
  const teamLabel = getBuddyTeamLabel(lead);
  const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
  const activeCount = Array.isArray(patient.carrierIds) ? patient.carrierIds.length : 0;
  const inFlightAssistants = roster.filter(
    (v) => !pairIds.has(v.id) && v.status === 'assisting_extract' && v.assistingPatientId === patient.id
  ).length;
  const slotsOpen = Math.max(0, maxTeam - (activeCount + inFlightAssistants));
  if (slotsOpen <= 0) {
    showToast(`Litter Team for ${patient.name} is already full (${maxTeam}/${maxTeam}).`, 'slate');
    return false;
  }
  if (pairMembers.length > slotsOpen) {
    showToast('Only 1 Litter Team slot open — Split Team to send 1 helper.', 'amber');
    return false;
  }

  markCrewOrderIssued();
  state.pendingAssignment = null;
  state.inspectedTileId = null;

  const targetTileId = patient.currentTileId || patient.tileId;
  if ((lead.location || 'TH') === targetTileId) {
    if (patient.status === 'located') {
      return beginPatientExtraction(patient.id, lead.id, true);
    }
    pairMembers.forEach((m) => {
      recordUniqueLitterAssist(m.id, patient.id);
      if (!patient.carrierIds.includes(m.id)) {
        patient.carrierIds.push(m.id);
      }
      m.restMinutesRemaining = 0;
      m.restType = null;
      m.restResumeTileId = null;
      m.restStaminaTarget = null;
      m.restGainPerMin = 0;
      m.thDutyRemaining = 0;
      m.returningForThDuty = false;
      m.pendingBuddyTargetId = null;
      m.status = 'extracting';
      m.extractingPatientId = patient.id;
      m.assistingPatientId = null;
      m.assignedTileId = 'TH';
      m.loggedCarryExhaustion = false;
      m.transitStaminaCost = 0;
    });
    syncPatientExtractionEta(patient);
    const teamBonus = LITTER_TEAM_BONUSES[patient.carrierIds.length] || LITTER_TEAM_BONUSES[1];
    appendMissionRadioLog(
      `${teamLabel} joined ${patient.name}'s ${teamBonus.label} at ${targetTileId} (new ETA ${formatDuration(patient.extractionEtaMinutes)}).`
    );
    showToast(`${teamLabel} joined Litter Team (${patient.carrierIds.length}/${maxTeam})!`);
  } else {
    const { waypoints, rawMinutes } = findShortestPath(lead.location || 'TH', targetTileId);
    const travelMins = Math.max(1, getEffectiveTransitMinutes(lead, rawMinutes));
    const routeStm = computeRouteStaminaCost(waypoints, lead);
    pairMembers.forEach((m) => {
      recordUniqueLitterAssist(m.id, patient.id);
      m.restMinutesRemaining = 0;
      m.restType = null;
      m.restResumeTileId = null;
      m.restStaminaTarget = null;
      m.restGainPerMin = 0;
      m.thDutyRemaining = 0;
      m.returningForThDuty = false;
      m.pendingBuddyTargetId = null;
      m.status = 'assisting_extract';
      m.assistingPatientId = patient.id;
      m.extractingPatientId = null;
      m.assignedTileId = targetTileId;
      m.routeWaypoints = waypoints.slice();
      m.transitRemaining = travelMins;
      m.transitTotal = travelMins;
      m.transitStaminaCost = routeStm;
    });
    appendMissionRadioLog(
      `${teamLabel} en route to assist ${patient.name}'s extraction @ ${targetTileId} (${formatDuration(travelMins)}).`
    );
    showToast(`${teamLabel} assisting ${patient.name} → ${targetTileId} (${formatDuration(travelMins)}).`);
  }

  const nextReady = roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? (getBuddyPairMembers(nextReady)[0]?.id || nextReady.id) : null;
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
 * Orders a crew member (or paired Buddy Team) to take a Quick Rest (20m, +1.0 STM) or Full Rest (90m, max STM).
 * If resumeTileId is provided, they will automatically transition into searching that quadrant once rest ends.
 */
export function orderCrewRest(volId, restType, resumeTileId = null) {
  if (!state.commanderState || !state.missionState) return false;
  const vol = state.commanderState.roster.find((v) => v.id === volId);
  if (!vol || vol.status === 'injured' || vol.status === 'resting') return false;

  const pairMembers = getBuddyPairMembers(vol);
  const teamLabel = getBuddyTeamLabel(vol);
  const anyNeedsRest = pairMembers.some((m) => {
    const ms = m.maxStamina || 4;
    const cs = Number.isFinite(Number(m.currentStamina)) ? Number(m.currentStamina) : ms;
    return cs < ms - 0.01;
  });
  if (!anyNeedsRest) {
    showToast(`${teamLabel} ${pairMembers.length > 1 ? 'are' : 'is'} already at full stamina.`);
    return false;
  }

  markCrewOrderIssued();
  const isFull = restType === 'full';
  const restMins = isFull ? (CONFIG.REST_FULL_MINUTES || 90) : (CONFIG.REST_QUICK_MINUTES || 20);

  pairMembers.forEach((m) => {
    const ms = m.maxStamina || 4;
    const cs = Number.isFinite(Number(m.currentStamina)) ? Number(m.currentStamina) : ms;
    const targetStm = isFull ? ms : Math.min(ms, cs + (CONFIG.REST_QUICK_GAIN || 1.0));
    m.status = 'resting';
    m.assignedTileId = null;
    m.moveOnly = false;
    m.pendingBuddyTargetId = null;
    m.transitRemaining = 0;
    m.transitTotal = 0;
    m.transitStaminaCost = 0;
    m.routeWaypoints = [];
    m.restType = isFull ? 'full' : 'quick';
    m.restMinutesRemaining = restMins;
    m.restResumeTileId = resumeTileId || null;
    m.restStaminaTarget = targetStm;
    m.restGainPerMin = Math.max(0, (targetStm - cs) / Math.max(1, restMins));
  });

  if (state.missionState?.telemetry) {
    state.missionState.telemetry.restsTaken = (state.missionState.telemetry.restsTaken || 0) + 1;
  }

  if (!resumeTileId) {
    state.pendingAssignment = null;
    appendMissionRadioLog(
      `${teamLabel} ordered to ${isFull ? 'Full Rest (1h 30m)' : 'Quick Rest (20m)'} at ${vol.location || 'TH'}.`
    );
    const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
    state.selectedVolunteerId = nextReady ? (getBuddyPairMembers(nextReady)[0]?.id || nextReady.id) : null;
    renderSearchScreen();
  }
  return true;
}

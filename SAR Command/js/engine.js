import {
  CONFIG,
  HQ_TIERS,
  WEATHER_TYPES,
  NOAA_WEATHER_BULLETINS,
  COUNTY_AGENCIES,
  PULLOUT_FUNNY_CHANCE_BY_RISK,
  RADIO_PULLOUT_STORIES,
  RADIO_TRAILHEAD_PULLOUTS,
  RADIO_ARRIVAL_STORIES,
  TH_INTEL_ODDS_BY_CAP,
  TH_INTEL_STORIES,
  AGENCY_ADMIN_REVIEWS,
  getCommanderRank,
  getStaminaTier,
  inferGenderFromName,
  randInt,
  pick,
  formatDuration
} from './config.js';
import {
  state,
  saveGame,
  clearSavedGame,
  hasEquipment,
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
  buildAssignmentPreview,
  buildReturnToTrailheadPreview,
  getMostUrgentMissingPatient,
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
export function confirmPendingAssignment() {
  if (!state.missionState || !state.pendingAssignment) return;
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
  if (!vol || vol.status !== 'ready') return false;

  state.pendingAssignment = null;
  state.inspectedTileId = null;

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
  if (!vol || vol.status !== 'standby') return false;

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
  if (!vol || (vol.status !== 'ready' && vol.status !== 'standby')) return false;

  state.pendingAssignment = null;
  state.inspectedTileId = null;

  vol.restMinutesRemaining = 0;
  vol.restType = null;
  vol.restResumeTileId = null;
  vol.restStaminaTarget = null;
  vol.restGainPerMin = 0;

  if ((vol.location || 'TH') === 'TH') {
    if (!canStartThDuty(vol, vol.id)) {
      showToast('Trailhead Duty is unavailable for this searcher.', 'slate');
      return false;
    }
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
 * Generates a procedural field radio clue story + structured radio alert payload
 * after searching a suspected quadrant or uncovering a fresh lead at Intel 0.
 */
export function generateClueStory(volName, tile, targetTile, newIntel, newAssumedId, dropped) {
  const leadBadge = `Intel ${newIntel}/10 → ${newAssumedId || '?'}`;
  let story = '';

  if (dropped) {
    const coldLines = [
      `Searched ${tile.id}, trail went cold and tracks washed out. Re-evaluating leads now.`,
      `Nothing in ${tile.id}—wind scattered whatever sign was here. That lead didn't pan out.`,
      `Cleared ${tile.id} with no sign; earlier report may have been a false sighting.`
    ];
    story = pick(coldLines);
  } else {
    const { dir, prox } = getDirectionAndProximity(tile, targetTile);
    const clueLines = [
      `Searched ${tile.id} and heard shouting coming from the ${dir}—${prox}!`,
      `Found fresh boot prints leaving ${tile.id} heading ${dir} (${prox}).`,
      `Spotted a torn jacket snag in ${tile.id} and heard a whistle to the ${dir}—${prox}!`,
      `Cleared ${tile.id}; picked up a faint SOS call echoing from the ${dir}, ${prox}.`
    ];
    story = pick(clueLines);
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
 * Appends a single entry to both the full mission transcript and compact 2-line Field Radio Log.
 */
function appendMissionRadioLog(msg) {
  if (!state.missionState || !msg) return;
  if (!Array.isArray(state.missionState.fullRadioLog)) {
    state.missionState.fullRadioLog = [];
  }
  state.missionState.fullRadioLog.push(msg);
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

  if (isFunny) {
    const eligibleFunny = RADIO_PULLOUT_STORIES.funny.filter(
      (entry) => entry.gender === 'neutral' || (volGender && entry.gender === volGender)
    );
    const chosenEntry = pick(eligibleFunny.length > 0 ? eligibleFunny : RADIO_PULLOUT_STORIES.funny);
    story = typeof chosenEntry === 'function' ? chosenEntry(tile.id) : chosenEntry.build(tile.id);
  } else {
    tier = risk <= 2 ? 'low' : risk === 3 ? 'medium' : 'high';
    story = pick(RADIO_PULLOUT_STORIES.injuries[tier])(tile.id);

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
      { id: 'copy_rtb', label: 'Copy — RTB', style: 'secondary', resume: false },
      { id: 'understood_rtb', label: 'Understood — RTB', style: 'primary', resume: true }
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

        const targetTile = state.missionState.tiles.find((t) => t.id === tile.id);
        const isCleared = Boolean(wasTileCleared || targetTile?.cleared);
        targetVol.location = tile.id;

        if (transitResume && transitResume.transitRemaining > 0) {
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

        const firstReady = state.commanderState.roster.find((v) => v.status === 'ready');
        state.selectedVolunteerId = firstReady ? firstReady.id : null;
        renderSearchScreen();
        return 'auto_resume';
      }

      // Standard acknowledgement: pull the searcher out of the field to HQ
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
      appendMissionRadioLog(
        `IC → ${targetVol.name}: ${choiceId === 'understood_rtb' ? 'Understood' : 'Copy'}, ${isFunny ? 'Pulled Out - RTB' : 'Injured - RTB'}.`
      );

      const firstReady = state.commanderState.roster.find((v) => v.status === 'ready');
      state.selectedVolunteerId = firstReady ? firstReady.id : null;
      renderSearchScreen();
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

  if (isFunny) {
    const standardFunny = RADIO_PULLOUT_STORIES.funny.filter(
      (entry) => entry.gender === 'neutral' || (volGender && entry.gender === volGender)
    );
    const thPool = [...RADIO_TRAILHEAD_PULLOUTS.funny, ...standardFunny];
    const chosenEntry = pick(thPool.length > 0 ? thPool : RADIO_TRAILHEAD_PULLOUTS.funny);
    story = typeof chosenEntry === 'function' ? chosenEntry('the Trailhead') : chosenEntry.build('the Trailhead');
  } else {
    story = pick(RADIO_TRAILHEAD_PULLOUTS.injuries)();
    overrideCost = 4;
    penalties = { travelSpeed: 1, searchSpeed: 1, capability: 0 };
    penaltyText = '-1 TRV, -1 SRC';
    overrideLabel = `Push Through (-${overrideCost} Inf)`;
    overrideSubtext = `Injured in field: ${penaltyText} (this mission)`;
  }

  const tag = isFunny ? 'Pulled Out - RTB' : 'Injured - RTB (TH)';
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
      { id: 'copy_rtb', label: 'Copy — RTB', style: 'secondary', resume: false },
      { id: 'understood_rtb', label: 'Understood — RTB', style: 'primary', resume: true }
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
      appendMissionRadioLog(
        `IC → ${targetVol.name}: ${choiceId === 'understood_rtb' ? 'Understood' : 'Copy'}, ${isFunny ? 'Pulled Out - RTB' : 'Injured - RTB'}.`
      );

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
  if (!vol || vol.status === 'injured') return false;

  const maxStm = vol.maxStamina || 4;
  const curStm = Number.isFinite(Number(vol.currentStamina)) ? Number(vol.currentStamina) : maxStm;
  if (curStm >= maxStm - 0.01) {
    showToast(`${vol.name} is already at full stamina.`);
    return false;
  }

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
  const story = pick(isTired ? RADIO_ARRIVAL_STORIES.tired : RADIO_ARRIVAL_STORIES.fresh)(tile.id);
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
 * Soft-lock safeguard: returns true if at least one uncleared quadrant on the map
 * does not already have a searcher assigned to it or resting to resume on it.
 */
export function hasUnassignedUnclearedTiles() {
  if (!state.missionState || !Array.isArray(state.missionState.tiles)) return false;
  const roster = state.commanderState?.roster || [];
  return state.missionState.tiles.some((tile) => {
    if (tile.cleared || tile.found) return false;
    const isCovered = roster.some(
      (v) =>
        (v.status === 'assigned' && v.assignedTileId === tile.id) ||
        (v.status === 'resting' && v.restResumeTileId === tile.id)
    );
    return !isCovered;
  });
}

function getBlockingIdleSearchers() {
  return hasUnassignedUnclearedTiles() ? getIdleSearchers() : [];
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
  const anyMissing = patients.some((p) => p.status === 'missing');
  if (!anyMissing) return false;

  const anyHealthy = state.commanderState.roster.some((v) => v.status !== 'injured');
  if (!anyHealthy) return false;

  if (getBlockingIdleSearchers().length > 0) return false;

  return state.commanderState.roster.some(
    (v) =>
      (v.status === 'assigned' && v.assignedTileId) ||
      v.status === 'resting' ||
      v.status === 'returning_th' ||
      v.status === 'th_duty'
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

  const missionPatients = sourcePatients.map((p) => {
    const matchedTile = tiles.find((t) => t.patientId === p.id) || tiles.find((t) => t.hasTarget);
    const pMax = p.maxMinutes ?? maxMinutes;
    return {
      id: p.id,
      name: p.name,
      severity: p.severity,
      maxMinutes: pMax,
      minutesRemaining: pMax,
      status: 'missing',
      tileId: matchedTile ? matchedTile.id : null
    };
  });

  const urgentPat = getMostUrgentMissingPatient(missionPatients);
  const urgentTile = urgentPat ? tiles.find((t) => t.id === urgentPat.tileId) : null;

  const initialIntel = Math.max(0, Math.min(10, Number(report.intel) || 0));
  const initialAssumedTileId = computeAssumedQuadrant(initialIntel, tiles, null, urgentTile);
  const intelLog = initialIntel <= 0 || !initialAssumedTileId
    ? `Intel 0/10: No location lead (?). Search grid to gather clues.`
    : `Intel ${initialIntel}/10: Initial lead points to quadrant ${initialAssumedTileId}.`;

  const currentWeather = (report.currentWeather && WEATHER_TYPES.find((w) => w.id === report.currentWeather.id))
    || pick(WEATHER_TYPES);
  const forecastWeather = (report.forecastWeather && WEATHER_TYPES.find((w) => w.id === report.forecastWeather.id && w.id !== currentWeather.id))
    || pick(WEATHER_TYPES.filter((w) => w.id !== currentWeather.id));
  const weatherShiftMinute = randInt(120, 240);
  state.selectedReportId = null;

  const isNight = Boolean(report.isNight);
  const truckNote = hasEquipment('command_truck') ? ' (4WD Truck -35%)' : '';
  const nightLog = isNight
    ? (hasEquipment('headlamps')
        ? 'NIGHT OPERATION: Advanced Headlamps active (-10% Search, +15% Risk, normal travel).'
        : 'NIGHT OPERATION: Darkness active (-35% Search, +50% Risk, +15% Travel).')
    : null;
  const openingLogs = [
    ...(nightLog ? [nightLog] : []),
    `Weather: ${currentWeather.name} (${currentWeather.effectText}). Forecast: ${forecastWeather.name}.`,
    `Mobilizing crew HQ → Trailhead (${formatDuration(baseHqTransit)}${truckNote}).`,
    ...(missionPatients.length > 1 ? [`REGIONAL MULTI-CASUALTY: ${missionPatients.length} patients require rescue across the ${size}x${size} grid.`] : []),
    intelLog
  ];

  state.missionState = {
    report,
    isNight,
    hasTrailheadArrival: false,
    thDutyAttempts: 0,
    gridSize: size,
    tiles,
    patients: missionPatients,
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
    fullRadioLog: openingLogs.slice(),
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
  let logMsg = '';
  const urgentPat = getMostUrgentMissingPatient(state.missionState.patients);
  const urgentTile = urgentPat ? state.missionState.tiles.find((t) => t.id === urgentPat.tileId) : null;

  if (agencyKey === 'police') {
    state.missionState.intel = Math.min(10, (state.missionState.intel || 0) + 3);
    state.missionState.assumedTileId = computeAssumedQuadrant(state.missionState.intel, state.missionState.tiles, null, urgentTile);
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
    const activePatients = (state.missionState.patients || []).filter((p) => p.status === 'missing');
    activePatients.forEach((p) => {
      p.minutesRemaining += 180;
      p.maxMinutes += 180;
    });
    const refreshedUrgent = getMostUrgentMissingPatient(state.missionState.patients);
    state.missionState.minutesRemaining = refreshedUrgent ? refreshedUrgent.minutesRemaining : state.missionState.minutesRemaining + 180;
    state.missionState.maxMinutes = refreshedUrgent ? refreshedUrgent.maxMinutes : state.missionState.maxMinutes + 180;
    const targetDesc = activePatients.length > 1 ? `all ${activePatients.length} missing patients` : state.missionState.report.victimName;
    logMsg = `EMS Support: Paramedics stabilized ${targetDesc} — survival timers extended by +3h!`;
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
    state.missionState.assumedTileId = computeAssumedQuadrant(state.missionState.intel, state.missionState.tiles, null, urgentTile);
    const clearedText = clearedIds.length > 0 ? `cleared ${clearedIds.join(', ')}` : 'scanned remaining terrain';
    logMsg = `National Guard: Thermal heli sweep ${clearedText}! Sector narrowed (Intel ${state.missionState.intel}/10 → ${state.missionState.assumedTileId || '?'}).`;
  }

  if (logMsg) {
    if (!Array.isArray(state.missionState.fullRadioLog)) {
      state.missionState.fullRadioLog = [];
    }
    state.missionState.fullRadioLog.push(logMsg);
    state.missionState.radioLog = [...state.missionState.radioLog, logMsg].slice(-2);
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

  // Tick each missing patient's independent survival timer
  patients.forEach((pat) => {
    if (pat.status !== 'missing') return;
    pat.minutesRemaining = Math.max(0, pat.minutesRemaining - CONFIG.MINUTES_PER_TICK);
    if (pat.minutesRemaining <= 0) {
      pat.status = 'lost';
      eventOccurred = true;
      const lostTile = state.missionState.tiles.find((t) => t.id === pat.tileId);
      if (lostTile) lostTile.hasTarget = false;
      eventLogs.push(`CRITICAL: ${pat.name} (${pat.severity}) survival window expired!`);
    }
  });

  // Procedural weather transition
  if (!state.missionState.weatherShifted && state.missionState.minutesElapsed >= state.missionState.weatherShiftMinute) {
    state.missionState.currentWeather = state.missionState.forecastWeather;
    state.missionState.weatherShifted = true;
    eventOccurred = true;
    eventLogs.push(
      `Weather shift: ${state.missionState.currentWeather.icon} ${state.missionState.currentWeather.name} (${state.missionState.currentWeather.effectText}).`
    );
    radioAlerts.push(
      generateWeatherAlert(state.missionState.currentWeather, state.missionState.report?.location)
    );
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
        if (targetTile) {
          state.missionState.assumedTileId = computeAssumedQuadrant(
            state.missionState.intel,
            state.missionState.tiles,
            null,
            targetTile
          );
        }
        outcomeKind = 'plus';
        const quad = state.missionState.assumedTileId || '?';
        story = pick(TH_INTEL_STORIES.plus)({ name: vol.name, quad });
      } else if (outcomeDelta === -1 && (state.missionState.intel || 0) > 0) {
        state.missionState.intel = Math.max(0, (state.missionState.intel || 0) - 1);
        state.missionState.assumedTileId = state.missionState.intel > 0 && targetTile
          ? computeAssumedQuadrant(state.missionState.intel, state.missionState.tiles, null, targetTile)
          : null;
        outcomeKind = 'minus';
        const quad = state.missionState.assumedTileId || '?';
        story = pick(TH_INTEL_STORIES.minus)({ name: vol.name, quad });
      } else {
        // 0 Intel outcome (or -1 rolled while Intel was already 0 -> floored cleanly at 0 with dead-end story)
        outcomeKind = outcomeDelta === -1 ? 'floored_zero' : 'zero';
        const quad = state.missionState.assumedTileId || '?';
        story = pick(TH_INTEL_STORIES.zero)({ name: vol.name, quad });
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
        foundPatient.status = 'rescued';
        tile.found = true;
        const remainingCount = patients.filter((p) => p.status === 'missing').length;
        eventLogs.push(
          remainingCount > 0
            ? `FOUND ${foundPatient.name} in ${tile.id}! (${remainingCount} patient${remainingCount === 1 ? '' : 's'} still missing)`
            : `FOUND ${foundPatient.name} in ${tile.id}!`
        );
        if (remainingCount > 0) {
          const nextUrgent = getMostUrgentMissingPatient(patients);
          const nextTile = nextUrgent ? state.missionState.tiles.find((t) => t.id === nextUrgent.tileId) : null;
          state.missionState.assumedTileId = computeAssumedQuadrant(state.missionState.intel, state.missionState.tiles, tile.id, nextTile);
          if (state.missionState.assumedTileId) {
            eventLogs.push(`Updated lead for ${nextUrgent.name}: quadrant ${state.missionState.assumedTileId} (Intel ${state.missionState.intel}/10).`);
          }
        }
      } else {
        const urgentPat = getMostUrgentMissingPatient(patients);
        const targetTile = urgentPat ? state.missionState.tiles.find((t) => t.id === urgentPat.tileId) : null;
        if (tile.id === state.missionState.assumedTileId && targetTile) {
          const improved = Math.random() < 0.7;
          const delta = improved ? randInt(1, 2) : -1;
          state.missionState.intel = Math.max(0, Math.min(10, (state.missionState.intel || 0) + delta));
          state.missionState.assumedTileId = computeAssumedQuadrant(state.missionState.intel, state.missionState.tiles, tile.id, targetTile);
          const clueRes = generateClueStory(vol.name, tile, targetTile, state.missionState.intel, state.missionState.assumedTileId, !improved);
          eventLogs.push(clueRes.logLine);
          radioAlerts.push(clueRes.alert);
        } else if ((state.missionState.intel || 0) === 0 && targetTile && Math.random() < 0.4) {
          state.missionState.intel = 1;
          state.missionState.assumedTileId = computeAssumedQuadrant(state.missionState.intel, state.missionState.tiles, tile.id, targetTile);
          const clueRes = generateClueStory(vol.name, tile, targetTile, state.missionState.intel, state.missionState.assumedTileId, false);
          eventLogs.push(clueRes.logLine);
          radioAlerts.push(clueRes.alert);
        } else {
          eventLogs.push(`Cleared ${tile.id} — no sign of subject.`);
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

  // Sync top-level timer to most urgent missing patient
  const nextUrgent = getMostUrgentMissingPatient(patients);
  if (nextUrgent) {
    state.missionState.minutesRemaining = nextUrgent.minutesRemaining;
    state.missionState.maxMinutes = nextUrgent.maxMinutes;
    // If the previously assumed tile belonged to a patient who just expired, refresh lead
    if (state.missionState.intel > 0 && !state.missionState.assumedTileId) {
      const nextTile = state.missionState.tiles.find((t) => t.id === nextUrgent.tileId);
      state.missionState.assumedTileId = computeAssumedQuadrant(state.missionState.intel, state.missionState.tiles, null, nextTile);
    }
  } else {
    state.missionState.minutesRemaining = 0;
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
 * Starts or pauses the smooth minute-by-minute Execute loop until an event occurs.
 */
export function toggleExecuteMission(options = {}) {
  if (!state.missionState) return;
  if (state.executionTimer === null && (state.activeRadioAlert || state.radioAlertQueue.length > 0)) return;

  if (state.executionTimer !== null) {
    stopExecutionLoop();
    const pauseMsg = 'Clock paused by Incident Commander.';
    if (Array.isArray(state.missionState.fullRadioLog)) {
      state.missionState.fullRadioLog.push(pauseMsg);
    }
    state.missionState.radioLog = [...state.missionState.radioLog, pauseMsg].slice(-2);
    renderSearchScreen();
    return;
  }

  const forceRun = Boolean(options && options.forceRun);
  if (!forceRun) {
    const blockingIdle = getBlockingIdleSearchers();
    if (blockingIdle.length > 0) {
      const targetIdle = blockingIdle[0];
      state.selectedVolunteerId = targetIdle.id;
      state.pendingAssignment = null;
      renderSearchScreen();
      pulseIdleCrewCard(targetIdle.id);
      showToast(
        blockingIdle.length === 1
          ? `Assign or rest ${targetIdle.name} before starting time.`
          : `Assign or rest ${targetIdle.name} (+${blockingIdle.length - 1} more) before starting time.`
      );
      return;
    }
  }

  const anyActive = state.commanderState.roster.some(
    (v) =>
      (v.status === 'assigned' && v.assignedTileId) ||
      v.status === 'resting' ||
      v.status === 'returning_th' ||
      v.status === 'th_duty'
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

  state.executionTimer = setInterval(() => {
    if (!state.missionState) {
      stopExecutionLoop();
      return;
    }

    const res = resolveOneMinute();

    if (res.eventLogs.length > 0) {
      if (!Array.isArray(state.missionState.fullRadioLog)) {
        state.missionState.fullRadioLog = [];
      }
      state.missionState.fullRadioLog.push(...res.eventLogs);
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
  }, CONFIG.TICK_INTERVAL_MS);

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

  const outcomeReason = outcome === 'full'
    ? 'full_success'
    : outcome === 'partial'
      ? 'partial_success'
      : reason === 'injured'
        ? 'crew_sidelined'
        : 'timer_expired';

  const cmd = state.commanderState;
  const isNight = Boolean(state.missionState?.isNight || rep.isNight);
  const standingStep = isNight ? 2 : 1;
  const wasFirstMission = !cmd.firstMissionDone;
  const previousStreak = cmd.consecutiveFailures || 0;
  const previousStanding = Number.isFinite(Number(cmd.agencyStanding))
    ? Math.max(CONFIG.AGENCY_STANDING_MIN ?? 0, Math.min(CONFIG.AGENCY_STANDING_MAX ?? 10, Math.round(Number(cmd.agencyStanding))))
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
    const nextStanding = Math.min(CONFIG.AGENCY_STANDING_MAX ?? 10, previousStanding + standingStep);
    standingDelta = nextStanding - previousStanding;
    standingAtMax = previousStanding >= (CONFIG.AGENCY_STANDING_MAX ?? 10);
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
      penaltyNotes.push('SAR Agency Standing reached 0/10: County SAR Oversight Board has permanently revoked your command.');
    }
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
  const reviewContext = {
    townName: cmd.townName,
    commanderName: cmd.commanderName,
    rescuedCount,
    totalPatients,
    repType: rep.type,
    location: rep.location,
    previousStreak,
    outcomeReason,
    injuredRtbCount,
    pulledOutRtbCount,
    wasFirstMission
  };

  let reviewPool;
  if (graceTriggered && !terminated) {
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
    pulledOutRtbCount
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

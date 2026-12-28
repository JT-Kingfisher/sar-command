import {
  CONFIG,
  HQ_TIERS,
  WEATHER_TYPES,
  NOAA_WEATHER_BULLETINS,
  COUNTY_AGENCIES,
  PULLOUT_FUNNY_CHANCE_BY_RISK,
  RADIO_PULLOUT_STORIES,
  AGENCY_ADMIN_REVIEWS,
  getCommanderRank,
  randInt,
  pick,
  formatDuration
} from './config.js';
import {
  state,
  saveGame,
  clearSavedGame,
  hasEquipment,
  generateIncidentReport,
  populateDispatchBoard
} from './state.js';
import {
  generateTerrainMap,
  getEffectiveTransitMinutes,
  getSearchGainPerMinute,
  getEffectiveHourlyRisk,
  buildAssignmentPreview,
  getMostUrgentMissingPatient,
  computeAssumedQuadrant,
  getDirectionAndProximity
} from './mapEngine.js';
import {
  showScreen,
  showToast,
  renderSearchScreen,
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
  const vol = state.commanderState.roster.find((v) => v.id === state.pendingAssignment.volunteerId);
  if (!vol || vol.status !== 'ready') {
    state.pendingAssignment = null;
    renderSearchScreen();
    return;
  }

  vol.status = 'assigned';
  vol.assignedTileId = state.pendingAssignment.tileId;
  vol.transitRemaining = state.pendingAssignment.travelMinutes;
  vol.transitTotal = state.pendingAssignment.travelMinutes;
  vol.routeWaypoints = state.pendingAssignment.waypoints.slice();

  state.pendingAssignment = null;

  const nextReady = state.commanderState.roster.find((v) => v.status === 'ready');
  state.selectedVolunteerId = nextReady ? nextReady.id : null;

  renderSearchScreen();
}

export function cancelPendingAssignment() {
  state.pendingAssignment = null;
  renderSearchScreen();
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
      { id: 'copy', label: 'Copy', style: 'secondary' },
      { id: 'understood', label: 'Understood', style: 'secondary' },
      { id: 'ack_lead', label: dropped ? 'Keep Sweeping' : 'Roger, Tracking', style: 'primary' }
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
export function generatePullOutTransmission(vol, tile, wasTileCleared = false) {
  const volId = typeof vol === 'object' && vol ? vol.id : null;
  const volName = typeof vol === 'object' && vol ? vol.name : String(vol || 'Searcher');
  const risk = Math.max(1, Math.min(5, Number(tile.risk) || 1));
  const funnyChance = PULLOUT_FUNNY_CHANCE_BY_RISK[risk] ?? 0.25;
  const isFunny = Math.random() < funnyChance;

  let story = '';
  let tier = 'funny';
  let overrideCost = 1;
  let penalties = null;
  let penaltyText = '';
  let overrideLabel = 'Stay in Field (-1 Inf)';
  let overrideSubtext = 'No stat penalties • Keep searching';

  if (isFunny) {
    story = pick(RADIO_PULLOUT_STORIES.funny)(tile.id);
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

  const tag = isFunny ? 'Pull-Out' : `Risk ${risk} Injury`;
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
        style: 'override'
      },
      { id: 'copy', label: 'Copy', style: 'secondary' },
      { id: 'roger_rtb', label: 'Roger, RTB', style: 'primary' }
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
        targetVol.transitRemaining = 0;
        targetVol.routeWaypoints = [];
        if (isCleared) {
          targetVol.status = 'ready';
          targetVol.assignedTileId = null;
        } else {
          targetVol.status = 'assigned';
          targetVol.assignedTileId = tile.id;
        }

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
        return true;
      }

      // Standard acknowledgement: pull the searcher out of the field to HQ
      targetVol.status = 'injured';
      targetVol.assignedTileId = null;
      targetVol.location = 'HQ';
      targetVol.transitRemaining = 0;
      targetVol.routeWaypoints = [];
      updateSearchStatus(-12);

      const firstReady = state.commanderState.roster.find((v) => v.status === 'ready');
      state.selectedVolunteerId = firstReady ? firstReady.id : null;
      renderSearchScreen();
      return true;
    }
  };

  return { isFunny, story, logLine, alert };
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
      { id: 'copy', label: 'Copy', style: 'secondary' },
      { id: 'understood', label: 'Understood', style: 'primary' }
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
 * Clears any queued or active incoming radio pop-up alerts and pending mission-end transitions.
 */
export function clearRadioAlerts() {
  state.radioAlertQueue = [];
  state.activeRadioAlert = null;
  state.pendingMissionEnd = null;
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
 * Structured response handler for #modal-radio-alert buttons.
 * Designed so branching choices (morale, orders, medical follow-ups) can be added cleanly later.
 */
export function handleRadioAlertChoice(choiceId) {
  const current = state.activeRadioAlert;
  if (!current) return;

  if (typeof current.onChoice === 'function') {
    const result = current.onChoice(choiceId, current);
    if (result === false) return;
  }

  state.activeRadioAlert = null;

  if (state.radioAlertQueue.length > 0) {
    showNextRadioAlert();
    return;
  }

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
    v.injuredInField = false;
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

  const currentWeather = pick(WEATHER_TYPES);
  const forecastWeather = pick(WEATHER_TYPES.filter((w) => w.id !== currentWeather.id));
  const weatherShiftMinute = randInt(120, 240);

  const truckNote = hasEquipment('command_truck') ? ' (4WD Truck -35%)' : '';
  const openingLogs = [
    `Weather: ${currentWeather.name} (${currentWeather.effectText}). Forecast: ${forecastWeather.name}.`,
    `Mobilizing crew HQ → Trailhead (${formatDuration(baseHqTransit)}${truckNote}).`,
    ...(missionPatients.length > 1 ? [`REGIONAL MULTI-CASUALTY: ${missionPatients.length} patients require rescue across the ${size}x${size} grid.`] : []),
    intelLog
  ];

  state.missionState = {
    report,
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
  if (!state.missionState || state.executionTimer !== null) return;
  const tile = state.missionState.tiles.find((t) => t.id === tileId);
  if (!tile || tile.cleared) return;

  const assignedHere = state.commanderState.roster.find((v) => v.assignedTileId === tileId);
  if (assignedHere) {
    assignedHere.status = 'ready';
    assignedHere.assignedTileId = null;
    assignedHere.transitRemaining = 0;
    assignedHere.transitTotal = 0;
    assignedHere.routeWaypoints = [];
    state.selectedVolunteerId = assignedHere.id;
    state.pendingAssignment = null;
    renderSearchScreen();
    return;
  }

  if (state.pendingAssignment && state.pendingAssignment.tileId === tileId) {
    state.pendingAssignment = null;
    renderSearchScreen();
    return;
  }

  let vol = state.commanderState.roster.find((v) => v.id === state.selectedVolunteerId && v.status === 'ready');
  if (!vol) {
    vol = state.commanderState.roster.find((v) => v.status === 'ready');
  }

  if (!vol) {
    const mobilizing = state.commanderState.roster.some((v) => v.status === 'assigned' && v.assignedTileId === 'TH');
    showToast(mobilizing ? 'Searchers must arrive at Trailhead first.' : 'All ready crew members are already assigned.');
    return;
  }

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

  assignedVolunteers.forEach((vol) => {
    // 1. Mobilizing HQ -> Trailhead
    if (vol.assignedTileId === 'TH') {
      vol.transitRemaining = Math.max(0, vol.transitRemaining - CONFIG.MINUTES_PER_TICK);
      if (vol.transitRemaining === 0) {
        vol.location = 'TH';
        vol.status = 'ready';
        vol.assignedTileId = null;
        vol.transitTotal = 0;
        vol.hqLegHours = 0;
        vol.routeWaypoints = [];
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

    // 2. Traveling to target quadrant
    if (vol.transitRemaining > 0) {
      vol.transitRemaining = Math.max(0, vol.transitRemaining - CONFIG.MINUTES_PER_TICK);
      const elapsedTransit = (vol.transitTotal || 1) - vol.transitRemaining;
      const waypoints = vol.routeWaypoints || [];

      if (vol.transitRemaining === 0) {
        vol.location = tile.id;
        vol.routeWaypoints = [];
        eventOccurred = true;
        eventLogs.push(`${vol.name} arrived at ${tile.id} (ready to search).`);
      } else if (waypoints.length > 1) {
        const frac = elapsedTransit / Math.max(1, vol.transitTotal || 1);
        const wpIdx = Math.min(waypoints.length - 1, Math.floor(frac * (waypoints.length - 1)));
        vol.location = waypoints[wpIdx];
      }
      return;
    }

    // 3. Actively searching the quadrant
    vol.location = tile.id;
    const gain = getSearchGainPerMinute(vol, tile);
    tile.progress = Math.min(100, tile.progress + gain);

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
export function toggleExecuteMission() {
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

  const anyAssigned = state.commanderState.roster.some((v) => v.status === 'assigned' && v.assignedTileId);
  if (!anyAssigned) {
    showToast('Assign at least one crew member first.');
    return;
  }

  state.pendingAssignment = null;
  renderSearchScreen();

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
  const wasFirstMission = !cmd.firstMissionDone;
  const previousStreak = cmd.consecutiveFailures || 0;
  const maxStrikes = CONFIG.MAX_CONSECUTIVE_FAILURES || 4;
  const stationLvl = cmd.station?.level || 1;

  cmd.firstMissionDone = true;
  cmd.dispatchRefreshedThisCycle = false;
  cmd.patientsRescued = (cmd.patientsRescued || 0) + rescuedCount;

  let pay = rep.failPay;
  let inf = 0;

  if (outcome === 'full') {
    pay = rep.successPay;
    inf = rep.influenceReward;
    cmd.missionsCompleted = (cmd.missionsCompleted || 0) + 1;
    cmd.consecutiveFailures = 0;
  } else if (outcome === 'partial' && rescuedCount > 0) {
    const ratio = rescuedCount / totalPatients;
    pay = Math.round((rep.failPay + (rep.successPay - rep.failPay) * ratio) / 10) * 10;
    inf = Math.max(1, Math.round(rep.influenceReward * ratio));
    cmd.missionsCompleted = (cmd.missionsCompleted || 0) + 1;
    // Partial success holds consecutiveFailures steady (no increment, no reset)
  } else {
    cmd.missionsFailed = (cmd.missionsFailed || 0) + 1;
    cmd.consecutiveFailures = Math.min(maxStrikes, previousStreak + 1);
  }

  // Reset field crew statuses and restore normal baseline stats before Strike 3 evaluation
  cmd.roster.forEach((v) => {
    v.status = 'ready';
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

  // Allow negative money (debt): add pay without clamping to $0
  cmd.money = (cmd.money || 0) + pay;

  const strikes = cmd.consecutiveFailures || 0;
  let fineAmount = 0;
  let infDelta = inf;
  let departedCrew = null;
  let nearWalkoutCrew = null;
  let terminated = false;
  const penaltyNotes = [];

  if (outcome === 'full' || (outcome === 'partial' && rescuedCount > 0)) {
    cmd.influence = Math.max(0, (cmd.influence || 0) + inf);
  } else {
    // Escalating 4-strike consecutive failure consequences
    if (strikes === 1) {
      const infLoss = Math.min(cmd.influence || 0, 1);
      cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
      infDelta = -infLoss;
      penaltyNotes.push('Strike 1 of 4: Formal Agency warning placed on your command file.');
      if (infLoss > 0) penaltyNotes.push(`-${infLoss} Influence (Agency confidence dip).`);
    } else if (strikes === 2) {
      const rawFine = 150 + (stationLvl - 1) * 100;
      fineAmount = rawFine;
      cmd.money -= fineAmount;
      const infLoss = Math.min(cmd.influence || 0, 2);
      cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
      infDelta = -infLoss;
      penaltyNotes.push(
        `Strike 2 of 4: Agency Oversight Fine (-$${fineAmount.toLocaleString()}) deducted from unit funds${cmd.money < 0 ? ' (account now in debt)' : ''}.`
      );
      if (infLoss > 0) penaltyNotes.push(`-${infLoss} Influence (oversight penalty).`);
    } else if (strikes === 3) {
      if (cmd.roster.length > 1) {
        const volPool = cmd.roster.filter((m) => m.type !== 'employee');
        const quitter = volPool.length > 0 ? pick(volPool) : pick(cmd.roster);
        cmd.roster = cmd.roster.filter((m) => m.id !== quitter.id);
        departedCrew = {
          name: quitter.name,
          role: quitter.type === 'employee' ? (quitter.role || 'SAR Specialist') : 'Local Volunteer'
        };
        const infLoss = Math.min(cmd.influence || 0, 2);
        cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
        infDelta = -infLoss;
        penaltyNotes.push(`Strike 3 of 4 (Morale Crisis): ${departedCrew.name} (${departedCrew.role}) resigned and walked off the roster.`);
        if (infLoss > 0) penaltyNotes.push(`-${infLoss} Influence (roster morale breakdown).`);
      } else {
        // Soft-lock safeguard: never drop roster to 0
        nearWalkoutCrew = cmd.roster[0]?.name || 'Your last volunteer';
        const rawFine = 200 + (stationLvl - 1) * 100;
        fineAmount = rawFine;
        cmd.money -= fineAmount;
        const infLoss = Math.min(cmd.influence || 0, 3);
        cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
        infDelta = -infLoss;
        penaltyNotes.push(
          `Strike 3 of 4 (Final Warning): ${nearWalkoutCrew} nearly walked out over safety concerns. Agency Probation Fine (-$${fineAmount.toLocaleString()}) deducted${cmd.money < 0 ? ' (account now in debt)' : ''}.`
        );
        if (infLoss > 0) penaltyNotes.push(`-${infLoss} Influence (probation penalty).`);
      }
    } else if (strikes >= maxStrikes) {
      terminated = true;
      const infLoss = Math.min(cmd.influence || 0, 4);
      cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
      infDelta = -infLoss;
      penaltyNotes.push(`Strike ${maxStrikes} of ${maxStrikes}: County SAR Oversight Board has permanently revoked your command.`);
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
    while (state.dispatchReports.length < CONFIG.DISPATCH_COUNT) {
      state.dispatchReports.push(generateIncidentReport());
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
    outcomeReason
  };

  let reviewPool;
  if (wasFirstMission) {
    reviewPool = (outcome === 'full' || (outcome === 'partial' && rescuedCount > 0))
      ? AGENCY_ADMIN_REVIEWS.first_mission_pass
      : AGENCY_ADMIN_REVIEWS.first_mission_fail;
  } else if (brokeStreak) {
    reviewPool = AGENCY_ADMIN_REVIEWS.streak_broken;
  } else {
    reviewPool = AGENCY_ADMIN_REVIEWS[outcomeReason] || AGENCY_ADMIN_REVIEWS.timer_expired;
  }
  const adminQuote = pick(reviewPool)(reviewContext);
  const terminationNotice = terminated
    ? pick(AGENCY_ADMIN_REVIEWS.termination)(reviewContext)
    : null;

  let adminBadge = 'COMMENDATION';
  let adminTone = 'emerald';
  if (outcomeReason === 'partial_success') {
    adminBadge = 'OPERATIONAL CAUTION';
    adminTone = 'amber';
  } else if (terminated) {
    adminBadge = 'TERMINATION NOTICE';
    adminTone = 'rose';
  } else if (outcome === 'fail') {
    adminBadge = strikes >= 3 ? 'FINAL WARNING' : 'FORMAL REPRIMAND';
    adminTone = strikes >= 3 ? 'rose' : 'amber';
  }

  const debriefSummary = {
    outcome,
    reason,
    outcomeReason,
    pay,
    fineAmount,
    netPay: pay - fineAmount,
    infDelta,
    previousStreak,
    strikes,
    maxStrikes,
    brokeStreak,
    adminBadge,
    adminTone,
    adminQuote,
    penaltyNotes,
    departedCrew,
    nearWalkoutCrew,
    terminated,
    terminationNotice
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

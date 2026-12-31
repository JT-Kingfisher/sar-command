import {
  CONFIG,
  MATURE_CONTENT_CHANCE,
  SEVERE_WEATHER_POLICY,
  WEATHER_TYPES,
  NOAA_WEATHER_BULLETINS,
  SEVERE_WEATHER_ADMIN_PROMPTS,
  CARRY_TIERS,
  PATIENT_LOCATED_STORIES,
  PULLOUT_FUNNY_CHANCE_BY_RISK,
  RADIO_PULLOUT_STORIES,
  RADIO_IC_PULLOUT_RESPONSES,
  RADIO_TRAILHEAD_PULLOUTS,
  RADIO_CLUE_STORIES,
  RADIO_CLUE_EXTRA_FOUND,
  RADIO_ARRIVAL_STORIES,
  TH_ENTRY_RISK_BY_CAP,
  getMissionDifficultyTier,
  isSevereWeather,
  getFieldGearStats,
  getCarryTierForCondition,
  inferGenderFromName,
  pick,
  formatDuration,
  formatClockHHMM,
  formatMoney
} from '../config.js';
import {
  state,
  getGearLevel,
  getMatureContentEnabled
} from '../state.js';
import {
  getEffectiveVolunteerStats,
  getEffectiveHourlyRisk,
  findShortestExtractionPath,
  estimateExtractionRemainingMinutes,
  computeExtractionWindowMinutes,
  getMostUrgentActivePatient,
  getDirectionAndProximity
} from '../mapEngine.js';
import {
  showToast,
  renderSearchScreen,
  pulseIdleCrewCard,
  hideRadioAlertModal
} from '../ui.js';
import {
  canStartThDuty,
  syncPatientExtractionEta,
  recalculateAllPatientAssumedTiles,
  appendMissionRadioLog,
  clearRadioAlerts,
  enqueueRadioAlerts,
  showNextRadioAlert,
  getBlockingIdleSearchers,
  canResumeMissionClock,
  updateSearchStatus,
  requestResumeMissionClock,
  getBuddyPartner,
  isBuddyPaired,
  getBuddyPairMembers,
  getBuddyTeamLabel,
  dissolveBuddyTeam,
  syncBuddyPartnerState
} from './shared.js';
import {
  beginPatientExtraction,
  orderCrewRest
} from './orders.js';
import {
  endMission
} from './debrief.js';

export {
  appendMissionRadioLog,
  clearRadioAlerts,
  enqueueRadioAlerts,
  showNextRadioAlert
};

/* =======================================================
   RADIO ALERTS, NARRATIVE BUILDERS & CHOICE RESOLVER
   ======================================================= */

/**
 * Builds the incoming VHF Radio Alert payload when a searcher finishes 30m Trailhead Duty.
 */
export function generateTrailheadReportAlert(vol, outcomeKind, intelVal, assumedId, story) {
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

  const pairMembers = getBuddyPairMembers(vol);
  const callerName = getBuddyTeamLabel(vol);
  const logLine = `${callerName} (TH — ${statusLabel}): "${story}"`;
  const alert = {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: 'trailhead_report',
    headerText: 'VHF CH 16 // TRAILHEAD REPORT',
    callerLabel: pairMembers.length > 1 ? 'Buddy Team' : 'Unit Callsign',
    callerDisplay: `${callerName} — Trailhead (TH)`,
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

  const pairMembers = getBuddyPairMembers(vol);
  const isPaired = pairMembers.length > 1;
  const lead = pairMembers[0] || vol;
  const callerName = getBuddyTeamLabel(lead);

  const { waypoints } = findShortestExtractionPath(tile.id, tierId);
  const carryEta = estimateExtractionRemainingMinutes(pairMembers, waypoints, 0, 0, tierId);
  const storyPool = PATIENT_LOCATED_STORIES[tierId] || PATIENT_LOCATED_STORIES.assisted;
  const story = pick(storyPool)({
    patient: patient.name,
    condition: patient.severity,
    quad: tile.id
  });

  pairMembers.forEach((m) => {
    m.status = 'ready';
    m.assignedTileId = null;
    m.moveOnly = false;
    m.pendingBuddyTargetId = null;
    m.location = tile.id;
    m.transitRemaining = 0;
    m.transitTotal = 0;
    m.transitStaminaCost = 0;
    m.routeWaypoints = [];
  });
  state.selectedVolunteerId = lead.id;

  const formatSignedMins = (delta) => `${delta >= 0 ? '+' : '-'}${Math.abs(delta)}m`;
  const modListText = win.modifiers.length > 0
    ? win.modifiers.map((m) => `${formatSignedMins(m.deltaMinutes)} ${m.label}`).join(', ')
    : '';
  const breakdownLogNote = modListText
    ? ` (Base ${formatClockHHMM(win.baseMinutes)}, ${modListText})`
    : '';
  const banner = `${patient.name} (${patient.severity}) • Extraction Window: ${formatClockHHMM(win.totalMinutes)}${breakdownLogNote}`;
  const logLine = `${callerName} LOCATED ${patient.name} in ${tile.id} (${tier.label}) — Extraction Window: ${formatClockHHMM(win.totalMinutes)}${breakdownLogNote}.`;

  const alert = {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: 'patient_located',
    layout: 'patient_located',
    headerText: 'VHF CH 16 // PATIENT LOCATED',
    callerLabel: isPaired ? 'Buddy Team Ready' : 'Locating Unit',
    callerName,
    quadrant: tile.id,
    statusLabel: isPaired ? '2-PERSON TEAM READY' : 'PATIENT LOCATED',
    statusTone: 'emerald',
    metaLabel: tier.label.toUpperCase(),
    metaTone: tier.id === 'litter' ? 'rose' : tier.id === 'assisted' ? 'amber' : 'emerald',
    weatherBanner: banner,
    extractionBreakdown: {
      patientName: patient.name,
      severity: patient.severity,
      baseMinutes: win.baseMinutes,
      modifiers: win.modifiers.map((m) => ({ ...m })),
      totalMinutes: win.totalMinutes
    },
    message: story,
    choices: [
      {
        id: 'begin_extract',
        label: 'Begin Extraction → TH',
        subtext: isPaired
          ? `2-Person Buddy Team Ready • Carry ETA: ~${formatDuration(carryEta)} • ${tier.label}`
          : `Solo carry ETA: ~${formatDuration(carryEta)} • ${tier.label}`,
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
      volunteerId: lead.id,
      patientId: patient.id,
      tileId: tile.id,
      carryTier: tierId,
      extractionWindow: win.totalMinutes
    },
    onChoice: (choiceId) => {
      if (!state.commanderState || !state.missionState) return 'hold';
      const targetVol = state.commanderState.roster.find((v) => v.id === lead.id);
      if (!targetVol) return 'hold';

      if (choiceId === 'begin_extract') {
        beginPatientExtraction(patient.id, targetVol.id, false);
        return 'auto_resume';
      }

      // Stabilize & Hold: patient stays 'located' on tile with Extraction Timer ticking
      const holdMembers = getBuddyPairMembers(targetVol);
      const holdLabel = getBuddyTeamLabel(targetVol);
      holdMembers.forEach((m) => {
        m.status = 'ready';
        m.assignedTileId = null;
        m.moveOnly = false;
        m.location = tile.id;
      });
      state.selectedVolunteerId = holdMembers[0]?.id || targetVol.id;
      state.holdRequestedInBatch = true;
      appendMissionRadioLog(
        `IC → ${holdLabel}: Stabilize ${patient.name} at ${tile.id} and hold for support.`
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
export function pickNoRepeat(pool, poolKey) {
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
export function shouldUseMatureVariant() {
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
    const coldLines = RADIO_CLUE_STORIES.cold.map((fn) => fn({ tileLabel }));
    story = pickNoRepeat(coldLines, 'clue_cold');
  } else {
    const { dir, prox } = getDirectionAndProximity(tile, targetTile);
    const clueLines = [
      ...RADIO_CLUE_STORIES.found.map((fn) => fn({ tileLabel, dir, prox })),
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
          targetVol.moveOnly = Boolean(transitResume.moveOnly);
          targetVol.transitRemaining = transitResume.transitRemaining;
          targetVol.transitTotal = transitResume.transitTotal;
          targetVol.routeWaypoints = Array.isArray(transitResume.routeWaypoints)
            ? transitResume.routeWaypoints.slice()
            : [];
          targetVol.transitStaminaCost = transitResume.transitStaminaCost || 0;
          targetVol.returningForThDuty = Boolean(transitResume.returningForThDuty);
        } else {
          targetVol.moveOnly = false;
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
        } else if (isBuddyPaired(targetVol)) {
          // Keep Buddy Team intact and lockstepped when kept in the field via Influence Override
          syncBuddyPartnerState(targetVol);
        }

        const firstReady = state.commanderState.roster.find((v) => v.status === 'ready');
        state.selectedVolunteerId = firstReady ? (getBuddyPairMembers(firstReady)[0]?.id || firstReady.id) : null;
        renderSearchScreen();
        return 'auto_resume';
      }

      // Standard acknowledgement: pull the searcher out of the field to HQ (with mid-carry setback & Buddy dissolve safety)
      const droppedPatientId = targetVol.extractingPatientId || (transitResume?.mode === 'extracting' ? transitResume.extractingPatientId : null);
      const formerPartner = dissolveBuddyTeam(targetVol);
      targetVol.status = 'injured';
      targetVol.rtbReason = isFunny ? 'pulled_out' : 'injured';
      targetVol.assignedTileId = null;
      targetVol.moveOnly = false;
      targetVol.pendingBuddyTargetId = null;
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

      let holdForBuddyDissolve = false;
      if (formerPartner && formerPartner.status !== 'injured') {
        const partnerStillCarrying = Boolean(
          droppedPatientId && formerPartner.status === 'extracting' && formerPartner.extractingPatientId === droppedPatientId
        );
        if (!partnerStillCarrying) {
          formerPartner.status = 'ready';
          formerPartner.location = tile.id;
          formerPartner.assignedTileId = null;
          formerPartner.moveOnly = false;
          formerPartner.pendingBuddyTargetId = null;
          formerPartner.assistingPatientId = null;
          formerPartner.transitRemaining = 0;
          formerPartner.transitTotal = 0;
          formerPartner.transitStaminaCost = 0;
          formerPartner.routeWaypoints = [];
          formerPartner.returningForThDuty = false;
          formerPartner.thDutyRemaining = 0;
          holdForBuddyDissolve = true;
          appendMissionRadioLog(`Buddy Team dissolved — ${formerPartner.name} standing by Ready @ ${tile.id}.`);
        } else {
          appendMissionRadioLog(`Buddy Team dissolved — ${formerPartner.name} continuing extraction solo.`);
        }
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
      state.selectedVolunteerId = firstReady ? (getBuddyPairMembers(firstReady)[0]?.id || firstReady.id) : null;
      renderSearchScreen();
      if (holdForDroppedPatient || holdForBuddyDissolve) return 'hold';
      return choiceId === 'understood_rtb' ? 'auto_resume' : 'hold';
    }
  };

  return { isFunny, story, logLine, alert };
}

/**
 * Computes the very-low Trailhead arrival setback probability (0% on Easy starter calls,
 * CAP-scaled 0.8%–2.4%, nudged slightly in severe weather/night, capped <= 3.5%).
 */
export function getTrailheadEntryRisk(vol) {
  if (!state.commanderState || !state.missionState) return 0;
  if (state.commanderState.difficulty !== 'hard' && !state.commanderState.firstMissionDone) {
    return 0;
  }
  const effectiveCap = Math.max(1, Math.min(5, Math.round(getEffectiveVolunteerStats(vol).capability || 1)));
  let risk = TH_ENTRY_RISK_BY_CAP[effectiveCap] ?? 0.016;
  const wxId = state.missionState.currentWeather?.id;
  if (wxId === 'storm' || wxId === 'winds') risk += 0.005;
  if (state.missionState.isNight) {
    const hlStats = getFieldGearStats('headlamps', getGearLevel('headlamps'));
    risk += 0.004 * (1 - (hlStats.mitigationPct || 0) / 100);
  }
  return Math.min(0.035, risk);
}

/**
 * Generates a Trailhead arrival pull-out transmission (75% funny/personal, 25% minor TH injury)
 * displaying Trailhead (TH) with full Influence Stay-in-Field override support.
 */
export function generateTrailheadPullOutTransmission(vol, resumeAsThDuty = false) {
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
          if (isBuddyPaired(targetVol)) syncBuddyPartnerState(targetVol);
          appendMissionRadioLog(`${getBuddyTeamLabel(targetVol)} proceeded into Trailhead Duty (${dutyMins}m).`);
        } else {
          targetVol.status = 'ready';
          if (isBuddyPaired(targetVol)) syncBuddyPartnerState(targetVol);
          state.selectedVolunteerId = getBuddyPairMembers(targetVol)[0]?.id || targetVol.id;
        }
        renderSearchScreen();
        return 'auto_resume';
      }

      // Standard acknowledgement: pull the searcher out to HQ (auto-dissolve Buddy Team if paired)
      const formerPartner = dissolveBuddyTeam(targetVol);
      targetVol.status = 'injured';
      targetVol.rtbReason = isFunny ? 'pulled_out' : 'injured';
      targetVol.assignedTileId = null;
      targetVol.moveOnly = false;
      targetVol.pendingBuddyTargetId = null;
      targetVol.location = 'HQ';
      targetVol.transitRemaining = 0;
      targetVol.transitTotal = 0;
      targetVol.transitStaminaCost = 0;
      targetVol.routeWaypoints = [];
      targetVol.returningForThDuty = false;
      targetVol.thDutyRemaining = 0;
      updateSearchStatus(-12);
      if (formerPartner && formerPartner.status !== 'injured') {
        formerPartner.status = 'ready';
        formerPartner.location = 'TH';
        formerPartner.assignedTileId = null;
        formerPartner.moveOnly = false;
        formerPartner.pendingBuddyTargetId = null;
        formerPartner.transitRemaining = 0;
        formerPartner.transitTotal = 0;
        formerPartner.transitStaminaCost = 0;
        formerPartner.routeWaypoints = [];
        formerPartner.returningForThDuty = false;
        formerPartner.thDutyRemaining = 0;
        appendMissionRadioLog(`Buddy Team dissolved — ${formerPartner.name} standing by Ready @ TH.`);
      }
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
export function rollQuadrantEntryRisk(vol, enteredTile) {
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
 * Generates the once-per-mission Agency Administrator Severe Weather Safety Check modal payload
 * when Heavy Storm conditions are active (Stand Down vs. Stay in Field).
 */
export function generateSevereWeatherSafetyCheck() {
  if (
    !state.missionState ||
    state.missionState.severeWeatherOfferShown ||
    (Number(state.missionState.severeWeatherStayBonus) || 0) > 0
  ) {
    return null;
  }
  if (!isSevereWeather(state.missionState.currentWeather)) return null;
  const patients = state.missionState.patients || [];
  const hasActivePatient = patients.some(
    (p) => p.status === 'missing' || p.status === 'located' || p.status === 'extracting'
  );
  if (!hasActivePatient) return null;

  // Lock immediately upon queuing so back-to-back severe weather shifts can never double-prompt
  state.missionState.severeWeatherOfferShown = true;

  const rep = state.missionState.report || {};
  const tier = getMissionDifficultyTier(rep);
  const policy = SEVERE_WEATHER_POLICY[tier] || SEVERE_WEATHER_POLICY.medium;
  const stayPct = Math.round((policy.stayRewardBonus || 0) * 100);
  const loc = rep.location || 'the search area';
  const wxName = state.missionState.currentWeather?.name || 'Severe Weather';

  const promptPool = (tier === 'hard' || rep.isRegional)
    ? SEVERE_WEATHER_ADMIN_PROMPTS.highRisk
    : tier === 'medium'
      ? SEVERE_WEATHER_ADMIN_PROMPTS.moderateRisk
      : SEVERE_WEATHER_ADMIN_PROMPTS.lowRisk;
  const promptMsg = pick(promptPool)({ location: loc, type: rep.type || 'SAR mission' });

  let standDownText = '0 Strikes • $0 Pay / 0 Inf • 0 Standing Loss';
  if (tier === 'easy') {
    const halfStipend = Math.round((rep.failPay || 0) * (policy.standDown.failPayMultiplier ?? 0.5));
    standDownText = `0 Strikes • 50% Fail Stipend (${formatMoney(halfStipend)}) • 0 Standing Loss`;
  } else if (tier === 'hard') {
    standDownText = `0 Strikes • -${formatMoney(policy.standDown.moneyFine || 50)} Fine • -${policy.standDown.infFine || 1} Inf • ${policy.standDown.standingDelta || -1} Standing`;
  }

  return {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: 'severe_weather_check',
    layout: 'severe_weather',
    headerText: 'AGENCY ADMINISTRATOR // WEATHER SAFETY CHECK',
    callerLabel: 'County SAR Oversight',
    callerDisplay: 'Agency Administrator — Storm Advisory',
    statusLabel: wxName.toUpperCase(),
    statusTone: 'rose',
    metaLabel: policy.label,
    metaTone: tier === 'hard' ? 'rose' : tier === 'medium' ? 'amber' : 'emerald',
    severeWeatherStakes: {
      standDownText,
      stayText: `+${stayPct}% Mission Rewards (Money & Inf)`
    },
    message: promptMsg,
    choices: [
      { id: 'stand_down', label: 'Stand Down', style: 'danger_secondary', resume: false },
      { id: 'stay_in_field', label: `Stay in Field (+${stayPct}%)`, style: 'primary', resume: true }
    ],
    context: {
      tier,
      stayRewardBonus: policy.stayRewardBonus
    },
    onChoice: (choiceId) => {
      if (!state.missionState) return 'hold';
      if (choiceId === 'stand_down') {
        appendMissionRadioLog(`IC → Agency Admin: Standing squad down due to ${wxName} conditions.`);
        state.pendingMissionEnd = null;
        clearRadioAlerts();
        endMission({ weatherStandDown: true });
        return 'ended';
      }
      if (!(Number(state.missionState.severeWeatherStayBonus) > 0)) {
        state.missionState.severeWeatherStayBonus = policy.stayRewardBonus;
      }
      appendMissionRadioLog(
        `IC → Agency Admin: Squad staying in the field (+${stayPct}% storm hazard bonus active).`
      );
      renderSearchScreen();
      showToast(`Storm Hazard Bonus active (+${stayPct}% mission rewards)!`, 'amber');
      return 'auto_resume';
    }
  };
}

/**
 * Generates an Arrival Radio Check-In alert payload when a searcher reaches their target quadrant.
 */
export function generateArrivalCheckIn(vol, tile) {
  const pairMembers = getBuddyPairMembers(vol);
  const lead = pairMembers[0] || vol;
  const teamLabel = getBuddyTeamLabel(lead);
  const lowestMember = pairMembers.reduce((worst, cur) => {
    const wStm = Number.isFinite(Number(worst.currentStamina)) ? Number(worst.currentStamina) : (worst.maxStamina || 4);
    const cStm = Number.isFinite(Number(cur.currentStamina)) ? Number(cur.currentStamina) : (cur.maxStamina || 4);
    return cStm < wStm ? cur : worst;
  }, lead);
  const maxStm = lowestMember.maxStamina || 4;
  const curStm = Number.isFinite(Number(lowestMember.currentStamina)) ? Number(lowestMember.currentStamina) : maxStm;
  const isTired = curStm <= (CONFIG.STAMINA_LOW_THRESHOLD ?? 1.5);
  const isFullStamina = pairMembers.every((m) => {
    const ms = m.maxStamina || 4;
    const cs = Number.isFinite(Number(m.currentStamina)) ? Number(m.currentStamina) : ms;
    return cs >= ms - 0.01;
  });
  const story = pickNoRepeat(
    isTired ? RADIO_ARRIVAL_STORIES.tired : RADIO_ARRIVAL_STORIES.fresh,
    isTired ? 'arrival_tired' : 'arrival_fresh'
  )(tile.id);
  const logLine = `${teamLabel} arrived at ${tile.id} (STM ${curStm.toFixed(1)}/${maxStm}) — awaiting search order.`;

  const alert = {
    id: 'alert-' + Math.random().toString(36).slice(2, 9),
    kind: 'sector_arrival',
    layout: 'arrival',
    headerText: 'VHF CH 16 // SECTOR ARRIVAL',
    callerLabel: pairMembers.length > 1 ? 'Buddy Team' : 'Unit Callsign',
    callerName: teamLabel,
    quadrant: tile.id,
    statusLabel: 'ON SECTOR',
    statusTone: isTired ? 'amber' : 'sky',
    metaLabel: pairMembers.length > 1 ? `MIN STM ${curStm.toFixed(1)}/${maxStm}` : `STM ${curStm.toFixed(1)}/${maxStm}`,
    message: story,
    choices: [
      { id: 'start_search', label: 'Start Searching', style: 'primary', role: 'start_search' },
      { id: 'rest_quick', label: 'Rest 20m (+1 STM)', style: 'secondary', role: 'rest', disabled: isFullStamina },
      { id: 'rest_full', label: 'Full Rest 1h 30m', style: 'secondary', role: 'rest', disabled: isFullStamina },
      { id: 'hold_orders', label: 'Hold for Orders', style: 'secondary', role: 'hold' }
    ],
    context: {
      volunteerId: lead.id,
      volunteerName: teamLabel,
      tileId: tile.id,
      currentStamina: curStm,
      maxStamina: maxStm
    },
    onChoice: (choiceId) => {
      if (!state.commanderState || !state.missionState) return 'hold';
      const targetVol = state.commanderState.roster.find((v) => v.id === lead.id);
      const targetTile = state.missionState.tiles.find((t) => t.id === tile.id);
      if (!targetVol || !targetTile) return 'hold';
      const activeMembers = getBuddyPairMembers(targetVol);
      const activeLabel = getBuddyTeamLabel(targetVol);

      if (choiceId === 'start_search') {
        if (targetTile.cleared) {
          activeMembers.forEach((m) => {
            m.status = 'ready';
            m.assignedTileId = null;
            m.moveOnly = false;
            m.location = tile.id;
          });
          renderSearchScreen();
          return 'hold';
        }
        activeMembers.forEach((m) => {
          m.status = 'assigned';
          m.assignedTileId = tile.id;
          m.moveOnly = false;
          m.transitRemaining = 0;
          m.transitTotal = 0;
          m.transitStaminaCost = 0;
          m.location = tile.id;
          m.routeWaypoints = [];
        });
        appendMissionRadioLog(`IC → ${activeLabel}: Cleared to start searching ${tile.id}.`);
        renderSearchScreen();
        return 'auto_resume';
      }

      if (choiceId === 'rest_quick' || choiceId === 'rest_full') {
        const canRest = activeMembers.some((m) => {
          const ms = m.maxStamina || 4;
          const cs = Number.isFinite(Number(m.currentStamina)) ? Number(m.currentStamina) : ms;
          return cs < ms - 0.01;
        });
        if (!canRest) return false;
        const rType = choiceId === 'rest_full' ? 'full' : 'quick';
        orderCrewRest(targetVol.id, rType, targetTile.cleared ? null : tile.id);
        appendMissionRadioLog(
          `IC → ${activeLabel}: Take a ${rType === 'full' ? '1h 30m full rest' : '20m quick rest'} at ${tile.id}${targetTile.cleared ? '.' : ', then begin searching.'}`
        );
        renderSearchScreen();
        return 'auto_resume';
      }

      // Hold for Orders: set ready at quadrant and keep clock paused
      activeMembers.forEach((m) => {
        m.status = 'ready';
        m.assignedTileId = null;
        m.moveOnly = false;
        m.location = tile.id;
        m.transitRemaining = 0;
        m.routeWaypoints = [];
      });
      state.selectedVolunteerId = activeMembers[0]?.id || targetVol.id;
      state.holdRequestedInBatch = true;
      appendMissionRadioLog(`IC → ${activeLabel}: Hold position at ${tile.id} and await orders.`);
      renderSearchScreen();
      return 'hold';
    }
  };

  return { story, logLine, alert };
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
    if (cbRes === false || cbRes === 'ended') return;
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
        requestResumeMissionClock();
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

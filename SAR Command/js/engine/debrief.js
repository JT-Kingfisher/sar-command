import {
  CONFIG,
  BACK_TO_BACK_CALLOUT_CHANCE,
  BACK_TO_BACK_SUCCESS_PAY_MULT,
  BACK_TO_BACK_FAIL_PAY_MULT,
  BACK_TO_BACK_FINE_MULT,
  BACK_TO_BACK_REFUSAL_FINE_CHANCE,
  BACK_TO_BACK_REFUSAL_FINE,
  SEVERE_WEATHER_POLICY,
  COUNTY_AGENCIES,
  AGENCY_ADMIN_REVIEWS,
  BACK_TO_BACK_PROMPTS,
  BACK_TO_BACK_DENY_LINES,
  SEVERE_WEATHER_DEBRIEF_NOTES,
  getMissionDifficultyTier,
  getCommanderRank,
  getStaminaTier,
  formatOwnedEquipmentNames,
  pick,
  formatMoney
} from '../config.js';
import {
  state,
  saveGame,
  clearSavedGame,
  syncPeakInfluence,
  getMaxDispatchMissions,
  generateIncidentReport,
  populateDispatchBoard
} from '../state.js';
import {
  showScreen,
  showToast,
  renderDebriefScreen
} from '../ui.js';
import {
  clearRadioAlerts,
  finalizeRealMissionTimer,
  stopExecutionLoop
} from './shared.js';

/* =======================================================
   AFTER-ACTION RESOLUTION, STANDING & DEBRIEF
   ======================================================= */

/**
 * Finalizes the mission (full, partial, or fail), tracks outcomeReason and consecutive
 * failure strikes, applies escalating Agency penalties, saves (or clears on termination),
 * and opens the After-Action Debrief.
 */
export function endMission(outcomeOrBool, reason) {
  stopExecutionLoop();
  finalizeRealMissionTimer();
  clearRadioAlerts();
  const weatherStandDown = Boolean(outcomeOrBool && typeof outcomeOrBool === 'object' && outcomeOrBool.weatherStandDown);
  const outcome = weatherStandDown
    ? 'stand_down'
    : (outcomeOrBool === true ? 'full' : outcomeOrBool === false ? 'fail' : outcomeOrBool);
  const rep = state.missionState.report;
  const patients = state.missionState.patients || [];
  const totalPatients = Math.max(1, patients.length);
  const rescuedCount = patients.filter((p) => p.status === 'rescued').length;
  // Record lossStage for any unresolved patients on timeout/abort/sidelined mission end
  if (!weatherStandDown) {
    patients.forEach((p) => {
      if (p.status === 'missing' && !p.lossStage) p.lossStage = 'search';
      else if ((p.status === 'located' || p.status === 'extracting') && !p.lossStage) p.lossStage = 'extraction';
    });
  }
  const extractionLosses = patients.filter((p) => p.status !== 'rescued' && p.lossStage === 'extraction').length;
  const searchLosses = patients.filter((p) => p.status !== 'rescued' && p.lossStage === 'search').length;

  const outcomeReason = weatherStandDown
    ? 'weather_stand_down'
    : outcome === 'full'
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
  const isChained = Boolean(state.missionState?.isChainedMission || rep.isBackToBackCallout);
  const stormBonusPct = !weatherStandDown ? (Number(state.missionState?.severeWeatherStayBonus) || 0) : 0;
  const difficultyTier = getMissionDifficultyTier(rep);
  const stormPolicy = SEVERE_WEATHER_POLICY[difficultyTier] || SEVERE_WEATHER_POLICY.medium;
  const standingStep = (isNight ? 2 : 1) + (isChained ? 1 : 0);
  const wasFirstMission = !cmd.firstMissionDone;
  const previousStreak = cmd.consecutiveFailures || 0;
  const maxStanding = CONFIG.AGENCY_STANDING_MAX ?? 15;
  const previousStanding = Number.isFinite(Number(cmd.agencyStanding))
    ? Math.max(CONFIG.AGENCY_STANDING_MIN ?? 0, Math.min(maxStanding, Math.round(Number(cmd.agencyStanding))))
    : (CONFIG.AGENCY_STANDING_START ?? 3);
  const maxStrikes = CONFIG.MAX_CONSECUTIVE_FAILURES || 4;
  const stationLvl = Number.isFinite(Number(cmd.station?.level)) ? Math.max(0, Math.floor(Number(cmd.station.level))) : 0;

  state.pendingBackToBack = null;
  cmd.firstMissionDone = true;
  cmd.dispatchRefreshedThisCycle = false;
  cmd.patientsRescued = (cmd.patientsRescued || 0) + rescuedCount;

  let pay = rep.failPay;
  let inf = 0;
  let graceTriggered = false;
  let standingDelta = 0;
  let standingAtMax = false;
  let stormPayBonus = 0;
  let stormInfBonus = 0;
  let standDownFine = 0;
  let standDownInfLoss = 0;

  if (weatherStandDown) {
    const sd = stormPolicy.standDown;
    pay = sd.failPayMultiplier > 0 ? Math.round((rep.failPay || 0) * sd.failPayMultiplier) : 0;
    inf = sd.failInfMultiplier > 0 ? Math.round((rep.failInf || 0) * sd.failInfMultiplier) : 0;
    standDownFine = sd.moneyFine || 0;
    standDownInfLoss = Math.min(cmd.influence || 0, sd.infFine || 0);
    const nextStanding = Math.max(CONFIG.AGENCY_STANDING_MIN ?? 0, previousStanding + (sd.standingDelta || 0));
    standingDelta = nextStanding - previousStanding;
    cmd.agencyStanding = nextStanding;
    // 0 strikes added on Weather Stand-Down
  } else if (outcome === 'full') {
    pay = rep.successPay;
    inf = rep.influenceReward + (isChained ? 1 : 0);
    if (stormBonusPct > 0) {
      stormPayBonus = Math.round(pay * stormBonusPct);
      if (inf > 0) {
        stormInfBonus = Math.max(0, Math.round(inf * (1 + stormBonusPct)) - inf);
        inf += stormInfBonus;
      }
    }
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
    if (stormBonusPct > 0) {
      stormPayBonus = Math.round(pay * stormBonusPct);
      if (inf > 0) {
        stormInfBonus = Math.max(0, Math.round(inf * (1 + stormBonusPct)) - inf);
        inf += stormInfBonus;
      }
    }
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

  // Capture pre-walkout crew composition & exact stamina/injury carry-over snapshot BEFORE resetting roster
  const crewCountsSnapshot = {
    total: cmd.roster.length,
    paid: cmd.roster.filter((v) => v.type === 'employee').length,
    vol: cmd.roster.filter((v) => v.type !== 'employee').length
  };
  const preResetCarryoverById = new Map();
  cmd.roster.forEach((v) => {
    const ms = Number.isFinite(Number(v.maxStamina))
      ? Math.max(3, Math.min(8, Math.round(Number(v.maxStamina))))
      : (v.type === 'employee' ? 6 : 4);
    const curStm = Number.isFinite(Number(v.currentStamina))
      ? Math.max(0, Math.min(ms, Number(v.currentStamina)))
      : ms;
    const isUnavailable = v.status === 'injured' || v.rtbReason === 'injured' || v.rtbReason === 'pulled_out';
    preResetCarryoverById.set(v.id, {
      id: v.id,
      name: v.name,
      role: v.type === 'employee' ? (v.role || 'SAR Specialist') : 'Local Volunteer',
      maxStamina: ms,
      currentStamina: Number(curStm.toFixed(2)),
      injuredInField: Boolean(v.injuredInField),
      injuryPenalties: v.tempPenalties ? { ...v.tempPenalties } : null,
      rtbReason: isUnavailable ? (v.rtbReason === 'pulled_out' ? 'pulled_out' : 'injured') : null,
      isUnavailable
    });
  });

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
    v.moveOnly = false;
    v.buddyPartnerId = null;
    v.pendingBuddyTargetId = null;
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

  // Standing 10 (+10% Mission Money Bonus — includes the mission that reaches Standing 10; skipped on Stand-Down)
  const standingPayBonus = (!weatherStandDown && cmd.agencyStanding >= (CONFIG.AGENCY_STANDING_PAY_BONUS_MIN ?? 10) && pay > 0)
    ? Math.round(pay * 0.10)
    : 0;

  // Allow negative money (debt): add pay + standing bonus + storm bonus without clamping to $0
  cmd.money = (cmd.money || 0) + pay + standingPayBonus + stormPayBonus;

  const strikes = cmd.consecutiveFailures || 0;
  let fineAmount = 0;
  let infDelta = inf;
  let departedCrew = null;
  let nearWalkoutCrew = null;
  let terminated = false;
  let terminationReason = null;
  const penaltyNotes = [];

  if (weatherStandDown) {
    if (standDownFine > 0) {
      fineAmount = standDownFine;
      cmd.money -= fineAmount;
    }
    infDelta = inf - standDownInfLoss;
    cmd.influence = Math.max(0, (cmd.influence || 0) + infDelta);
    if (difficultyTier === 'easy') {
      penaltyNotes.push(`Weather Stand-Down (Easy): 0 Strikes • 50% Fail Stipend (+${formatMoney(pay)}) • 0 Standing Loss.`);
    } else if (difficultyTier === 'medium') {
      penaltyNotes.push('Weather Stand-Down (Medium): 0 Strikes • $0 Pay / 0 Inf • 0 Standing Loss.');
    } else {
      penaltyNotes.push(
        `Weather Stand-Down (Hard): 0 Strikes • ${formatMoney(-fineAmount)} Emergency Handoff Fine • -${standDownInfLoss} Inf • ${standingDelta} Standing.`
      );
    }
  } else if (outcome === 'full' || (outcome === 'partial' && rescuedCount > 0)) {
    cmd.influence = Math.max(0, (cmd.influence || 0) + inf);
  } else if (graceTriggered) {
    infDelta = 0;
    penaltyNotes.push(
      `First-Failure Grace (Easy Mode): SAR Agency Standing ${standingDelta} as a warning. No strike, fine, or Influence loss applied — future failures carry full strikes and penalties.`
    );
  } else {
    const extraNightInf = isNight ? 1 : 0;
    const fineMult = (isNight ? 1.5 : 1.0) * (isChained ? BACK_TO_BACK_FINE_MULT : 1.0);
    const fineReasonTags = [];
    if (isNight) fineReasonTags.push('+50% Night Ops');
    if (isChained) fineReasonTags.push('+50% Back-to-Back');
    const fineTagSuffix = fineReasonTags.length > 0 ? `, ${fineReasonTags.join(' & ')}` : '';

    // Escalating 4-strike consecutive failure consequences (with Night Ops & Back-to-Back multipliers)
    if (strikes === 1) {
      const infLoss = Math.min(cmd.influence || 0, 1 + extraNightInf);
      cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
      infDelta = -infLoss;
      penaltyNotes.push('Strike 1 of 4: Formal Agency warning placed on your command file.');
      if (infLoss > 0) penaltyNotes.push(`-${infLoss} Influence (${isNight ? 'Agency dip + Night Ops penalty' : 'Agency confidence dip'}).`);
    } else if (strikes === 2) {
      const rawFine = Math.round((150 + Math.max(0, stationLvl - 1) * 100) * fineMult);
      fineAmount = rawFine;
      cmd.money -= fineAmount;
      const infLoss = Math.min(cmd.influence || 0, 2 + extraNightInf);
      cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
      infDelta = -infLoss;
      penaltyNotes.push(
        `Strike 2 of 4: Agency Oversight Fine (${formatMoney(-fineAmount)}${fineTagSuffix}) deducted from unit funds${cmd.money < 0 ? ' (account now in debt)' : ''}.`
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
        const rawFine = Math.round((200 + Math.max(0, stationLvl - 1) * 100) * fineMult);
        fineAmount = rawFine;
        cmd.money -= fineAmount;
        const infLoss = Math.min(cmd.influence || 0, 3 + extraNightInf);
        cmd.influence = Math.max(0, (cmd.influence || 0) - infLoss);
        infDelta = -infLoss;
        penaltyNotes.push(
          `Strike 3 of 4 (Final Warning): ${nearWalkoutCrew} nearly walked out over safety concerns. Agency Probation Fine (${formatMoney(-fineAmount)}${fineTagSuffix}) deducted${cmd.money < 0 ? ' (account now in debt)' : ''}.`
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
    if (isChained) {
      penaltyNotes.push('Back-to-Back Priority Failure Stakes: -50% fail stipend, -1 extra SAR Agency Standing, and +50% Strike 2+ oversight fines.');
    }
  }

  // Dual Game Over Termination Check: SAR Agency Standing 0/15 OR 4 Consecutive Failures
  const hitMaxStrikes = !weatherStandDown && !graceTriggered && strikes >= maxStrikes;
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

  cmd.rank = getCommanderRank(stationLvl).title;
  const peakInf = syncPeakInfluence(cmd);
  if (cmd.agencies && typeof cmd.agencies === 'object') {
    COUNTY_AGENCIES.forEach((def) => {
      if (!cmd.agencies[def.id]) {
        cmd.agencies[def.id] = { influence: 0, priority: false };
      }
      cmd.agencies[def.id].influence = Math.max(
        cmd.agencies[def.id].influence || 0,
        peakInf
      );
      const tier1Min = def.tiers?.[0]?.unlockInfluence ?? 0;
      if (peakInf >= tier1Min) {
        cmd.agencies[def.id].priority = true;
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
  if (weatherStandDown) {
    reviewPool = SEVERE_WEATHER_DEBRIEF_NOTES[difficultyTier] || SEVERE_WEATHER_DEBRIEF_NOTES.medium;
  } else if (victoryJustAchieved) {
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
  } else if (weatherStandDown) {
    adminBadge = 'SAFETY STAND-DOWN';
    adminTone = 'amber';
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
  const outcomeLabel = weatherStandDown
    ? 'Weather Stand-Down'
    : outcome === 'full'
      ? 'Full Success'
      : outcome === 'partial'
        ? 'Partial Success'
        : 'Failure';
  const missionSnapshot = {
    commander: {
      commanderName: cmd.commanderName || 'Commander',
      townName: cmd.townName || 'Unknown',
      difficulty: cmd.difficulty === 'hard' ? 'Hard' : 'Easy',
      hqLevel: stationLvl,
      agencyStanding: cmd.agencyStanding ?? (CONFIG.AGENCY_STANDING_START ?? 3),
      standingMax: CONFIG.AGENCY_STANDING_MAX ?? 15,
      standingDelta,
      strikes,
      maxStrikes,
      money: cmd.money || 0,
      influence: cmd.influence || 0,
      ownedEquipmentNames: formatOwnedEquipmentNames(cmd)
    },
    report: {
      type: rep.type || 'Unknown Incident',
      gridSize: state.missionState.gridSize || rep.gridSize || 4,
      isNight,
      isChainedMission: isChained,
      location: rep.location || 'Backcountry',
      maxMinutes: rep.maxMinutes ?? Math.round((rep.maxHours ?? 12) * 60)
    },
    telemetry: {
      intelStart: tel.intelStart ?? (rep.intel || 0),
      weatherStart: tel.weatherStart || state.missionState.currentWeather?.name || 'Clear Skies',
      weatherEnd: tel.weatherEnd || state.missionState.currentWeather?.name || 'Clear Skies',
      weatherHistory: Array.isArray(tel.weatherHistory) && tel.weatherHistory.length > 0
        ? [...tel.weatherHistory]
        : [tel.weatherStart || state.missionState.currentWeather?.name || 'Clear Skies'],
      restsTaken: tel.restsTaken || 0,
      pullOutsFunny: tel.pullOutsFunny || 0,
      injuries: tel.injuries || 0,
      transitSetbacks: tel.transitSetbacks || 0,
      influenceOverrides: tel.influenceOverrides || 0,
      thDutyRolls: Array.isArray(tel.thDutyRolls) ? [...tel.thDutyRolls] : [],
      litterAssists: tel.litterAssists || 0,
      buddyTeamsFormed: tel.buddyTeamsFormed || 0,
      agenciesCalled: Array.isArray(tel.agenciesCalled) ? [...tel.agenciesCalled] : [],
      idleOverridesUsed: tel.idleOverridesUsed || 0,
      severeWeatherStayBonus: stormBonusPct,
      realStartMs: tel.realStartMs ?? null,
      realEndMs: tel.realEndMs ?? null,
      realTotalMs: Number(tel.realTotalMs) || 0,
      realPausedMs: Number(tel.realPausedMs) || 0,
      realActiveMs: Number(tel.realActiveMs) || 0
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

  // HQ Level 4 Back-to-Back Priority Callout Eligibility (hard cap: 1 chain per mission, pass or fail)
  const remainingCarryover = cmd.roster
    .map((v) => preResetCarryoverById.get(v.id))
    .filter(Boolean);
  const hasFieldReadyCrew = remainingCarryover.some((c) => !c.isUnavailable);
  const forcedByDev = Boolean(state.devForceBackToBack);
  if (forcedByDev) state.devForceBackToBack = false;

  const eligibleForBackToBack =
    stationLvl >= 4 &&
    !weatherStandDown &&
    !isChained &&
    !terminated &&
    !victoryJustAchieved &&
    hasFieldReadyCrew;

  if (eligibleForBackToBack && (forcedByDev || Math.random() < BACK_TO_BACK_CALLOUT_CHANCE)) {
    const calloutReport = generateIncidentReport();
    calloutReport.baseSuccessPay = calloutReport.successPay;
    calloutReport.baseFailPay = calloutReport.failPay;
    calloutReport.successPay = Math.round((calloutReport.baseSuccessPay * BACK_TO_BACK_SUCCESS_PAY_MULT) / 10) * 10;
    calloutReport.failPay = Math.round((calloutReport.baseFailPay * BACK_TO_BACK_FAIL_PAY_MULT) / 10) * 10;
    calloutReport.isBackToBackCallout = true;

    const promptPool = (outcome === 'full' || outcome === 'partial')
      ? BACK_TO_BACK_PROMPTS.afterWin
      : BACK_TO_BACK_PROMPTS.afterLoss;
    const adminPrompt = pick(promptPool)({
      townName: cmd.townName,
      commanderName: cmd.commanderName
    });

    state.pendingBackToBack = {
      status: 'pending',
      report: calloutReport,
      crewCarryover: remainingCarryover,
      adminPrompt,
      refusalOutcome: null
    };
  }

  const debriefSummary = {
    outcome,
    reason,
    outcomeReason,
    weatherStandDown,
    difficultyTier,
    isNight,
    isChainedMission: isChained,
    stormBonusPct,
    stormPayBonus,
    stormInfBonus,
    pay,
    standingPayBonus,
    fineAmount,
    netPay: pay + standingPayBonus + stormPayBonus - fineAmount,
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
    backToBack: state.pendingBackToBack,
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

/**
 * Handles the player selecting "Deny Call" on an HQ Level 4 Back-to-Back Priority Callout:
 * deducts -1 SAR Agency Standing, rolls 40% for a $350 administrative refusal fine (debt allowed),
 * checks Standing 0 Game Over, saves (or clears on termination), and re-renders Debrief cleanly.
 */
export function denyBackToBackCall() {
  if (
    !state.pendingBackToBack ||
    state.pendingBackToBack.status !== 'pending' ||
    !state.commanderState ||
    !state.lastDebrief
  ) {
    return false;
  }

  const cmd = state.commanderState;
  const minStand = CONFIG.AGENCY_STANDING_MIN ?? 0;
  const prevStand = Number.isFinite(Number(cmd.agencyStanding)) ? Math.round(Number(cmd.agencyStanding)) : 3;
  const nextStand = Math.max(minStand, prevStand - 1);
  const actualStandingDelta = nextStand - prevStand;
  cmd.agencyStanding = nextStand;

  const fined = Math.random() < BACK_TO_BACK_REFUSAL_FINE_CHANCE;
  const refusalFine = fined ? BACK_TO_BACK_REFUSAL_FINE : 0;
  if (refusalFine > 0) {
    cmd.money = (cmd.money || 0) - refusalFine;
  }

  const linePool = refusalFine > 0 ? BACK_TO_BACK_DENY_LINES.withFine : BACK_TO_BACK_DENY_LINES.noFine;
  const adminLine = pick(linePool)({
    fine: formatMoney(refusalFine),
    townName: cmd.townName,
    commanderName: cmd.commanderName
  });

  state.pendingBackToBack.status = 'denied';
  state.pendingBackToBack.refusalOutcome = {
    standingDelta: actualStandingDelta,
    fineAmount: refusalFine,
    adminLine
  };

  const debrief = state.lastDebrief;
  debrief.agencyStanding = cmd.agencyStanding;
  debrief.standingDelta = (debrief.standingDelta || 0) + actualStandingDelta;
  debrief.standingAtMax = false;
  if (refusalFine > 0) {
    debrief.fineAmount = (debrief.fineAmount || 0) + refusalFine;
    debrief.netPay = (debrief.netPay || 0) - refusalFine;
  }
  debrief.backToBack = state.pendingBackToBack;

  if (debrief.missionSnapshot?.commander) {
    debrief.missionSnapshot.commander.agencyStanding = cmd.agencyStanding;
    debrief.missionSnapshot.commander.standingDelta = debrief.standingDelta;
    debrief.missionSnapshot.commander.money = cmd.money;
  }

  if (cmd.agencyStanding <= minStand) {
    debrief.terminated = true;
    debrief.terminationReason = 'standing_zero';
    debrief.terminationNotice = pick(AGENCY_ADMIN_REVIEWS.termination_standing_zero)({
      commanderName: cmd.commanderName,
      townName: cmd.townName
    });
    debrief.adminBadge = 'TERMINATION NOTICE';
    debrief.adminTone = 'rose';
    clearSavedGame();
  } else {
    saveGame(false);
  }

  const modal = document.getElementById('modal-back-to-back');
  if (modal) modal.classList.add('hidden');

  renderDebriefScreen(debrief, { preserveNotes: true });
  showToast(
    refusalFine > 0
      ? `Callout denied: -1 Standing & ${formatMoney(-refusalFine)} refusal fine.`
      : 'Callout denied: -1 SAR Agency Standing (no fine issued).'
  );
  return true;
}

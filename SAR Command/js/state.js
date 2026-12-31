import {
  CONFIG,
  COMMANDER_RANKS,
  HQ_TIERS,
  HQ_DIFFICULTY_WEIGHTS,
  SPECIALIST_TEMPLATES,
  COUNTY_AGENCIES,
  LOCATION_NAMES,
  VOLUNTEER_BACKGROUNDS,
  TUTORIAL_EVENT_TEMPLATES,
  EVENT_TEMPLATES,
  REGIONAL_INJURY_PROFILES,
  WEATHER_TYPES,
  EQUIPMENT_CATALOG,
  getCommanderRank,
  getStaminaTier,
  getFieldGearLevel,
  normalizeFieldGearId,
  getEffectivePeakInfluence,
  isSevereWeather,
  randInt,
  pick,
  generatePersonName,
  generateGenderedPerson,
  inferGenderFromName
} from './config.js';

/* =======================================================
   SHARED MUTABLE APPLICATION STATE
   ======================================================= */
export const state = {
  commanderState: null,
  dispatchReports: [],
  missionState: null,
  selectedVolunteerId: null,
  pendingAssignment: null,
  pendingTownName: '',
  pendingDifficulty: 'easy',
  executionTimer: null,
  hireableCandidates: [],
  volunteerCandidates: [],
  rosterTab: 'volunteers',
  pendingDismissId: null,
  radioAlertQueue: [],
  activeRadioAlert: null,
  pendingMissionEnd: null,
  lastDebrief: null,
  holdRequestedInBatch: false,
  selectedReportId: null,
  pendingStormReportId: null,
  inspectedTileId: null,
  selectedHqAgencyId: null,
  selectedSupportAgencyId: null,
  pendingBackToBack: null,
  devForceBackToBack: false,
  devRevealPatients: false
};

/**
 * Keeps commanderState.peakInfluence monotonically >= current influence so
 * permanent County Services tier unlocks never re-lock when Influence is spent.
 */
export function syncPeakInfluence(cmd = state.commanderState) {
  if (!cmd) return 0;
  const peak = getEffectivePeakInfluence(cmd);
  cmd.peakInfluence = peak;
  return peak;
}

let toastNotifier = null;

/**
 * Registers a toast callback from main.js so state.js stays decoupled from ui.js.
 */
export function setToastNotifier(fn) {
  toastNotifier = fn;
}

/**
 * Returns default persistent Game Settings (backwards-compatible with v6+ saves).
 */
export function createDefaultSettings() {
  return {
    missionPace: 1,
    weatherAlerts: true,
    defaultOperationMode: 'check_in',
    matureContent: false
  };
}

/**
 * Returns default persistent Tutorial state for a brand-new career.
 */
export function createDefaultTutorialState() {
  return {
    enabled: true,
    welcomeShown: false,
    seen: {}
  };
}

export function isTutorialEnabled(cmd = state.commanderState) {
  return Boolean(cmd?.tutorial?.enabled);
}

export function hasSeenTutorialTip(cmd = state.commanderState, tipId) {
  if (!tipId) return true;
  return Boolean(cmd?.tutorial?.seen?.[tipId]);
}

export function markTutorialTipSeen(cmd = state.commanderState, tipId) {
  if (!cmd || !tipId) return;
  if (!cmd.tutorial || typeof cmd.tutorial !== 'object') {
    cmd.tutorial = createDefaultTutorialState();
  }
  if (!cmd.tutorial.seen || typeof cmd.tutorial.seen !== 'object') {
    cmd.tutorial.seen = {};
  }
  cmd.tutorial.seen[tipId] = true;
  saveGame(false);
}

export function setTutorialEnabled(enabled) {
  if (!state.commanderState) return;
  if (!state.commanderState.tutorial || typeof state.commanderState.tutorial !== 'object') {
    state.commanderState.tutorial = createDefaultTutorialState();
  }
  state.commanderState.tutorial.enabled = Boolean(enabled);
  saveGame(false);
}

export function resetTutorialTips() {
  if (!state.commanderState) return;
  state.commanderState.tutorial = createDefaultTutorialState();
  saveGame(false);
}

/**
 * Returns the active Mission Pace multiplier (1 = default half-speed tactical pace, 2 = original speed).
 */
export function getMissionPace() {
  return state.commanderState?.settings?.missionPace === 2 ? 2 : 1;
}

/**
 * Returns true when incoming Weather Alert radio pop-ups & clock pauses are enabled (default: true).
 */
export function getWeatherAlertsEnabled() {
  return state.commanderState?.settings?.weatherAlerts !== false;
}

/**
 * Returns the default mission arrival order ('check_in' | 'auto_search', default: 'check_in').
 */
export function getDefaultOperationMode() {
  return state.commanderState?.settings?.defaultOperationMode === 'auto_search'
    ? 'auto_search'
    : 'check_in';
}

/**
 * Returns true when occasional Mature Content radio variants are enabled (default: false).
 */
export function getMatureContentEnabled() {
  return state.commanderState?.settings?.matureContent === true;
}

/**
 * Returns the commander's numeric HQ station level (0..4) safely without coercing 0 to 1.
 */
export function getStationLevel(cmd = state.commanderState) {
  const raw = cmd?.station?.level;
  return Number.isFinite(Number(raw)) ? Math.max(0, Math.floor(Number(raw))) : 0;
}

/**
 * Creates a fresh Commander State with all roadmap placeholders.
 */
export function createNewCommanderState(commanderName, townName, difficulty = 'easy') {
  const isHard = difficulty === 'hard';
  const startInfluence = isHard ? 0 : 2;
  const vol1 = createVolunteer('vol-1');
  let vol2 = createVolunteer('vol-2');
  // Ensure the two starting volunteers have distinct stat blocks
  let attempts = 0;
  while (
    attempts < 10 &&
    vol2.stats.travelSpeed === vol1.stats.travelSpeed &&
    vol2.stats.searchSpeed === vol1.stats.searchSpeed &&
    vol2.stats.capability === vol1.stats.capability
  ) {
    vol2 = createVolunteer('vol-2');
    attempts++;
  }

  return {
    saveVersion: CONFIG.SAVE_VERSION,
    commanderName: commanderName.trim(),
    townName: townName,
    difficulty: isHard ? 'hard' : 'easy',
    rank: getCommanderRank(0).title,
    money: 0,
    influence: startInfluence,
    peakInfluence: startInfluence,
    agencyStanding: CONFIG.AGENCY_STANDING_START ?? 3,
    victoryAchieved: false,
    consecutiveFailures: 0,
    firstFailureGraceUsed: isHard,
    missionsCompleted: 0,
    missionsFailed: 0,
    patientsRescued: 0,
    firstMissionDone: isHard,
    dispatchRefreshedThisCycle: false,
    standingOrders: 'checkin',
    settings: createDefaultSettings(),
    tutorial: createDefaultTutorialState(),
    station: {
      name: 'Canvas Command Tent',
      level: 0,
      maxVolunteers: 2,
      vehicleBays: 0,
      intelBonus: 0,
      upgrades: ['Canvas Command Tent']
    },
    roster: [vol1, vol2],
    // Dormant Roadmap Structures
    employees: [],
    equipment: {
      atvs: [],
      drones: [],
      trucks: [],
      gear: [],
      gearLevels: {
        vhf_radios: 0,
        trauma_med_kits: 0,
        headlamps: 0,
        climbing_rig: 0
      }
    },
    supplies: {
      food: 0,
      water: 0,
      medical: 0
    },
    agencies: {
      police: { influence: startInfluence, priority: false },
      fire: { influence: startInfluence, priority: false },
      ems: { influence: startInfluence, priority: false },
      guard: { influence: startInfluence, priority: false }
    }
  };
}

/**
 * Rolls max stamina for a Local Volunteer (Low 3-4 most common, Medium 5-6 for stronger locals).
 */
function rollVolunteerMaxStamina() {
  return Math.random() < 0.65 ? randInt(3, 4) : randInt(5, 6);
}

/**
 * Generates an individual volunteer object with modest randomized baseline stats (1-3)
 * and Low/Medium max stamina (3-6).
 */
export function createVolunteer(id) {
  const maxStamina = rollVolunteerMaxStamina();
  const person = generateGenderedPerson();
  return {
    id,
    name: person.name,
    gender: person.gender,
    type: 'volunteer',
    status: 'ready', // 'ready' | 'assigned' | 'resting' | 'injured'
    rtbReason: null, // null | 'injured' | 'pulled_out'
    assignedTileId: null,
    location: 'HQ',
    transitRemaining: 0,
    transitTotal: 0,
    transitStaminaCost: 0,
    hqLegHours: 0,
    routeWaypoints: [],
    maxStamina,
    staminaTier: getStaminaTier(maxStamina),
    currentStamina: maxStamina,
    restMinutesRemaining: 0,
    restType: null,
    restResumeTileId: null,
    stats: {
      travelSpeed: randInt(1, 3),
      searchSpeed: randInt(1, 3),
      capability: randInt(1, 3)
    }
  };
}

/**
 * Builds a single hireable SAR specialist candidate from a template (Medium-High stamina 5-8).
 */
export function createSpecialistCandidate(tpl) {
  const travelSpeed = randInt(tpl.statsRange.travelSpeed[0], tpl.statsRange.travelSpeed[1]);
  const searchSpeed = randInt(tpl.statsRange.searchSpeed[0], tpl.statsRange.searchSpeed[1]);
  const capability = randInt(tpl.statsRange.capability[0], tpl.statsRange.capability[1]);
  const stamRange = Array.isArray(tpl.staminaRange) ? tpl.staminaRange : [5, 7];
  const maxStamina = randInt(stamRange[0], stamRange[1]);
  const statBonus = (travelSpeed + searchSpeed + capability - 10) * 45 + Math.max(0, maxStamina - 6) * 30;
  const cost = Math.round((tpl.baseCost + Math.max(0, statBonus)) / 10) * 10;

  const person = generateGenderedPerson();
  return {
    id: 'cand-' + Math.random().toString(36).slice(2, 9),
    name: person.name,
    gender: person.gender,
    role: tpl.role,
    specialty: tpl.specialty,
    cost,
    maxStamina,
    staminaTier: getStaminaTier(maxStamina),
    stats: { travelSpeed, searchSpeed, capability }
  };
}

/**
 * Generates 3 hireable SAR specialists (Trail Tracker, Swiftwater Specialist, Alpine Medic).
 */
export function generateHireableCandidates() {
  state.hireableCandidates = SPECIALIST_TEMPLATES.map((tpl) => createSpecialistCandidate(tpl));
}

/**
 * Builds a single local volunteer candidate (1-3 stat scale, Low/Medium stamina, low $60-$120 onboarding fee).
 */
export function createVolunteerCandidate() {
  const travelSpeed = randInt(1, 3);
  const searchSpeed = randInt(1, 3);
  const capability = randInt(1, 3);
  const maxStamina = rollVolunteerMaxStamina();
  const statTotal = travelSpeed + searchSpeed + capability;
  const cost = Math.max(60, Math.min(120, Math.round((60 + (statTotal - 3) * 8 + (maxStamina - 3) * 6) / 10) * 10));

  const person = generateGenderedPerson();
  return {
    id: 'vcand-' + Math.random().toString(36).slice(2, 9),
    name: person.name,
    gender: person.gender,
    type: 'volunteer',
    role: 'Local Volunteer',
    background: pick(VOLUNTEER_BACKGROUNDS),
    cost,
    maxStamina,
    staminaTier: getStaminaTier(maxStamina),
    stats: { travelSpeed, searchSpeed, capability }
  };
}

/**
 * Generates 3 randomized local volunteer candidates for the Crew Roster.
 */
export function generateVolunteerCandidates() {
  state.volunteerCandidates = [
    createVolunteerCandidate(),
    createVolunteerCandidate(),
    createVolunteerCandidate()
  ];
}

/**
 * Returns true when the player is still on their first-mission tutorial dispatch cycle at HQ Level 0.
 * Upgrading to HQ Level 1+ immediately unlocks normal weighted dispatch generation.
 */
export function isFirstMissionTutorialActive() {
  const cmd = state.commanderState;
  if (!cmd) return false;
  return getStationLevel(cmd) === 0 && !cmd.firstMissionDone && (cmd.missionsCompleted || 0) === 0 && (cmd.missionsFailed || 0) === 0;
}

const WORLD_MAP_HQ_ANCHOR = { x: 0.48, y: 0.84 };

/**
 * Returns the maximum number of simultaneous Dispatch calls for the current HQ tier (3 -> 4 -> 5 -> 6).
 */
export function getMaxDispatchMissions() {
  const lvl = getStationLevel();
  const tier = HQ_TIERS.find((t) => t.level === lvl) || HQ_TIERS[0];
  return tier.maxMissions || CONFIG.DISPATCH_COUNT || 3;
}

/**
 * Maps an incident type to normalized [x, y] region bounds matching worldMapCanvas.js:
 * - North Alpine Peaks: Avalanche, Climber, Plane Crash
 * - East River Gorge: Missing Rafters / River / Gorge
 * - South/SW Foothill Highway & Campgrounds: Bus Slide-Off, Campers
 * - Central/NW Deep Timber & Trails: Hikers, Trail Runners, Berry Pickers, Hunters, Scouts, Wildfire
 */
function getRegionBoundsForIncident(incidentType = '') {
  const label = String(incidentType).toLowerCase();
  if (label.includes('avalanche') || label.includes('climber') || label.includes('plane') || label.includes('peak') || label.includes('alpine')) {
    return { xMin: 0.14, xMax: 0.86, yMin: 0.13, yMax: 0.29 };
  }
  if (label.includes('rafter') || label.includes('river') || label.includes('gorge') || label.includes('canyon') || label.includes('flood')) {
    return { xMin: 0.68, xMax: 0.87, yMin: 0.32, yMax: 0.70 };
  }
  if (label.includes('bus') || label.includes('slide') || label.includes('camp') || label.includes('highway') || label.includes('road')) {
    return { xMin: 0.14, xMax: 0.36, yMin: 0.55, yMax: 0.72 };
  }
  return { xMin: 0.14, xMax: 0.68, yMin: 0.31, yMax: 0.59 };
}

/**
 * Generates normalized map coordinates within [0.13..0.87] that stay clear of
 * both the Town HQ marker and all existing active dispatch pins — even with 6 simultaneous calls.
 */
export function assignReportMapPos(incidentType, existingReports = []) {
  const bounds = getRegionBoundsForIncident(incidentType);
  const existing = (Array.isArray(existingReports) ? existingReports : [])
    .map((r) => r?.mapPos)
    .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));

  const minDistToExisting = (cand) => {
    if (existing.length === 0) return 1.0;
    return Math.min(...existing.map((p) => Math.hypot(cand.x - p.x, cand.y - p.y)));
  };

  const isFarEnough = (cand, minPinDist, minHqDist) => {
    const dxHq = cand.x - WORLD_MAP_HQ_ANCHOR.x;
    const dyHq = cand.y - WORLD_MAP_HQ_ANCHOR.y;
    if (Math.hypot(dxHq, dyHq) < minHqDist) return false;
    return minDistToExisting(cand) >= minPinDist;
  };

  const sampleIn = (b) => ({
    x: Number((b.xMin + Math.random() * (b.xMax - b.xMin)).toFixed(3)),
    y: Number((b.yMin + Math.random() * (b.yMax - b.yMin)).toFixed(3))
  });

  // Pass 1: Strict spacing inside the incident's matching geographic zone
  for (let i = 0; i < 45; i++) {
    const pt = sampleIn(bounds);
    if (isFarEnough(pt, 0.22, 0.21)) return pt;
  }
  // Pass 2: Slightly relaxed spacing inside the matching zone (supports 5-6 pins cleanly)
  for (let i = 0; i < 35; i++) {
    const pt = sampleIn(bounds);
    if (isFarEnough(pt, 0.18, 0.19)) return pt;
  }
  // Pass 3: Spread cleanly across full safe backcountry bounds
  const safeAll = { xMin: 0.14, xMax: 0.86, yMin: 0.14, yMax: 0.71 };
  for (let i = 0; i < 50; i++) {
    const pt = sampleIn(safeAll);
    if (isFarEnough(pt, 0.19, 0.20)) return pt;
  }

  // Pass 4: Deterministic max-min-distance fallback over curated 6+ anchor slots so pins NEVER overlap
  const fallbackAnchors = [
    { x: 0.20, y: 0.18 }, { x: 0.52, y: 0.16 }, { x: 0.82, y: 0.20 },
    { x: 0.22, y: 0.42 }, { x: 0.52, y: 0.40 }, { x: 0.80, y: 0.45 },
    { x: 0.22, y: 0.65 }, { x: 0.48, y: 0.58 }, { x: 0.78, y: 0.66 }
  ];
  let bestAnchor = fallbackAnchors[0];
  let bestScore = -1;
  fallbackAnchors.forEach((a) => {
    const hqDist = Math.hypot(a.x - WORLD_MAP_HQ_ANCHOR.x, a.y - WORLD_MAP_HQ_ANCHOR.y);
    if (hqDist < 0.18) return;
    const score = minDistToExisting(a);
    if (score > bestScore) {
      bestScore = score;
      bestAnchor = a;
    }
  });
  return {
    x: Number(Math.max(0.13, Math.min(0.87, bestAnchor.x + (Math.random() - 0.5) * 0.04)).toFixed(3)),
    y: Number(Math.max(0.13, Math.min(0.72, bestAnchor.y + (Math.random() - 0.5) * 0.04)).toFixed(3))
  };
}

/**
 * Auto-populates missing mapPos or weather preview fields on existing dispatch reports
 * so pre-Phase 4 saves or legacy report arrays render cleanly without a save wipe.
 */
export function ensureDispatchMapPositions() {
  if (!Array.isArray(state.dispatchReports)) return;
  const placed = [];
  state.dispatchReports.forEach((rep) => {
    if (!rep) return;
    if (
      !rep.mapPos ||
      !Number.isFinite(rep.mapPos.x) ||
      !Number.isFinite(rep.mapPos.y)
    ) {
      rep.mapPos = assignReportMapPos(rep.type, placed);
    }
    if (!rep.currentWeather || !rep.currentWeather.id) {
      rep.currentWeather = pick(WEATHER_TYPES);
    }
    if (!rep.forecastWeather || !rep.forecastWeather.id) {
      const others = WEATHER_TYPES.filter((w) => w.id !== rep.currentWeather.id);
      rep.forecastWeather = pick(others.length ? others : WEATHER_TYPES);
    }
    rep.isNight = Boolean(rep.isNight);
    placed.push(rep);
  });
}

/**
 * Generates an incident report with 30-min intervals, HQ->Trailhead transit, Intel,
 * map coordinates matched to regional terrain, weather forecast preview,
 * HQ Level 2+ Night Operations (higher rewards & steeper penalties),
 * and Regional Multi-Casualty scaling unlocked by Influence.
 */
export function generateIncidentReport(templateOverride = null, existingReports = null, options = {}) {
  const isTutorialMode = Boolean(templateOverride?.isTutorial || (!templateOverride && isFirstMissionTutorialActive()));
  const hqLevel = getStationLevel();
  const hqTier = HQ_TIERS.find((t) => t.level === hqLevel) || HQ_TIERS[0];
  let tpl = templateOverride;

  if (!tpl) {
    if (isTutorialMode) {
      tpl = pick(TUTORIAL_EVENT_TEMPLATES);
    } else {
      const currentInf = state.commanderState?.influence || 0;
      const regionalAllowed = hqLevel >= (CONFIG.REGIONAL_UNLOCK_HQ_LEVEL ?? 3);
      const eligibleTemplates = EVENT_TEMPLATES.filter(
        (t) => !t.isRegional || (regionalAllowed && currentInf >= (t.minInfluence || 0))
      );

      const clampedHq = Math.max(0, Math.min(4, Math.floor(hqLevel)));
      const weights = HQ_DIFFICULTY_WEIGHTS[clampedHq] || HQ_DIFFICULTY_WEIGHTS[0];
      let targetUrgency = options.forceUrgency || null;
      if (!targetUrgency) {
        const roll = Math.random();
        targetUrgency = roll < weights.easy
          ? 'low'
          : roll < (weights.easy + weights.medium)
            ? 'medium'
            : 'high';
      }

      const bandPool = eligibleTemplates.filter((t) => t.urgency === targetUrgency);
      const fallbackPool = bandPool.length > 0
        ? bandPool
        : (eligibleTemplates.length > 0 ? eligibleTemplates : TUTORIAL_EVENT_TEMPLATES);
      tpl = pick(fallbackPool);
    }
  }

  // Night Operations unlock at HQ Level 2+ (never during starter tutorial calls; keep >= 1 daytime call)
  const peerReports = Array.isArray(existingReports) ? existingReports : state.dispatchReports;
  const maxBoardCount = getMaxDispatchMissions();
  const existingNightCount = peerReports.filter((r) => r && r.isNight).length;
  const existingDayCount = peerReports.filter((r) => r && !r.isNight).length;
  const mustStayDay = Boolean(options.forceDay) || (
    existingDayCount === 0 && existingNightCount >= Math.max(1, maxBoardCount - 1)
  );
  const nightEligible = Boolean(options.forceNight) || (
    !mustStayDay && !isTutorialMode && !tpl.isTutorial && hqLevel >= (CONFIG.NIGHT_UNLOCK_HQ_LEVEL ?? 2)
  );
  const isNight = nightEligible && (Boolean(options.forceNight) || Math.random() < (CONFIG.NIGHT_MISSION_CHANCE ?? 0.38));

  const baseSuccessPay = Math.round(randInt(tpl.successPay[0], tpl.successPay[1]) / 10) * 10;
  const baseFailPay = Math.round(randInt(tpl.failPay[0], tpl.failPay[1]) / 10) * 10;
  const successPay = isNight
    ? Math.round((baseSuccessPay * 1.40) / 10) * 10
    : baseSuccessPay;
  const failPay = isNight
    ? Math.round((baseFailPay * 0.50) / 10) * 10
    : baseFailPay;
  const influenceReward = isNight ? (tpl.influence + 1) : tpl.influence;

  const hqToTrailheadMinutes = tpl.isTutorial
    ? randInt(2, 3) * 15
    : tpl.urgency === 'high'
      ? randInt(2, 6) * 15
      : randInt(3, 10) * 15;

  const baseIntel = Array.isArray(tpl.intelRange)
    ? randInt(tpl.intelRange[0], tpl.intelRange[1])
    : randInt(0, 2);
  const hqIntelBonus = typeof state.commanderState?.station?.intelBonus === 'number'
    ? state.commanderState.station.intelBonus
    : (hqTier.intelBonus || 0);
  const intel = Math.min(10, baseIntel + hqIntelBonus);

  const patients = [];
  const numPatients = tpl.isRegional && Array.isArray(tpl.patientCount)
    ? randInt(tpl.patientCount[0], tpl.patientCount[1])
    : 1;

  if (numPatients === 1) {
    const halfHours = randInt(tpl.minHours * 2, tpl.maxHours * 2);
    const mins = halfHours * 30;
    patients.push({
      id: 'pat-1',
      name: generatePersonName(),
      severity: tpl.severity,
      maxMinutes: mins,
      minutesRemaining: mins,
      status: 'missing',
      tileId: null
    });
  } else {
    const usedNames = new Set();
    for (let i = 0; i < numPatients; i++) {
      let pName = generatePersonName();
      let tries = 0;
      while (usedNames.has(pName) && tries < 8) {
        pName = generatePersonName();
        tries++;
      }
      usedNames.add(pName);

      const profile = pick(REGIONAL_INJURY_PROFILES);
      const baseHalfHours = randInt(tpl.minHours * 2, tpl.maxHours * 2);
      const scaledHalfHours = Math.max(8, Math.round(baseHalfHours * profile.timerScale));
      const mins = scaledHalfHours * 30;
      patients.push({
        id: `pat-${i + 1}`,
        name: pName,
        severity: profile.severity,
        maxMinutes: mins,
        minutesRemaining: mins,
        status: 'missing',
        tileId: null
      });
    }
    // Sort patients from most urgent to least urgent
    patients.sort((a, b) => a.maxMinutes - b.maxMinutes);
  }

  const shortestMinutes = Math.min(...patients.map((p) => p.maxMinutes));
  const longestMinutes = Math.max(...patients.map((p) => p.maxMinutes));
  const nonStormPool = WEATHER_TYPES.filter((w) => !isSevereWeather(w));
  const forcedWx = options.forceWeatherId
    ? WEATHER_TYPES.find((w) => w.id === options.forceWeatherId)
    : null;
  const currentWeather = forcedWx || (
    (isTutorialMode || tpl.isTutorial || options.excludeStorm)
      ? pick(nonStormPool.length ? nonStormPool : WEATHER_TYPES)
      : pick(WEATHER_TYPES)
  );
  const forecastPool = WEATHER_TYPES.filter((w) => w.id !== currentWeather.id);
  const forecastWeather = pick(forecastPool.length ? forecastPool : WEATHER_TYPES);
  const mapPos = assignReportMapPos(tpl.type, existingReports || state.dispatchReports);

  return {
    id: 'rep-' + Math.random().toString(36).slice(2, 9),
    type: tpl.type,
    isRegional: Boolean(tpl.isRegional),
    isTutorial: Boolean(tpl.isTutorial),
    isNight,
    location: pick(LOCATION_NAMES),
    victimName: numPatients > 1 ? `${numPatients} Casualties` : patients[0].name,
    severity: numPatients > 1 ? tpl.severity : patients[0].severity,
    patients,
    urgency: tpl.urgency,
    intel,
    maxHours: shortestMinutes / 60,
    maxMinutes: shortestMinutes,
    longestMinutes,
    hqToTrailheadHours: hqToTrailheadMinutes / 60,
    hqToTrailheadMinutes,
    gridSize: tpl.gridSize,
    diffRange: tpl.diffRange,
    riskRange: tpl.riskRange,
    successPay,
    failPay,
    influenceReward,
    mapPos,
    initialWeather: currentWeather.id,
    currentWeather,
    forecastWeather
  };
}

/**
 * Safeguard: whenever >1 call is on the Dispatch board and every call rolled Heavy Storm,
 * downgrade at least one call to a non-storm weather so the player always has an alternative.
 */
function ensureNonStormAlternative(reports) {
  if (!Array.isArray(reports) || reports.length <= 1) return;
  const allStorm = reports.every((r) => r && isSevereWeather(r.initialWeather || r.currentWeather));
  if (!allStorm) return;
  const safePool = WEATHER_TYPES.filter((w) => w.id === 'clear' || w.id === 'rain');
  const fallbackPool = safePool.length > 0 ? safePool : WEATHER_TYPES.filter((w) => !isSevereWeather(w));
  if (fallbackPool.length === 0) return;

  const target = reports[Math.floor(Math.random() * reports.length)];
  const nextWx = pick(fallbackPool);
  target.currentWeather = nextWx;
  target.initialWeather = nextWx.id;
  if (!target.forecastWeather || target.forecastWeather.id === nextWx.id) {
    const fcPool = WEATHER_TYPES.filter((w) => w.id !== nextWx.id);
    target.forecastWeather = pick(fcPool.length ? fcPool : WEATHER_TYPES);
  }
}

export function populateDispatchBoard() {
  state.dispatchReports = [];
  state.selectedReportId = null;
  state.pendingStormReportId = null;
  const targetCount = getMaxDispatchMissions();
  if (isFirstMissionTutorialActive()) {
    // Populate initial starter calls cleanly from TUTORIAL_EVENT_TEMPLATES
    for (let i = 0; i < targetCount; i++) {
      const tpl = TUTORIAL_EVENT_TEMPLATES[i % TUTORIAL_EVENT_TEMPLATES.length];
      state.dispatchReports.push(generateIncidentReport(tpl, state.dispatchReports));
    }
    ensureNonStormAlternative(state.dispatchReports);
    return;
  }
  for (let i = 0; i < targetCount; i++) {
    state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports));
  }

  // Safeguard for HQ Level 1+: never leave a freshly generated board with 100% Easy calls
  const hqLevel = getStationLevel();
  if (hqLevel >= 1 && state.dispatchReports.length > 0 && state.dispatchReports.every((r) => r && r.urgency === 'low')) {
    const clampedHq = Math.max(0, Math.min(4, Math.floor(hqLevel)));
    const w = HQ_DIFFICULTY_WEIGHTS[clampedHq] || HQ_DIFFICULTY_WEIGHTS[1];
    const nonEasyTotal = (w.medium || 0) + (w.hard || 0);
    if (nonEasyTotal > 0) {
      const pickUrgency = Math.random() < ((w.medium || 0) / nonEasyTotal) ? 'medium' : 'high';
      const replaceIdx = Math.floor(Math.random() * state.dispatchReports.length);
      const peers = state.dispatchReports.filter((_, idx) => idx !== replaceIdx);
      state.dispatchReports[replaceIdx] = generateIncidentReport(null, peers, { forceUrgency: pickUrgency });
    }
  }
  ensureNonStormAlternative(state.dispatchReports);
}

/**
 * Tops up dispatchReports to the current HQ tier's maxMissions (3 -> 4 -> 5 -> 6)
 * without erasing existing unplayed calls (used on HQ upgrades and save loads).
 */
export function topUpDispatchBoard() {
  if (!state.commanderState) return 0;
  if (!Array.isArray(state.dispatchReports)) state.dispatchReports = [];
  const targetCount = getMaxDispatchMissions();
  let added = 0;
  while (state.dispatchReports.length < targetCount) {
    if (isFirstMissionTutorialActive()) {
      const tpl = TUTORIAL_EVENT_TEMPLATES[state.dispatchReports.length % TUTORIAL_EVENT_TEMPLATES.length];
      state.dispatchReports.push(generateIncidentReport(tpl, state.dispatchReports));
    } else {
      state.dispatchReports.push(generateIncidentReport(null, state.dispatchReports));
    }
    added++;
  }
  ensureNonStormAlternative(state.dispatchReports);
  return added;
}

/* =======================================================
   5. SAVE / LOAD SYSTEM (localStorage)
   ======================================================= */
export function saveGame(showFeedback = false) {
  if (!state.commanderState) return;
  syncPeakInfluence(state.commanderState);
  try {
    localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(state.commanderState));
    if (showFeedback && typeof toastNotifier === 'function') toastNotifier('Progress saved to device.');
  } catch (err) {
    console.error('Save failed:', err);
    if (showFeedback && typeof toastNotifier === 'function') toastNotifier('Could not save (storage unavailable).');
  }
}

export function clearSavedGame() {
  try {
    localStorage.removeItem(CONFIG.STORAGE_KEY);
  } catch (err) {
    console.error('Clear save failed:', err);
  }
}

export function loadSavedGame() {
  try {
    const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);

    // Clean save versioning: reject and purge outdated or malformed saves
    if (
      !parsed ||
      parsed.saveVersion !== CONFIG.SAVE_VERSION ||
      !parsed.commanderName ||
      !parsed.townName ||
      !parsed.station ||
      typeof parsed.station !== 'object' ||
      !Array.isArray(parsed.roster) ||
      parsed.roster.length === 0
    ) {
      clearSavedGame();
      return null;
    }

    // Allow negative money (debt) without clamping to $0
    parsed.difficulty = parsed.difficulty === 'hard' ? 'hard' : 'easy';
    parsed.money = Number.isFinite(Number(parsed.money)) ? Math.round(Number(parsed.money)) : 0;
    parsed.influence = Number.isFinite(Number(parsed.influence)) ? Math.max(0, Math.round(Number(parsed.influence))) : 0;
    parsed.agencyStanding = Number.isFinite(Number(parsed.agencyStanding))
      ? Math.max(CONFIG.AGENCY_STANDING_MIN ?? 0, Math.min(CONFIG.AGENCY_STANDING_MAX ?? 15, Math.round(Number(parsed.agencyStanding))))
      : (CONFIG.AGENCY_STANDING_START ?? 3);
    parsed.victoryAchieved = Boolean(parsed.victoryAchieved);
    parsed.consecutiveFailures = Number.isFinite(Number(parsed.consecutiveFailures))
      ? Math.max(0, Math.min(CONFIG.MAX_CONSECUTIVE_FAILURES, Math.floor(Number(parsed.consecutiveFailures))))
      : 0;
    parsed.firstFailureGraceUsed = parsed.difficulty === 'hard' ? true : Boolean(parsed.firstFailureGraceUsed);
    parsed.missionsCompleted = Number.isFinite(Number(parsed.missionsCompleted))
      ? Math.max(0, Math.floor(Number(parsed.missionsCompleted)))
      : 0;
    parsed.missionsFailed = Number.isFinite(Number(parsed.missionsFailed))
      ? Math.max(0, Math.floor(Number(parsed.missionsFailed)))
      : 0;
    parsed.patientsRescued = Number.isFinite(Number(parsed.patientsRescued))
      ? Math.max(0, Math.floor(Number(parsed.patientsRescued)))
      : 0;
    parsed.firstMissionDone = Boolean(parsed.firstMissionDone);
    parsed.dispatchRefreshedThisCycle = Boolean(parsed.dispatchRefreshedThisCycle);
    parsed.standingOrders = parsed.standingOrders === 'autosearch' ? 'autosearch' : 'checkin';
    const rawSettings = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {};
    parsed.settings = {
      ...createDefaultSettings(),
      ...rawSettings,
      missionPace: rawSettings.missionPace === 2 ? 2 : 1,
      weatherAlerts: rawSettings.weatherAlerts === false ? false : true,
      defaultOperationMode: rawSettings.defaultOperationMode === 'auto_search' ? 'auto_search' : 'check_in',
      matureContent: rawSettings.matureContent === true
    };
    if (!parsed.tutorial || typeof parsed.tutorial !== 'object') {
      // Backfill existing saves silently so returning players are not spammed with first-time tips
      parsed.tutorial = { enabled: false, welcomeShown: true, seen: {} };
    } else {
      parsed.tutorial = {
        enabled: Boolean(parsed.tutorial.enabled),
        welcomeShown: Boolean(parsed.tutorial.welcomeShown),
        seen: (parsed.tutorial.seen && typeof parsed.tutorial.seen === 'object') ? { ...parsed.tutorial.seen } : {}
      };
    }
    parsed.rank = getCommanderRank(getStationLevel(parsed)).title;

    // Ensure clean stamina baseline and no temporary mission-only overrides leak across loads
    parsed.roster.forEach((v) => {
      if (v && typeof v === 'object') {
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
        if (v.gender !== 'male' && v.gender !== 'female') {
          v.gender = inferGenderFromName(v.name);
        }
        delete v.tempPenalties;
      }
    });

    if (!parsed.equipment || typeof parsed.equipment !== 'object') {
      parsed.equipment = {
        atvs: [],
        drones: [],
        trucks: [],
        gear: [],
        gearLevels: { vhf_radios: 0, trauma_med_kits: 0, headlamps: 0, climbing_rig: 0 }
      };
    }
    if (!parsed.equipment.gearLevels || typeof parsed.equipment.gearLevels !== 'object') {
      parsed.equipment.gearLevels = {};
    }
    const syncedGearIds = [];
    EQUIPMENT_CATALOG.filter((e) => e.category === 'gear').forEach((item) => {
      const lvl = getFieldGearLevel(parsed, item.id);
      parsed.equipment.gearLevels[item.id] = lvl;
      if (lvl >= 1) syncedGearIds.push(item.id);
    });
    parsed.equipment.gear = syncedGearIds;
    if (!parsed.supplies || typeof parsed.supplies !== 'object') {
      parsed.supplies = { food: 0, water: 0, medical: 0 };
    }
    if (!parsed.agencies || typeof parsed.agencies !== 'object') {
      parsed.agencies = {};
    }
    // Preserve highest historical Influence from legacy agency records as well as current/saved peakInfluence
    let historicalPeak = Math.max(
      Number.isFinite(Number(parsed.peakInfluence)) ? Math.max(0, Math.round(Number(parsed.peakInfluence))) : 0,
      parsed.influence
    );
    Object.values(parsed.agencies).forEach((entry) => {
      if (entry && typeof entry === 'object' && Number.isFinite(Number(entry.influence))) {
        historicalPeak = Math.max(historicalPeak, Math.round(Number(entry.influence)));
      }
    });
    parsed.peakInfluence = historicalPeak;
    if (parsed.agencies.nationalGuard && !parsed.agencies.guard) {
      parsed.agencies.guard = parsed.agencies.nationalGuard;
    }
    delete parsed.agencies.nationalGuard;
    COUNTY_AGENCIES.forEach((def) => {
      const existing = parsed.agencies[def.id];
      const tier1Min = def.tiers?.[0]?.unlockInfluence ?? 0;
      if (!existing || typeof existing !== 'object') {
        parsed.agencies[def.id] = {
          influence: parsed.peakInfluence,
          priority: parsed.peakInfluence >= tier1Min
        };
      } else {
        existing.influence = Math.max(parsed.peakInfluence, Number(existing.influence) || 0);
        existing.priority = Boolean(existing.priority) || parsed.peakInfluence >= tier1Min;
      }
    });

    return parsed;
  } catch (err) {
    console.error('Load failed:', err);
    clearSavedGame();
    return null;
  }
}

/**
 * Returns the active commander's Field Gear upgrade level (0..4) for a given gear ID.
 */
export function getGearLevel(gearId) {
  return getFieldGearLevel(state.commanderState, gearId);
}

/**
 * Checks whether the player owns a given equipment (level >= 1 for Field Gear) or vehicle ID.
 */
export function hasEquipment(itemId) {
  if (!state.commanderState || !state.commanderState.equipment) return false;
  const normId = normalizeFieldGearId(itemId);
  const catalogItem = EQUIPMENT_CATALOG.find((e) => e.id === normId);
  if (catalogItem && catalogItem.category === 'gear') {
    return getGearLevel(normId) >= 1;
  }
  const eq = state.commanderState.equipment;
  return ['gear', 'atvs', 'drones', 'trucks'].some(
    (k) => Array.isArray(eq[k]) && eq[k].includes(normId)
  );
}

/**
 * Counts how many HQ Vehicle Bays are currently occupied by owned vehicles.
 */
export function getUsedVehicleBays() {
  if (!state.commanderState || !state.commanderState.equipment) return 0;
  const eq = state.commanderState.equipment;
  return (
    (Array.isArray(eq.atvs) ? eq.atvs.length : 0) +
    (Array.isArray(eq.drones) ? eq.drones.length : 0) +
    (Array.isArray(eq.trucks) ? eq.trucks.length : 0)
  );
}

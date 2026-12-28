import {
  CONFIG,
  COMMANDER_RANKS,
  HQ_TIERS,
  SPECIALIST_TEMPLATES,
  COUNTY_AGENCIES,
  LOCATION_NAMES,
  VOLUNTEER_BACKGROUNDS,
  TUTORIAL_EVENT_TEMPLATES,
  EVENT_TEMPLATES,
  REGIONAL_INJURY_PROFILES,
  getCommanderRank,
  getStaminaTier,
  randInt,
  pick,
  generatePersonName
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
  executionTimer: null,
  hireableCandidates: [],
  volunteerCandidates: [],
  rosterTab: 'volunteers',
  pendingDismissId: null,
  radioAlertQueue: [],
  activeRadioAlert: null,
  pendingMissionEnd: null,
  lastDebrief: null,
  holdRequestedInBatch: false
};

let toastNotifier = null;

/**
 * Registers a toast callback from main.js so state.js stays decoupled from ui.js.
 */
export function setToastNotifier(fn) {
  toastNotifier = fn;
}

/**
 * Creates a fresh Commander State with all roadmap placeholders.
 */
export function createNewCommanderState(commanderName, townName) {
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
    rank: COMMANDER_RANKS[0].title,
    money: 0,
    influence: 2,
    consecutiveFailures: 0,
    missionsCompleted: 0,
    missionsFailed: 0,
    patientsRescued: 0,
    firstMissionDone: false,
    dispatchRefreshedThisCycle: false,
    standingOrders: 'checkin',
    station: {
      name: 'Small Operations Shack',
      level: 1,
      maxVolunteers: 2,
      vehicleBays: 0,
      intelBonus: 0,
      upgrades: []
    },
    roster: [vol1, vol2],
    // Dormant Roadmap Structures
    employees: [],
    equipment: {
      atvs: [],
      drones: [],
      trucks: [],
      gear: []
    },
    supplies: {
      food: 0,
      water: 0,
      medical: 0
    },
    agencies: {
      police: { influence: 2, priority: false },
      fire: { influence: 2, priority: false },
      ems: { influence: 2, priority: false },
      nationalGuard: { influence: 2, priority: false }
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
  return {
    id,
    name: generatePersonName(),
    type: 'volunteer',
    status: 'ready', // 'ready' | 'assigned' | 'resting' | 'injured'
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

  return {
    id: 'cand-' + Math.random().toString(36).slice(2, 9),
    name: generatePersonName(),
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

  return {
    id: 'vcand-' + Math.random().toString(36).slice(2, 9),
    name: generatePersonName(),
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
 * Returns true when the player is still on their first-mission tutorial dispatch cycle.
 */
export function isFirstMissionTutorialActive() {
  const cmd = state.commanderState;
  if (!cmd) return false;
  return !cmd.firstMissionDone && (cmd.missionsCompleted || 0) === 0 && (cmd.missionsFailed || 0) === 0;
}

/**
 * Generates a single randomized SAR Dispatch Report with 30-minute interval
 * time limits, HQ-to-Trailhead transit time, starting Intel (0-2 + HQ bonus, or 4-6 on tutorial),
 * and Regional Multi-Casualty scaling unlocked by Influence.
 */
export function generateIncidentReport(templateOverride = null) {
  const isTutorialMode = Boolean(templateOverride?.isTutorial || (!templateOverride && isFirstMissionTutorialActive()));
  let tpl = templateOverride;

  if (!tpl) {
    if (isTutorialMode) {
      tpl = pick(TUTORIAL_EVENT_TEMPLATES);
    } else {
      const currentInf = state.commanderState?.influence || 0;
      const standardPool = EVENT_TEMPLATES.filter((t) => !t.isRegional);
      const regionalPool = EVENT_TEMPLATES.filter((t) => t.isRegional && currentInf >= (t.minInfluence || 0));

      tpl = (regionalPool.length > 0 && Math.random() < 0.45)
        ? pick(regionalPool)
        : pick(standardPool);
    }
  }

  const successPay = Math.round(randInt(tpl.successPay[0], tpl.successPay[1]) / 10) * 10;
  const failPay = Math.round(randInt(tpl.failPay[0], tpl.failPay[1]) / 10) * 10;
  const hqToTrailheadMinutes = tpl.isTutorial
    ? randInt(2, 3) * 15
    : tpl.urgency === 'high'
      ? randInt(2, 6) * 15
      : randInt(3, 10) * 15;

  const baseIntel = Array.isArray(tpl.intelRange)
    ? randInt(tpl.intelRange[0], tpl.intelRange[1])
    : randInt(0, 2);
  const hqLevel = state.commanderState?.station?.level || 1;
  const hqTier = HQ_TIERS.find((t) => t.level === hqLevel) || HQ_TIERS[0];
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

  return {
    id: 'rep-' + Math.random().toString(36).slice(2, 9),
    type: tpl.type,
    isRegional: Boolean(tpl.isRegional),
    isTutorial: Boolean(tpl.isTutorial),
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
    influenceReward: tpl.influence
  };
}

export function populateDispatchBoard() {
  state.dispatchReports = [];
  if (isFirstMissionTutorialActive()) {
    // Populate all 3 initial starter calls cleanly from TUTORIAL_EVENT_TEMPLATES
    for (let i = 0; i < CONFIG.DISPATCH_COUNT; i++) {
      const tpl = TUTORIAL_EVENT_TEMPLATES[i % TUTORIAL_EVENT_TEMPLATES.length];
      state.dispatchReports.push(generateIncidentReport(tpl));
    }
    return;
  }
  for (let i = 0; i < CONFIG.DISPATCH_COUNT; i++) {
    state.dispatchReports.push(generateIncidentReport());
  }
}

/* =======================================================
   5. SAVE / LOAD SYSTEM (localStorage)
   ======================================================= */
export function saveGame(showFeedback = false) {
  if (!state.commanderState) return;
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
    parsed.money = Number.isFinite(Number(parsed.money)) ? Math.round(Number(parsed.money)) : 0;
    parsed.influence = Number.isFinite(Number(parsed.influence)) ? Math.max(0, Math.round(Number(parsed.influence))) : 0;
    parsed.consecutiveFailures = Number.isFinite(Number(parsed.consecutiveFailures))
      ? Math.max(0, Math.min(CONFIG.MAX_CONSECUTIVE_FAILURES, Math.floor(Number(parsed.consecutiveFailures))))
      : 0;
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
    parsed.rank = getCommanderRank(parsed.influence).title;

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
        delete v.tempPenalties;
      }
    });

    if (!parsed.equipment || typeof parsed.equipment !== 'object') {
      parsed.equipment = { atvs: [], drones: [], trucks: [], gear: [] };
    }
    if (!parsed.supplies || typeof parsed.supplies !== 'object') {
      parsed.supplies = { food: 0, water: 0, medical: 0 };
    }
    if (!parsed.agencies || typeof parsed.agencies !== 'object') {
      parsed.agencies = {};
    }
    COUNTY_AGENCIES.forEach((def) => {
      const existing = parsed.agencies[def.key];
      if (!existing || typeof existing !== 'object') {
        parsed.agencies[def.key] = {
          influence: parsed.influence,
          priority: parsed.influence >= def.threshold
        };
      } else {
        const effInf = Math.max(parsed.influence, Number(existing.influence) || 0);
        existing.influence = effInf;
        existing.priority = Boolean(existing.priority) || effInf >= def.threshold;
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
 * Checks whether the player owns a given equipment or vehicle ID.
 */
export function hasEquipment(itemId) {
  if (!state.commanderState || !state.commanderState.equipment) return false;
  const eq = state.commanderState.equipment;
  return ['gear', 'atvs', 'drones', 'trucks'].some(
    (k) => Array.isArray(eq[k]) && eq[k].includes(itemId)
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

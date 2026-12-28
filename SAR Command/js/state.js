import {
  CONFIG,
  COMMANDER_RANKS,
  HQ_TIERS,
  EQUIPMENT_CATALOG,
  SPECIALIST_TEMPLATES,
  COUNTY_AGENCIES,
  LOCATION_NAMES,
  EVENT_TEMPLATES,
  REGIONAL_INJURY_PROFILES,
  getCommanderRank,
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
  pendingDismissId: null,
  radioAlertQueue: [],
  activeRadioAlert: null,
  pendingMissionEnd: null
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
    influence: 0,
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
      police: { influence: 0, priority: false },
      fire: { influence: 0, priority: false },
      ems: { influence: 0, priority: false },
      nationalGuard: { influence: 0, priority: false }
    }
  };
}

/**
 * Generates an individual volunteer object with modest randomized baseline stats (1-3).
 */
export function createVolunteer(id) {
  return {
    id,
    name: generatePersonName(),
    type: 'volunteer',
    status: 'ready', // 'ready' | 'assigned' | 'injured'
    assignedTileId: null,
    location: 'HQ',
    transitRemaining: 0,
    transitTotal: 0,
    hqLegHours: 0,
    routeWaypoints: [],
    stats: {
      travelSpeed: randInt(1, 3),
      searchSpeed: randInt(1, 3),
      capability: randInt(1, 3)
    }
  };
}

/**
 * Builds a single hireable SAR specialist candidate from a template.
 */
export function createSpecialistCandidate(tpl) {
  const travelSpeed = randInt(tpl.statsRange.travelSpeed[0], tpl.statsRange.travelSpeed[1]);
  const searchSpeed = randInt(tpl.statsRange.searchSpeed[0], tpl.statsRange.searchSpeed[1]);
  const capability = randInt(tpl.statsRange.capability[0], tpl.statsRange.capability[1]);
  const statBonus = (travelSpeed + searchSpeed + capability - 10) * 45;
  const cost = Math.round((tpl.baseCost + Math.max(0, statBonus)) / 10) * 10;

  return {
    id: 'cand-' + Math.random().toString(36).slice(2, 9),
    name: generatePersonName(),
    role: tpl.role,
    specialty: tpl.specialty,
    cost,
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
 * Generates a single randomized SAR Dispatch Report with 30-minute interval
 * time limits, HQ-to-Trailhead transit time, starting Intel (0-2 + HQ bonus),
 * and Regional Multi-Casualty scaling unlocked by Influence.
 */
export function generateIncidentReport() {
  const currentInf = state.commanderState?.influence || 0;
  const standardPool = EVENT_TEMPLATES.filter((t) => !t.isRegional);
  const regionalPool = EVENT_TEMPLATES.filter((t) => t.isRegional && currentInf >= (t.minInfluence || 0));

  const tpl = (regionalPool.length > 0 && Math.random() < 0.45)
    ? pick(regionalPool)
    : pick(standardPool);

  const successPay = Math.round(randInt(tpl.successPay[0], tpl.successPay[1]) / 10) * 10;
  const failPay = Math.round(randInt(tpl.failPay[0], tpl.failPay[1]) / 10) * 10;
  const hqToTrailheadMinutes = tpl.urgency === 'high'
    ? randInt(2, 6) * 15
    : randInt(3, 10) * 15;

  const baseIntel = randInt(0, 2);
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

export function loadSavedGame() {
  try {
    const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.commanderName || !parsed.townName) return null;

    parsed.saveVersion = CONFIG.SAVE_VERSION;
    parsed.money = Number.isFinite(Number(parsed.money)) ? Math.max(0, Math.round(Number(parsed.money))) : 0;
    parsed.influence = Number.isFinite(Number(parsed.influence)) ? Math.max(0, Math.round(Number(parsed.influence))) : 0;
    parsed.rank = getCommanderRank(parsed.influence).title;

    // Migrate station data so level, vehicleBays, maxVolunteers, intelBonus, and name persist cleanly
    if (!parsed.station || typeof parsed.station !== 'object') {
      parsed.station = {
        name: HQ_TIERS[0].name,
        level: 1,
        maxVolunteers: HQ_TIERS[0].maxVolunteers,
        vehicleBays: HQ_TIERS[0].vehicleBays,
        intelBonus: HQ_TIERS[0].intelBonus,
        upgrades: []
      };
    } else {
      const lvl = Math.max(1, Math.min(HQ_TIERS.length, Number(parsed.station.level) || 1));
      const tier = HQ_TIERS.find((t) => t.level === lvl) || HQ_TIERS[0];
      parsed.station.level = tier.level;
      if (!parsed.station.name) parsed.station.name = tier.name;
      if (typeof parsed.station.maxVolunteers !== 'number' || parsed.station.maxVolunteers < tier.maxVolunteers) {
        parsed.station.maxVolunteers = tier.maxVolunteers;
      }
      if (typeof parsed.station.vehicleBays !== 'number' || parsed.station.vehicleBays < tier.vehicleBays) {
        parsed.station.vehicleBays = tier.vehicleBays;
      }
      parsed.station.intelBonus = tier.intelBonus;
      if (!Array.isArray(parsed.station.upgrades)) {
        parsed.station.upgrades = [];
      }
    }

    // Migrate roster & any legacy employee records cleanly
    if (!Array.isArray(parsed.roster)) {
      parsed.roster = [createVolunteer('vol-1'), createVolunteer('vol-2')];
    }
    if (!Array.isArray(parsed.employees)) {
      parsed.employees = [];
    } else if (parsed.employees.length > 0) {
      const existingIds = new Set(parsed.roster.map((m) => m && m.id));
      parsed.employees.forEach((emp) => {
        if (!emp || typeof emp !== 'object') return;
        const empId = emp.id || ('emp-' + Math.random().toString(36).slice(2, 9));
        if (!existingIds.has(empId)) {
          parsed.roster.push({ ...emp, id: empId, type: 'employee' });
          existingIds.add(empId);
        }
      });
      parsed.employees = [];
    }

    parsed.roster = parsed.roster
      .filter((v) => v && typeof v === 'object')
      .map((v, idx) => {
        const isEmp = v.type === 'employee';
        const stats = v.stats && typeof v.stats === 'object' ? v.stats : {};
        const defaultStat = () => (isEmp ? 3 : randInt(1, 3));
        return {
          ...v,
          id: v.id || `${isEmp ? 'emp' : 'vol'}-${idx + 1}`,
          name: v.name || generatePersonName(),
          type: isEmp ? 'employee' : 'volunteer',
          role: isEmp ? (v.role || 'SAR Specialist') : v.role,
          specialty: isEmp ? (v.specialty || 'Field Operations') : v.specialty,
          status: v.status || 'ready',
          assignedTileId: v.assignedTileId ?? null,
          location: v.location || 'HQ',
          transitRemaining: typeof v.transitRemaining === 'number' ? v.transitRemaining : 0,
          transitTotal: typeof v.transitTotal === 'number' ? v.transitTotal : 0,
          hqLegHours: typeof v.hqLegHours === 'number' ? v.hqLegHours : 0,
          routeWaypoints: Array.isArray(v.routeWaypoints) ? v.routeWaypoints : [],
          stats: {
            travelSpeed: typeof stats.travelSpeed === 'number' ? stats.travelSpeed : defaultStat(),
            searchSpeed: typeof stats.searchSpeed === 'number' ? stats.searchSpeed : defaultStat(),
            capability: typeof stats.capability === 'number' ? stats.capability : defaultStat()
          }
        };
      });

    // Migrate equipment containers so purchased gear and vehicles persist cleanly
    const validIdsByKey = {
      atvs: new Set(EQUIPMENT_CATALOG.filter((e) => e.storageKey === 'atvs').map((e) => e.id)),
      drones: new Set(EQUIPMENT_CATALOG.filter((e) => e.storageKey === 'drones').map((e) => e.id)),
      trucks: new Set(EQUIPMENT_CATALOG.filter((e) => e.storageKey === 'trucks').map((e) => e.id)),
      gear: new Set(EQUIPMENT_CATALOG.filter((e) => e.storageKey === 'gear').map((e) => e.id))
    };
    if (!parsed.equipment || typeof parsed.equipment !== 'object') {
      parsed.equipment = { atvs: [], drones: [], trucks: [], gear: [] };
    } else {
      ['atvs', 'drones', 'trucks', 'gear'].forEach((k) => {
        const arr = Array.isArray(parsed.equipment[k]) ? parsed.equipment[k] : [];
        parsed.equipment[k] = Array.from(new Set(arr.filter((id) => validIdsByKey[k].has(id))));
      });
    }

    // Migrate supplies & agencies (sync agency priority unlocks with current Influence)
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

/* =======================================================
   1. CONFIGURATION & CONSTANTS
   ======================================================= */
export const DEV_MODE = false;
export const PLAYTEST_VERSION = 'v0.5.6';
export const MATURE_CONTENT_CHANCE = 0.17; // ~1 in 6 eligible events

// Phase 4.9.4: HQ Level 4 Back-to-Back Priority Callout Constants
export const BACK_TO_BACK_CALLOUT_CHANCE = 0.45;
export const BACK_TO_BACK_SUCCESS_PAY_MULT = 1.5;
export const BACK_TO_BACK_FAIL_PAY_MULT = 0.5;
export const BACK_TO_BACK_FINE_MULT = 1.5;
export const BACK_TO_BACK_REFUSAL_FINE_CHANCE = 0.40;
export const BACK_TO_BACK_REFUSAL_FINE = 350;

// Phase 4.9.8b: 2-Person Buddy Team Balance Constants
export const BUDDY_TEAM_CONFIG = {
  maxSize: 2,
  travelTimeMultiplier: 0.85,        // +15% faster travel (-15% step time)
  searchSpeedMultiplier: 1.30,       // +30% faster search speed
  soloRiskReductionMultiplier: 0.75, // 25% safer than solo baseline on low-risk / clear tiles
  riskCapsByRating: { 1: 0.05, 2: 0.10, 3: 0.14, 4: 0.18, 5: 0.20 }, // R1-R5 hourly risk ceilings
  staminaDrainMultiplier: 0.80       // -20% per-searcher stamina drain while paired
};

// Phase 4.9.8a: Severe Weather Agency Administrator Safety Check Policy (keyed by mission difficulty tier)
export const SEVERE_WEATHER_POLICY = {
  easy: {
    tier: 'easy',
    label: 'EASY',
    standDown: { strikes: 0, failPayMultiplier: 0.5, failInfMultiplier: 0.5, moneyFine: 0, infFine: 0, standingDelta: 0 },
    stayRewardBonus: 0.10
  },
  medium: {
    tier: 'medium',
    label: 'MEDIUM',
    standDown: { strikes: 0, failPayMultiplier: 0, failInfMultiplier: 0, moneyFine: 0, infFine: 0, standingDelta: 0 },
    stayRewardBonus: 0.15
  },
  hard: {
    tier: 'hard',
    label: 'HARD',
    standDown: { strikes: 0, failPayMultiplier: 0, failInfMultiplier: 0, moneyFine: 50, infFine: 1, standingDelta: -1 },
    stayRewardBonus: 0.20
  }
};

export function getMissionDifficultyTier(report) {
  const urg = String(report?.urgency || '').toLowerCase();
  if (urg === 'high') return 'hard';
  if (urg === 'medium') return 'medium';
  return 'easy';
}

export function isSevereWeather(weather) {
  if (!weather) return false;
  if (typeof weather === 'object') {
    if (typeof weather.isSevere === 'boolean') return weather.isSevere;
    return isSevereWeather(weather.id);
  }
  const key = String(weather).toLowerCase();
  const match = WEATHER_TYPES.find((w) => w.id === key || (key === 'heavy_storm' && w.id === 'storm'));
  return Boolean(match?.isSevere);
}

export const CONFIG = {
  MINUTES_PER_TICK: 1,
  TICK_INTERVAL_MS: 44,
  SAVE_VERSION: 8,
  STORAGE_KEY: 'sar_command_save_v1',
  DISPATCH_COUNT: 3,
  DISPATCH_REFRESH_COST: 50,
  ROSTER_REFRESH_COST: 100,
  MAX_CONSECUTIVE_FAILURES: 4,
  AGENCY_STANDING_START: 3,
  AGENCY_STANDING_MIN: 0,
  AGENCY_STANDING_MAX: 15,
  AGENCY_STANDING_STAT_BONUS_MIN: 8,
  AGENCY_STANDING_PAY_BONUS_MIN: 10,
  AGENCY_STANDING_VICTORY_MIN: 15,
  NIGHT_UNLOCK_HQ_LEVEL: 2,
  PAID_EMPLOYEES_UNLOCK_HQ_LEVEL: 2,
  REGIONAL_UNLOCK_HQ_LEVEL: 3,
  NIGHT_MISSION_CHANCE: 0.38,
  REST_QUICK_MINUTES: 20,
  REST_QUICK_GAIN: 1.0,
  REST_FULL_MINUTES: 90,
  TH_INTEL_DUTY_MINUTES: 30,
  TH_DUTY_MAX_ATTEMPTS: 2,
  STAMINA_LOW_THRESHOLD: 1.5,
  STAMINA_FATIGUED_THRESHOLD: 1.0,
  MAX_LITTER_TEAM_SIZE: 3
};

// Phase 4.7: Condition-to-Carry Tier extraction modifiers & timer cushions
export const CARRY_TIERS = {
  walking: {
    id: 'walking',
    label: 'Walking Escort',
    shortLabel: 'Walking',
    badgeClass: 'bg-emerald-950/85 text-emerald-300 border-emerald-500/60',
    travelMult: 1.15,
    staminaMult: 1.15,
    riskMult: 1.00,
    roughTerrainRiskMult: 1.00,
    cushionMult: 1.80,
    flatBuffer: 45
  },
  assisted: {
    id: 'assisted',
    label: 'Assisted Walk',
    shortLabel: 'Assisted',
    badgeClass: 'bg-amber-950/85 text-amber-300 border-amber-500/60',
    travelMult: 1.35,
    staminaMult: 1.45,
    riskMult: 1.20,
    roughTerrainRiskMult: 1.10,
    cushionMult: 1.55,
    flatBuffer: 35
  },
  litter: {
    id: 'litter',
    label: 'Full Litter Carry',
    shortLabel: 'Litter Carry',
    badgeClass: 'bg-rose-950/85 text-rose-300 border-rose-500/60',
    travelMult: 1.55,
    staminaMult: 1.85,
    riskMult: 1.35,
    roughTerrainRiskMult: 1.25,
    cushionMult: 1.35,
    flatBuffer: 25
  }
};

// Phase 4.7: Optional multi-searcher Litter Team Assist bonuses (1-3 crew total)
export const LITTER_TEAM_BONUSES = {
  1: { travelMult: 1.00, staminaMult: 1.00, riskMult: 1.00, label: 'Solo Carry' },
  2: { travelMult: 0.75, staminaMult: 0.65, riskMult: 0.70, label: '2-Person Team' },
  3: { travelMult: 0.60, staminaMult: 0.45, riskMult: 0.50, label: '3-Person Litter Team' }
};

export function getCarryTierForCondition(severity) {
  const s = String(severity || '').toLowerCase();
  if (
    s.includes('critical') ||
    s.includes('internal bleeding') ||
    s.includes('buried') ||
    s.includes('avalanche') ||
    s.includes('severe') ||
    s.includes('multi-trauma') ||
    s.includes('smoke inhalation') ||
    s.includes('burns') ||
    s.includes('wreckage') ||
    s.includes('trapped')
  ) {
    return 'litter';
  }
  if (
    s.includes('broken') ||
    s.includes('dislocated') ||
    s.includes('hypothermia') ||
    s.includes('dehydrat') ||
    s.includes('concussion') ||
    s.includes('exposure')
  ) {
    return 'assisted';
  }
  return 'walking';
}

export function getStaminaTier(maxStamina) {
  const val = Number(maxStamina) || 4;
  if (val >= 7) return 'High';
  if (val >= 5) return 'Medium';
  return 'Low';
}

/**
 * Computes combined base stat rating used for non-destructive crew sorting
 * across Active Search and Crew Roster.
 */
export function getCrewCombinedRating(member) {
  if (!member) return 0;
  const stats = member.stats || {};
  const trv = Number(stats.travelSpeed) || 1;
  const src = Number(stats.searchSpeed) || 1;
  const cap = Number(stats.capability) || 1;
  const stm = Number(member.maxStamina ?? stats.maxStamina) || 5;
  return trv + src + cap + (stm * 0.5);
}

// 5-Tier HQ-Synced Commander Ranks (strictly mapped to station.level 0 -> 4)
export const COMMANDER_RANKS = [
  { level: 0, title: 'Volunteer Lead',     badgeClass: 'bg-slate-800 text-slate-300 border-slate-700' },
  { level: 1, title: 'Field Captain',      badgeClass: 'bg-sky-950/80 text-sky-300 border-sky-700/60' },
  { level: 2, title: 'Operations Chief',   badgeClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60' },
  { level: 3, title: 'County Coordinator', badgeClass: 'bg-amber-950/80 text-amber-300 border-amber-600/60' },
  { level: 4, title: 'Regional Director',  badgeClass: 'bg-purple-950/90 text-purple-300 border-purple-500/70' }
];

export function getCommanderRank(stationLevel) {
  const lvl = Number.isFinite(Number(stationLevel))
    ? Math.max(0, Math.min(COMMANDER_RANKS.length - 1, Math.floor(Number(stationLevel))))
    : 0;
  return COMMANDER_RANKS.find((r) => r.level === lvl) || COMMANDER_RANKS[0];
}

// Sequential HQ Facility Tiers (Level 0 -> Level 4 MAX)
export const HQ_TIERS = [
  {
    level: 0,
    name: 'Canvas Command Tent',
    maxVolunteers: 2,
    maxMissions: 3,
    vehicleBays: 0,
    intelBonus: 0,
    cost: 0,
    unlocksText: 'Entry-level volunteer base camp; handles Low/Easy local calls only.'
  },
  {
    level: 1,
    name: 'Small Operations Shack',
    maxVolunteers: 2,
    maxMissions: 3,
    vehicleBays: 0,
    intelBonus: 0,
    cost: 400,
    unlocksText: 'Unlocks Medium & High difficulty local calls (2 Crew Cap, 3 Active Calls, 0 Bays).'
  },
  {
    level: 2,
    name: 'Reinforced Operations Cabin',
    maxVolunteers: 4,
    maxMissions: 4,
    vehicleBays: 1,
    intelBonus: 1,
    cost: 650,
    unlocksText: 'Unlocks Paid Specialists & Night Ops • 4 Crew Cap, 4 Active Calls, 1 Vehicle Bay, +1 Starting Intel.'
  },
  {
    level: 3,
    name: 'County SAR Outpost',
    maxVolunteers: 6,
    maxMissions: 5,
    vehicleBays: 2,
    intelBonus: 2,
    cost: 1800,
    unlocksText: 'Unlocks Regional Multi-Casualty Calls • 6 Crew Cap, 5 Active Calls, 2 Vehicle Bays, +2 Starting Intel.'
  },
  {
    level: 4,
    name: 'Regional Incident Command Center',
    maxVolunteers: 10,
    maxMissions: 6,
    vehicleBays: 4,
    intelBonus: 3,
    cost: 4200,
    unlocksText: 'Unlocks Back-to-Back Priority Callouts • 10 Crew Cap, 6 Active Calls, 4 Vehicle Bays, +3 Starting Intel.'
  }
];

// Phase 4.9.6: Explicit HQ-Tier Mission Difficulty Weights (easy -> low, medium -> medium, hard -> high)
export const HQ_DIFFICULTY_WEIGHTS = {
  0: { easy: 0.90, medium: 0.09, hard: 0.01 },
  1: { easy: 0.80, medium: 0.15, hard: 0.05 },
  2: { easy: 0.15, medium: 0.65, hard: 0.20 },
  3: { easy: 0.10, medium: 0.45, hard: 0.45 },
  4: { easy: 0.05, medium: 0.35, hard: 0.60 }
};

// Purchasable Field Gear (4-level linear upgrades, no bays) and Vehicles (single-tier, require HQ Vehicle Bays)
export const EQUIPMENT_CATALOG = [
  {
    id: 'vhf_radios',
    name: 'Upgraded VHF Radios',
    icon: '📻',
    shortLabel: 'VHF Radios',
    category: 'gear',
    storageKey: 'gear',
    usesBay: false,
    maxLevel: 4,
    cost: 250,
    effectTag: '+5% to +20% Search Speed (All Terrain)',
    description: 'Improves field coordination to speed up quadrant searches across every terrain type.',
    levels: [
      { level: 1, cost: 250,  searchBonus: 0.05, summary: '+5% Search Speed (All Terrain)' },
      { level: 2, cost: 500,  searchBonus: 0.10, summary: '+10% Search Speed (All Terrain)' },
      { level: 3, cost: 1000, searchBonus: 0.15, summary: '+15% Search Speed (All Terrain)' },
      { level: 4, cost: 2000, searchBonus: 0.20, summary: '+20% Search Speed (All Terrain)' }
    ]
  },
  {
    id: 'trauma_med_kits',
    name: 'Trauma Med Kits',
    icon: '🩹',
    shortLabel: 'Med Kits',
    category: 'gear',
    storageKey: 'gear',
    usesBay: false,
    maxLevel: 4,
    cost: 300,
    effectTag: '-7% to -28% Injury Risk & +10m to +40m Extraction',
    description: 'Field trauma kits that reduce crew injury risk across all quadrants and add field stabilization time to every patient Extraction Timer.',
    levels: [
      { level: 1, cost: 300,  riskReduction: 0.07, extractionBonusMinutes: 10, summary: '-7% Injury Risk & +10m Extraction Timer' },
      { level: 2, cost: 600,  riskReduction: 0.14, extractionBonusMinutes: 20, summary: '-14% Injury Risk & +20m Extraction Timer' },
      { level: 3, cost: 1200, riskReduction: 0.21, extractionBonusMinutes: 30, summary: '-21% Injury Risk & +30m Extraction Timer' },
      { level: 4, cost: 2400, riskReduction: 0.28, extractionBonusMinutes: 40, summary: '-28% Injury Risk & +40m Extraction Timer' }
    ]
  },
  {
    id: 'headlamps',
    name: 'Advanced Headlamps',
    icon: '🔦',
    shortLabel: 'Headlamps',
    category: 'gear',
    storageKey: 'gear',
    usesBay: false,
    maxLevel: 4,
    cost: 350,
    effectTag: 'Cuts Night Search/Risk 20%–80% & Travel to 0%',
    description: 'High-lumen SAR headlamps that progressively cut Night Operation darkness penalties and widen field light beams.',
    levels: [
      { level: 1, cost: 350,  nightSearchPenalty: 0.28, nightRiskPenalty: 0.40, nightTravelPenalty: 0.11, mitigationPct: 20, summary: 'Night Ops: -28% Search, +40% Risk, +11% Travel (20% cut)' },
      { level: 2, cost: 700,  nightSearchPenalty: 0.21, nightRiskPenalty: 0.30, nightTravelPenalty: 0.07, mitigationPct: 40, summary: 'Night Ops: -21% Search, +30% Risk, +7% Travel (40% cut)' },
      { level: 3, cost: 1400, nightSearchPenalty: 0.14, nightRiskPenalty: 0.20, nightTravelPenalty: 0.03, mitigationPct: 60, summary: 'Night Ops: -14% Search, +20% Risk, +3% Travel (60% cut)' },
      { level: 4, cost: 2800, nightSearchPenalty: 0.07, nightRiskPenalty: 0.10, nightTravelPenalty: 0.00, mitigationPct: 80, summary: 'Night Ops: -7% Search, +10% Risk, 0% Travel (80% cut)' }
    ]
  },
  {
    id: 'climbing_rig',
    name: 'Technical Climbing Rig',
    icon: '🧗',
    shortLabel: 'Climbing Rig',
    category: 'gear',
    storageKey: 'gear',
    usesBay: false,
    maxLevel: 4,
    cost: 400,
    effectTag: '-8% to -32% Risk, -7% to -28% Travel & Carry Mitigation (Ridge/Cave)',
    description: 'Ropes, harnesses, and anchors for safer, faster sweeps and progressively reduced patient-carry penalties on ridges and caves.',
    levels: [
      { level: 1, cost: 400,  riskReduction: 0.08, travelReduction: 0.07, carryPenaltyMitigation: 0.25, summary: '-8% Risk, -7% Travel, -25% Carry Penalty (Ridge/Cave)' },
      { level: 2, cost: 800,  riskReduction: 0.16, travelReduction: 0.14, carryPenaltyMitigation: 0.50, summary: '-16% Risk, -14% Travel, -50% Carry Penalty (Ridge/Cave)' },
      { level: 3, cost: 1600, riskReduction: 0.24, travelReduction: 0.21, carryPenaltyMitigation: 0.75, summary: '-24% Risk, -21% Travel, -75% Carry Penalty (Ridge/Cave)' },
      { level: 4, cost: 3200, riskReduction: 0.32, travelReduction: 0.28, carryPenaltyMitigation: 1.00, summary: '-32% Risk, -28% Travel, 0% Carry Penalty (Ridge/Cave)' }
    ]
  },
  {
    id: 'trail_atv',
    name: '4x4 Trail ATV',
    icon: '🛻',
    shortLabel: '4x4 ATV',
    category: 'vehicle',
    storageKey: 'atvs',
    usesBay: true,
    cost: 950,
    effectTag: '-35% Travel / -25% Carry (Trail/Meadow)',
    description: 'High-clearance backcountry ATV that cuts travel minutes and trims patient carry step time by 25% across trails and meadows.'
  },
  {
    id: 'thermal_drone',
    name: 'Thermal Recon Drone',
    icon: '🛸',
    shortLabel: 'Thermal Drone',
    category: 'vehicle',
    storageKey: 'drones',
    usesBay: true,
    cost: 1250,
    effectTag: '+35% Search Speed (Timber / Ridge)',
    description: 'Aerial thermal scanner that rapidly accelerates searches in dense timber and ridgelines.'
  },
  {
    id: 'command_truck',
    name: '4WD Command Truck',
    icon: '🚒',
    shortLabel: '4WD Truck',
    category: 'vehicle',
    storageKey: 'trucks',
    usesBay: true,
    cost: 1500,
    effectTag: '-35% HQ → Trailhead Transit',
    description: 'All-weather SAR transport that cuts mobilization time from HQ to the Trailhead.'
  }
];

const FIELD_GEAR_ID_ALIASES = {
  radios: 'vhf_radios',
  medkits: 'trauma_med_kits'
};

export function normalizeFieldGearId(gearId) {
  return FIELD_GEAR_ID_ALIASES[gearId] || gearId;
}

/**
 * Returns the commander's numeric upgrade level (0..4) for a Field Gear item.
 */
export function getFieldGearLevel(cmd, gearId) {
  const id = normalizeFieldGearId(gearId);
  const item = EQUIPMENT_CATALOG.find((e) => e.id === id && e.category === 'gear');
  const maxLvl = item?.maxLevel || 4;
  const levelsMap = cmd?.equipment?.gearLevels;
  if (levelsMap && typeof levelsMap === 'object' && Number.isFinite(Number(levelsMap[id]))) {
    return Math.max(0, Math.min(maxLvl, Math.floor(Number(levelsMap[id]))));
  }
  const gearArr = cmd?.equipment?.gear;
  if (Array.isArray(gearArr) && gearArr.includes(id)) {
    return 1;
  }
  return 0;
}

/**
 * Returns exact Field Gear stat modifiers for a given gear ID and level (0..4).
 */
export function getFieldGearStats(gearId, level = 0) {
  const id = normalizeFieldGearId(gearId);
  const item = EQUIPMENT_CATALOG.find((e) => e.id === id && e.category === 'gear');
  const maxLvl = item?.maxLevel || 4;
  const clamped = Number.isFinite(Number(level))
    ? Math.max(0, Math.min(maxLvl, Math.floor(Number(level))))
    : 0;

  if (clamped >= 1 && Array.isArray(item?.levels)) {
    const entry = item.levels.find((l) => l.level === clamped) || item.levels[clamped - 1];
    if (entry) return entry;
  }

  // Level 0 baseline (unowned)
  if (id === 'vhf_radios') {
    return { level: 0, cost: 0, searchBonus: 0, summary: 'No active bonus yet' };
  }
  if (id === 'trauma_med_kits') {
    return { level: 0, cost: 0, riskReduction: 0, extractionBonusMinutes: 0, summary: 'No active bonus yet' };
  }
  if (id === 'headlamps') {
    return {
      level: 0,
      cost: 0,
      nightSearchPenalty: 0.35,
      nightRiskPenalty: 0.50,
      nightTravelPenalty: 0.15,
      mitigationPct: 0,
      summary: 'No active bonus yet (Base Night: -35% Search, +50% Risk, +15% Travel)'
    };
  }
  if (id === 'climbing_rig') {
    return {
      level: 0,
      cost: 0,
      riskReduction: 0,
      travelReduction: 0,
      carryPenaltyMitigation: 0,
      summary: 'No active bonus yet'
    };
  }
  return { level: 0, cost: 0, summary: 'No active bonus yet' };
}

/**
 * Returns the next sequential upgrade object (level + 1) for a Field Gear item, or null if MAX.
 */
export function getNextFieldGearUpgrade(gearId, currentLevel = 0) {
  const id = normalizeFieldGearId(gearId);
  const item = EQUIPMENT_CATALOG.find((e) => e.id === id && e.category === 'gear');
  if (!item || !Array.isArray(item.levels)) return null;
  const clamped = Number.isFinite(Number(currentLevel)) ? Math.max(0, Math.floor(Number(currentLevel))) : 0;
  if (clamped >= (item.maxLevel || item.levels.length)) return null;
  return item.levels.find((l) => l.level === clamped + 1) || null;
}

/**
 * Returns formatted owned equipment & vehicle names for Playtest Reports and Debrief snapshots
 * (e.g., "Upgraded VHF Radios (Lv.2)", "4x4 Trail ATV").
 */
export function formatOwnedEquipmentNames(cmd) {
  if (!cmd || !cmd.equipment) return [];
  const eq = cmd.equipment;
  const out = [];
  EQUIPMENT_CATALOG.forEach((item) => {
    if (item.category === 'gear') {
      const lvl = getFieldGearLevel(cmd, item.id);
      if (lvl >= 1) {
        out.push(`${item.name} (Lv.${lvl}${lvl >= (item.maxLevel || 4) ? ' MAX' : ''})`);
      }
    } else if (Array.isArray(eq[item.storageKey]) && eq[item.storageKey].includes(item.id)) {
      out.push(item.name);
    }
  });
  return out;
}

// Hireable Paid Employee Specialist Templates (3-5 stat range + 5-8 stamina tailored to specialty)
export const SPECIALIST_TEMPLATES = [
  {
    role: 'Trail Tracker',
    specialty: 'Rapid Reconnaissance',
    statsRange: { travelSpeed: [4, 5], searchSpeed: [3, 4], capability: [3, 4] },
    staminaRange: [5, 7],
    baseCost: 420
  },
  {
    role: 'Swiftwater Specialist',
    specialty: 'High-Risk Terrain',
    statsRange: { travelSpeed: [3, 4], searchSpeed: [3, 4], capability: [4, 5] },
    staminaRange: [6, 8],
    baseCost: 520
  },
  {
    role: 'Alpine Medic',
    specialty: 'Technical & Critical Care',
    statsRange: { travelSpeed: [3, 4], searchSpeed: [4, 5], capability: [4, 5] },
    staminaRange: [6, 8],
    baseCost: 640
  }
];

// Procedural Weather Catalog with light, readable mission modifiers
export const WEATHER_TYPES = [
  {
    id: 'clear',
    icon: '☀️',
    name: 'Clear Skies',
    isSevere: false,
    travelMult: 1.0,
    searchMult: 1.0,
    riskMult: 1.0,
    effectText: 'No modifiers'
  },
  {
    id: 'rain',
    icon: '🌧️',
    name: 'Light Rain',
    isSevere: false,
    travelMult: 1.10,
    searchMult: 1.0,
    riskMult: 1.0,
    effectText: '+10% Travel Time'
  },
  {
    id: 'fog',
    icon: '🌫️',
    name: 'Dense Fog',
    isSevere: false,
    travelMult: 1.0,
    searchMult: 0.85,
    riskMult: 1.0,
    effectText: '-15% Search Speed'
  },
  {
    id: 'wind',
    icon: '💨',
    name: 'High Winds',
    isSevere: false,
    travelMult: 1.10,
    searchMult: 1.0,
    riskMult: 1.10,
    effectText: '+10% Travel, +10% Risk'
  },
  {
    id: 'storm',
    icon: '⛈️',
    name: 'Heavy Storm',
    isSevere: true,
    travelMult: 1.20,
    searchMult: 0.85,
    riskMult: 1.20,
    effectText: '+20% Travel, -15% Search, +20% Risk'
  }
];

// County Services Agencies & 3-Tier Tactical Field Support
export const COUNTY_AGENCIES = [
  {
    id: 'police',
    key: 'police',
    icon: '🚓',
    name: 'County Police',
    role: 'Perimeter, Intel & K-9 Tracking',
    accent: 'sky',
    tiers: [
      {
        tier: 1,
        id: 'police_t1',
        name: 'Trailhead BOLO & Cell Ping',
        unlockInfluence: 4,
        influenceCost: 1,
        shortSummary: '+2 Intel & updates Assumed Quadrant.',
        description: 'Immediately grants +2 Intel (clamped 0–10) via cell-tower triangulation and updates the Assumed Quadrant.'
      },
      {
        tier: 2,
        id: 'police_t2',
        name: 'Deputy Perimeter Sweep',
        unlockInfluence: 10,
        influenceCost: 2,
        shortSummary: '+2 Intel & clears 1 Trail/Meadow sector.',
        description: 'Immediately grants +2 Intel and auto-clears 1 uncleared non-patient Trail or Meadow quadrant (fallback: any uncleared empty quadrant).'
      },
      {
        tier: 3,
        id: 'police_t3',
        name: 'K-9 Scent Unit',
        unlockInfluence: 18,
        influenceCost: 4,
        shortSummary: '+4 Intel & +15% Search Speed (all terrain).',
        description: 'Immediately grants +4 Intel and deploys scent-tracking teams for +15% Search Speed across all terrain for the rest of the mission.'
      }
    ]
  },
  {
    id: 'fire',
    key: 'fire',
    icon: '🚒',
    name: 'County Fire',
    role: 'Hazard Mitigation & Technical Rescue',
    accent: 'rose',
    tiers: [
      {
        tier: 1,
        id: 'fire_t1',
        name: 'Hazard Safety Detail',
        unlockInfluence: 6,
        influenceCost: 2,
        shortSummary: '-35% injury risk on Fire, Ridge & Timber.',
        description: 'Reduces crew injury risk by 35% on Fire, Ridge, and Timber quadrants for the rest of the mission.'
      },
      {
        tier: 2,
        id: 'fire_t2',
        name: 'Engine & Trail Clearing',
        unlockInfluence: 14,
        influenceCost: 3,
        shortSummary: '-50% risk (Fire/Ridge/Timber) & -15% off-trail travel.',
        description: 'Reduces crew injury risk by 50% on Fire, Ridge, and Timber quadrants and cuts off-trail travel time by 15% across all non-trail terrain for the rest of the mission.'
      },
      {
        tier: 3,
        id: 'fire_t3',
        name: 'Heavy Technical Rescue',
        unlockInfluence: 22,
        influenceCost: 5,
        shortSummary: '-65% harsh-terrain risk & -25% stamina drain.',
        description: 'Reduces crew injury risk by 65% on all harsh terrain (Fire, Ridge, Timber, River, Cave) and reduces travel & search stamina drain by 25% for the rest of the mission.'
      }
    ]
  },
  {
    id: 'ems',
    key: 'ems',
    icon: '🚑',
    name: 'County EMS',
    role: 'Medical Stabilization & Field Rehab',
    accent: 'emerald',
    tiers: [
      {
        tier: 1,
        id: 'ems_t1',
        name: 'Remote Medical Relay',
        unlockInfluence: 8,
        influenceCost: 2,
        shortSummary: '+1h 30m to active Search & Extraction timers.',
        description: 'Adds +1h 30m (+90m) to all active patients\' Search and Extraction timers.'
      },
      {
        tier: 2,
        id: 'ems_t2',
        name: 'Trailhead Rehab & Medics',
        unlockInfluence: 16,
        influenceCost: 3,
        shortSummary: '+3h 00m timers & +2 Stamina to active crew.',
        description: 'Adds +3h 00m (+180m) to all active patients\' Search and Extraction timers and restores +2 Stamina (up to max) to all active non-sidelined crew.'
      },
      {
        tier: 3,
        id: 'ems_t3',
        name: 'Flight Paramedic Unit',
        unlockInfluence: 24,
        influenceCost: 5,
        shortSummary: '+4h 30m timers & -50% carry travel slowdown.',
        description: 'Adds +4h 30m (+270m) to all active patients\' Search and Extraction timers and halves patient carry travel slowdown (-50% carry penalty) for the rest of the mission.'
      }
    ]
  },
  {
    id: 'guard',
    key: 'guard',
    icon: '🚁',
    name: 'National Guard',
    role: 'Aerial Recon & Blackhawk Airlift',
    accent: 'amber',
    tiers: [
      {
        tier: 1,
        id: 'guard_t1',
        name: 'Recon Overflight',
        unlockInfluence: 14,
        influenceCost: 3,
        shortSummary: 'Instantly clears 2 empty quadrants.',
        description: 'Runs a fast reconnaissance overflight that instantly clears 2 uncleared non-patient quadrants.'
      },
      {
        tier: 2,
        id: 'guard_t2',
        name: 'FLIR Thermal Sweep',
        unlockInfluence: 22,
        influenceCost: 5,
        shortSummary: 'Clears 4 empty quadrants & grants +2 Intel.',
        description: 'Runs a FLIR thermal helicopter sweep that instantly clears 4 uncleared non-patient quadrants and grants +2 Intel.'
      },
      {
        tier: 3,
        id: 'guard_t3',
        name: 'Blackhawk Air Wing',
        unlockInfluence: 30,
        influenceCost: 8,
        shortSummary: 'Airlifts urgent located patient OR clears 6 quads +3 Intel.',
        description: 'If any patient is Located or Extracting, immediately airlifts the most urgent one straight to Rescued (returning carriers to Ready); otherwise instantly clears 6 empty quadrants and grants +3 Intel.'
      }
    ]
  }
];

export function normalizeAgencyId(agencyId) {
  return agencyId === 'nationalGuard' ? 'guard' : agencyId;
}

export function getAgencyById(agencyId) {
  const norm = normalizeAgencyId(agencyId);
  return COUNTY_AGENCIES.find((a) => a.id === norm) || null;
}

export function getAgencyTier(agencyId, tierId) {
  const agency = getAgencyById(agencyId);
  if (!agency || !Array.isArray(agency.tiers)) return null;
  return agency.tiers.find((t) => t.id === tierId) || null;
}

export function getEffectivePeakInfluence(cmd) {
  const cur = Number.isFinite(Number(cmd?.influence)) ? Math.max(0, Math.round(Number(cmd.influence))) : 0;
  const peak = Number.isFinite(Number(cmd?.peakInfluence)) ? Math.max(0, Math.round(Number(cmd.peakInfluence))) : 0;
  return Math.max(cur, peak);
}

export function isAgencyTierUnlocked(cmd, tier) {
  if (!tier) return false;
  return getEffectivePeakInfluence(cmd) >= (Number(tier.unlockInfluence) || 0);
}

export function getUnlockedTierCount(cmd, agency) {
  if (!agency || !Array.isArray(agency.tiers)) return 0;
  return agency.tiers.filter((t) => isAgencyTierUnlocked(cmd, t)).length;
}

export function getNextLockedTier(cmd, agency) {
  if (!agency || !Array.isArray(agency.tiers)) return null;
  return agency.tiers.find((t) => !isAgencyTierUnlocked(cmd, t)) || null;
}

/* =======================================================
   2. PROCEDURAL GENERATION DATA POOLS
   ======================================================= */
export const TOWN_PREFIXES = [
  'Alder', 'Coldwater', 'Granite', 'Timberline', 'Pinecrest',
  'Sawtooth', 'Cedar', 'Ironwood', 'Redstone', 'Silver',
  'Elkhorn', 'Misty', 'Boulder', 'Copper', 'Hemlock'
];
export const TOWN_SUFFIXES = [
  'Pass', 'Hollow', 'Creek', 'Fork', 'Basin',
  'Bend', 'Ridge', 'Gulch', 'Crossing', 'Springs',
  'Falls', 'Valley', 'Gap', 'Landing'
];

export const MALE_FIRST_NAMES = [
  'Marcus', 'Owen', 'Caleb', 'Lucas', 'Wyatt', 'Gavin', 'Trevor',
  'Miles', 'Isaac', 'Nathan', 'Cole', 'Grant', 'Derek', 'Ethan'
];
export const FEMALE_FIRST_NAMES = [
  'Elena', 'Tessa', 'Nora', 'Maya', 'Hannah', 'Claire', 'Brianna',
  'Sienna', 'Rosa', 'Kendra', 'Paige', 'Megan', 'Rachel', 'Chloe'
];
export const FIRST_NAMES = [...MALE_FIRST_NAMES, ...FEMALE_FIRST_NAMES];
export const LAST_NAMES = [
  'Vasquez', 'Miller', 'Kowalski', 'Chen', 'Brooks', 'Navarro', 'Patel',
  'Henderson', 'Olsen', 'Reyes', 'Callahan', 'Sato', 'Mercer', 'Diaz',
  'Whitaker', 'Bauer', 'Gomez', 'Finley', 'Alvarez', 'Prescott'
];

export const TERRAIN_META = {
  trail:  { title: 'Backcountry Trail' },
  meadow: { title: 'Open Meadow' },
  timber: { title: 'Dense Timber' },
  river:  { title: 'Raging River' },
  ridge:  { title: 'Steep Ridge' },
  cave:   { title: 'Cave / Cliff Face' }
};

export function getSectorRatingLabel(val) {
  const n = Math.max(1, Math.min(5, Math.round(Number(val) || 1)));
  if (n === 1) return 'Low';
  if (n === 2) return 'Moderate';
  if (n === 3) return 'Elevated';
  if (n === 4) return 'High';
  return 'Extreme';
}

export const LOCATION_NAMES = [
  'Eagle Ridge Trail', 'Deadwood Creek', 'North Fork Canyon', 'Blackbear Basin',
  'Devil\'s Backbone', 'Whispering Pines Loop', 'Lost Lake Overlook', 'Granite Chute',
  'Splitrock Gorge', 'Old Logging Road 7', 'Highline Meadow', 'Copperhead Rapids'
];

// Event templates with tied severity, hard timers, grid size, and payouts
// Local Volunteer recruitment background tags (1-3 stat pool)
export const VOLUNTEER_BACKGROUNDS = [
  'Weekend Hiker',
  'Trail Runner',
  'Retired Park Ranger',
  'Scout Leader',
  'Ski Patrol Alum',
  'EMT Student',
  'Backcountry Angler',
  'Ham Radio Hobbyist'
];

// Starter / First-Mission Tutorial Incident Templates (Very Easy / Easy 4x4 calls)
export const TUTORIAL_EVENT_TEMPLATES = [
  {
    type: 'Lost Day-Hiker',
    severity: 'Uninjured / Lost',
    urgency: 'low',
    isTutorial: true,
    minHours: 16, maxHours: 20,
    gridSize: 4,
    diffRange: [1, 2], riskRange: [1, 2],
    intelRange: [4, 6],
    successPay: [300, 380], failPay: [80, 110], influence: 2
  },
  {
    type: 'Missing Berry Picker',
    severity: 'Mild Fatigue / Lost',
    urgency: 'low',
    isTutorial: true,
    minHours: 16, maxHours: 22,
    gridSize: 4,
    diffRange: [1, 2], riskRange: [1, 2],
    intelRange: [4, 6],
    successPay: [280, 360], failPay: [80, 110], influence: 2
  },
  {
    type: 'Overdue Trail Runner',
    severity: 'Dehydrated / Off-Trail',
    urgency: 'low',
    isTutorial: true,
    minHours: 15, maxHours: 19,
    gridSize: 4,
    diffRange: [1, 2], riskRange: [1, 2],
    intelRange: [4, 6],
    successPay: [320, 400], failPay: [80, 110], influence: 2
  }
];

export const EVENT_TEMPLATES = [
  {
    type: 'Lost Hiker',
    severity: 'Uninjured / Lost',
    urgency: 'low',
    minHours: 24, maxHours: 34,
    gridSize: 4,
    diffRange: [1, 3], riskRange: [1, 2],
    successPay: [220, 320], failPay: [40, 60], influence: 1
  },
  {
    type: 'Missing Berry Picker',
    severity: 'Dehydrated / Disoriented',
    urgency: 'low',
    minHours: 20, maxHours: 28,
    gridSize: 4,
    diffRange: [1, 3], riskRange: [1, 3],
    successPay: [240, 340], failPay: [40, 70], influence: 1
  },
  {
    type: 'Overdue Day-Hiker',
    severity: 'Fatigued / Off-Trail',
    urgency: 'low',
    minHours: 20, maxHours: 30,
    gridSize: 4,
    diffRange: [1, 2], riskRange: [1, 2],
    successPay: [230, 330], failPay: [40, 65], influence: 1
  },
  {
    type: 'Injured Campers',
    severity: 'Dislocated Shoulder',
    urgency: 'medium',
    minHours: 16, maxHours: 22,
    gridSize: 4,
    diffRange: [2, 4], riskRange: [1, 3],
    successPay: [320, 440], failPay: [60, 90], influence: 2
  },
  {
    type: 'Injured Hunter',
    severity: 'Broken Leg',
    urgency: 'medium',
    minHours: 12, maxHours: 18,
    gridSize: 4,
    diffRange: [2, 4], riskRange: [2, 4],
    successPay: [380, 520], failPay: [75, 110], influence: 2
  },
  {
    type: 'Missing Rafters',
    severity: 'Mild Hypothermia',
    urgency: 'medium',
    minHours: 10, maxHours: 16,
    gridSize: 5,
    diffRange: [2, 4], riskRange: [2, 4],
    successPay: [450, 600], failPay: [90, 120], influence: 3
  },
  {
    type: 'Stranded Climber',
    severity: 'Internal Bleeding',
    urgency: 'high',
    minHours: 6, maxHours: 9,
    gridSize: 4,
    diffRange: [3, 5], riskRange: [3, 5],
    successPay: [600, 780], failPay: [110, 150], influence: 4
  },
  {
    type: 'Avalanche',
    severity: 'Buried in Debris',
    urgency: 'high',
    minHours: 5, maxHours: 8,
    gridSize: 4,
    diffRange: [3, 5], riskRange: [3, 5],
    successPay: [700, 920], failPay: [120, 160], influence: 5
  },
  {
    type: 'Backcountry Fire',
    severity: 'Smoke Inhalation',
    urgency: 'high',
    minHours: 7, maxHours: 11,
    gridSize: 5,
    diffRange: [2, 5], riskRange: [3, 5],
    successPay: [650, 850], failPay: [110, 150], influence: 4
  },
  // Regional Director Multi-Casualty Emergencies (Unlocked via Influence)
  {
    type: 'Bus Slide-Off',
    severity: 'Multi-Trauma / Trapped',
    urgency: 'medium',
    isRegional: true,
    minInfluence: 8,
    patientCount: [2, 3],
    minHours: 9, maxHours: 15,
    gridSize: 5,
    diffRange: [2, 4], riskRange: [2, 4],
    successPay: [1050, 1380], failPay: [180, 240], influence: 6
  },
  {
    type: 'Lost Scout Troop',
    severity: 'Exposure / Separated',
    urgency: 'medium',
    isRegional: true,
    minInfluence: 12,
    patientCount: [2, 3],
    minHours: 14, maxHours: 22,
    gridSize: 5,
    diffRange: [2, 4], riskRange: [2, 4],
    successPay: [1250, 1620], failPay: [200, 270], influence: 7
  },
  {
    type: 'Major Wildfire Evacuation',
    severity: 'Smoke Inhalation / Burns',
    urgency: 'high',
    isRegional: true,
    minInfluence: 18,
    patientCount: [2, 3],
    minHours: 8, maxHours: 14,
    gridSize: 6,
    diffRange: [3, 5], riskRange: [3, 5],
    successPay: [1650, 2150], failPay: [240, 330], influence: 9
  },
  {
    type: 'Backcountry Plane Crash',
    severity: 'Critical Wreckage Trauma',
    urgency: 'high',
    isRegional: true,
    minInfluence: 22,
    patientCount: [2, 3],
    minHours: 6, maxHours: 12,
    gridSize: 6,
    diffRange: [3, 5], riskRange: [3, 5],
    successPay: [2050, 2650], failPay: [290, 390], influence: 11
  }
];

// Individual injury profiles for Multi-Casualty Regional Emergencies
export const REGIONAL_INJURY_PROFILES = [
  { severity: 'Internal Bleeding', timerScale: 0.72 },
  { severity: 'Severe Hypothermia', timerScale: 0.80 },
  { severity: 'Smoke Inhalation', timerScale: 0.82 },
  { severity: 'Broken Leg', timerScale: 0.95 },
  { severity: 'Concussion / Dazed', timerScale: 1.00 },
  { severity: 'Dislocated Shoulder', timerScale: 1.12 },
  { severity: 'Dehydrated / Lost', timerScale: 1.22 }
];

// Incoming VHF Radio Pull-Out Story Pools (Injuries scaled by quadrant Risk 1-5 + Funny Non-Injury Pull-Outs)
export const PULLOUT_FUNNY_CHANCE_BY_RISK = {
  1: 0.65,
  2: 0.50,
  3: 0.30,
  4: 0.15,
  5: 0.05
};

/* =======================================================
   4. RANDOM / PROCEDURAL HELPERS
   ======================================================= */
export const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function generateTownName() {
  return `${pick(TOWN_PREFIXES)} ${pick(TOWN_SUFFIXES)}`;
}

export function generateGenderedPerson() {
  const gender = Math.random() < 0.5 ? 'male' : 'female';
  const firstPool = gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES;
  return {
    name: `${pick(firstPool)} ${pick(LAST_NAMES)}`,
    gender
  };
}

export function inferGenderFromName(fullName) {
  if (!fullName || typeof fullName !== 'string') return null;
  const first = fullName.trim().split(/\s+/)[0];
  if (!first) return null;
  if (MALE_FIRST_NAMES.includes(first)) return 'male';
  if (FEMALE_FIRST_NAMES.includes(first)) return 'female';
  return null;
}

export function generatePersonName() {
  return `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
}

/**
 * Formats total minutes as HH:MM (e.g., 567 -> "09:27").
 */
export function formatClockHHMM(totalMinutes) {
  const mins = Math.max(0, Math.floor(totalMinutes || 0));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Formats a duration in minutes cleanly as "Xh Ym", "Xh", or "Xm".
 */
export function formatDuration(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes || 0));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

/**
 * Formats a 30-minute interval mission limit for Dispatch Board badges (e.g., "12.5 HRS", "7 HRS").
 */
export function formatReportHours(totalMinutes) {
  const hrs = (totalMinutes || 0) / 60;
  const formatted = Number.isInteger(hrs) ? String(hrs) : hrs.toFixed(1);
  return `${formatted} HRS`;
}

/**
 * Formats a currency amount cleanly, supporting negative debt balances (e.g., "-$150", "$350").
 */
export function formatMoney(amount) {
  const n = Math.round(Number(amount) || 0);
  const absStr = Math.abs(n).toLocaleString();
  return n < 0 ? `-$${absStr}` : `$${absStr}`;
}

// Backend Capability-Scaled Trailhead Intel Check Odds (CAP 1-5, hidden from mission UI)
export const TH_INTEL_ODDS_BY_CAP = {
  1: { minus: 0.30, zero: 0.40, plus: 0.30 },
  2: { minus: 0.22, zero: 0.38, plus: 0.40 },
  3: { minus: 0.15, zero: 0.35, plus: 0.50 },
  4: { minus: 0.10, zero: 0.25, plus: 0.65 },
  5: { minus: 0.05, zero: 0.20, plus: 0.75 }
};

// Backend Capability-Scaled Trailhead Arrival Setback Base Risk (CAP 1-5)
export const TH_ENTRY_RISK_BY_CAP = {
  1: 0.024,
  2: 0.020,
  3: 0.016,
  4: 0.012,
  5: 0.008
};

export const ROW_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

// Phase 4.8: Per-Patient Color Palette for Multi-Casualty Assumed Sector Intel Markers
export const PATIENT_INTEL_COLORS = [
  {
    id: 'amber',
    label: 'Amber',
    hex: '#f59e0b',
    glowRgba: 'rgba(245, 158, 11, 0.85)',
    dotClass: 'bg-amber-400',
    badgeClass: 'bg-amber-400 text-slate-950 border-amber-100/95',
    pillClass: 'bg-amber-950/90 text-amber-200 border-amber-400/80',
    stripBorder: 'border-amber-400/85',
    textClass: 'text-amber-300'
  },
  {
    id: 'cyan',
    label: 'Cyan',
    hex: '#22d3ee',
    glowRgba: 'rgba(34, 211, 238, 0.85)',
    dotClass: 'bg-cyan-400',
    badgeClass: 'bg-cyan-400 text-slate-950 border-cyan-100/95',
    pillClass: 'bg-cyan-950/90 text-cyan-200 border-cyan-400/80',
    stripBorder: 'border-cyan-400/85',
    textClass: 'text-cyan-300'
  },
  {
    id: 'magenta',
    label: 'Magenta',
    hex: '#e879f9',
    glowRgba: 'rgba(232, 121, 249, 0.85)',
    dotClass: 'bg-fuchsia-400',
    badgeClass: 'bg-fuchsia-500 text-white border-fuchsia-200/95',
    pillClass: 'bg-fuchsia-950/90 text-fuchsia-200 border-fuchsia-400/80',
    stripBorder: 'border-fuchsia-400/85',
    textClass: 'text-fuchsia-300'
  }
];

export const SCREENS = [
  'screen-start', 'screen-intro', 'screen-hq', 'screen-roster',
  'screen-upgrades', 'screen-agencies', 'screen-dispatch',
  'screen-search', 'screen-debrief', 'screen-gameover', 'screen-victory'
];

// Agency Administrator Once-Per-Career Contextual Tutorial Briefings
export const TUTORIAL_TIPS = {
  dispatch: {
    id: 'dispatch',
    title: 'Dispatch Board',
    body: 'Tap any pulsing ! pin on the regional map to inspect the Search Limit, Starting Intel, and payouts, then Accept a call to deploy your squad.'
  },
  hq_upgrades: {
    id: 'hq_upgrades',
    title: 'Headquarters & Field Gear',
    body: 'Upgrade your HQ Tier to unlock harder calls, bigger crews, and Vehicle Bays, and level up Field Gear (0/4 → MAX) for permanent field bonuses.'
  },
  crew_roster: {
    id: 'crew_roster',
    title: 'Crew Area & Roster',
    body: 'Compare Travel (TRV), Search (SRC), and Capability (CAP) stats here, and recruit free Volunteers or high-skill Paid Specialists as your HQ grows.'
  },
  county_services: {
    id: 'county_services',
    title: 'County Services',
    body: 'Tap any agency to inspect its 3 support tiers. Earning Influence permanently unlocks higher tiers that you can spend Influence to deploy during missions.'
  },
  mission_start: {
    id: 'mission_start',
    title: 'Active Search Operations',
    body: 'Tap To Trailhead to deploy your squad. Once on site, select a searcher, tap a quadrant to preview their route and risk, then hit Execute to run the clock.',
    detailsTitle: 'Trailhead Duty (TH Duty)',
    bullets: [
      {
        label: '30m Intel Check',
        tone: 'amber',
        text: 'At the Trailhead (TH), a searcher can run a 30-minute witness & trail-register check that radios in +1, 0, or -1 Intel based on their Capability (CAP).'
      },
      {
        label: 'Mission Cap',
        tone: 'emerald',
        text: 'Limited to 2 checks total per mission (1 per searcher) regardless of outcome—and whatever Intel result comes back stands.'
      }
    ]
  },
  searcher_card: {
    id: 'searcher_card',
    title: 'Crew Orders & Recovery',
    body: 'With a searcher selected, tap an uncleared quadrant to assign a sweep, or use Rest, TH Duty, and Standby right from their controls.',
    detailsTitle: 'Crew Stat Key',
    bullets: [
      {
        label: 'TRV (Travel)',
        tone: 'sky',
        text: 'Reduces transit time to the Trailhead and across quadrants.'
      },
      {
        label: 'SRC (Search)',
        tone: 'emerald',
        text: 'Speeds up clearing quadrants.'
      },
      {
        label: 'CAP (Capability)',
        tone: 'amber',
        text: 'Reduces injury risk in harsh terrain and improves Trailhead Duty Intel reliability.'
      },
      {
        label: 'STM (Stamina)',
        tone: 'rose',
        text: 'Drains while traveling & searching; use Rest 20m or Full Rest to recover (Standby pauses a searcher without recovering stamina).'
      }
    ]
  },
  map_quadrant: {
    id: 'map_quadrant',
    title: 'Quadrant Intel & Routing',
    body: 'Tapping a quadrant inspects its terrain, search duration, and injury risk—or previews the shortest route and stamina cost when a Ready searcher is selected.'
  },
  field_radio: {
    id: 'field_radio',
    title: 'Field Radio & Weather',
    body: 'Open Field Radio anytime to check live Intel (0–10), the highlighted Assumed Sector, Current & Forecasted Weather modifiers, and the full mission transcript.'
  },
  county_support: {
    id: 'county_support',
    title: 'Tactical Agency Support',
    body: 'You get 1 County Support callout total per mission across all agencies—pick an agency and deploy whichever unlocked tier fits the crisis.'
  }
};

// Re-export extracted static narrative pools so existing imports from ./config.js remain intact
export {
  PATIENT_LOCATED_STORIES,
  NOAA_WEATHER_BULLETINS,
  RADIO_PULLOUT_STORIES,
  RADIO_IC_PULLOUT_RESPONSES,
  RADIO_TRAILHEAD_PULLOUTS,
  TH_INTEL_STORIES,
  RADIO_CLUE_STORIES,
  RADIO_CLUE_EXTRA_FOUND,
  RADIO_ARRIVAL_STORIES,
  RADIO_SECTOR_CLEARED_LOGS,
  WEATHER_ATMOSPHERE_CUES,
  AGENCY_ADMIN_REVIEWS,
  BACK_TO_BACK_PROMPTS,
  BACK_TO_BACK_DENY_LINES,
  SEVERE_WEATHER_ADMIN_PROMPTS,
  SEVERE_WEATHER_DEBRIEF_NOTES
} from './narrativePools.js';

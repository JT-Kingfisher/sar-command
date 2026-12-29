/* =======================================================
   1. CONFIGURATION & CONSTANTS
   ======================================================= */
export const DEV_MODE = false;
export const PLAYTEST_VERSION = 'v0.5.2';
export const MATURE_CONTENT_CHANCE = 0.17; // ~1 in 6 eligible events

export const CONFIG = {
  MINUTES_PER_TICK: 1,
  TICK_INTERVAL_MS: 44,
  SAVE_VERSION: 6,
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
  NIGHT_MISSION_CHANCE: 0.38,
  REST_QUICK_MINUTES: 20,
  REST_QUICK_GAIN: 1.0,
  REST_FULL_MINUTES: 90,
  TH_INTEL_DUTY_MINUTES: 30,
  TH_DUTY_MAX_ATTEMPTS: 2,
  STAMINA_LOW_THRESHOLD: 1.5,
  STAMINA_FATIGUED_THRESHOLD: 1.0,
  MED_KIT_EXTRACTION_BONUS_MINUTES: 35,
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

// Phase 4.7: Grounded first-person radio stories when a patient is located in the field
export const PATIENT_LOCATED_STORIES = {
  walking: [
    ({ patient, condition, quad }) => `IC, I have eyes on ${patient} in ${quad}! ${condition} — they're shaken up, but able to walk out with an escort.`,
    ({ patient, condition, quad }) => `Good news from ${quad} — found ${patient} alive and alert (${condition}). They can hike out slow if I keep pace with them.`,
    ({ patient, condition, quad }) => `Subject located in ${quad}! ${patient} is presenting with ${condition}. Ready for a walking escort back to the Trailhead.`
  ],
  assisted: [
    ({ patient, condition, quad }) => `IC, I found ${patient} in ${quad} (${condition}). They can't bear full weight alone — need an assisted walk out, or a second set of hands.`,
    ({ patient, condition, quad }) => `Contact in ${quad}! ${patient} is conscious but hurting bad (${condition}). Moving slow—team assist would really help on the way back.`,
    ({ patient, condition, quad }) => `Located ${patient} off the line in ${quad}. Dealing with ${condition}, so this will be an assisted carry back to the Trailhead.`
  ],
  litter: [
    ({ patient, condition, quad }) => `IC, urgent find in ${quad}! Located ${patient} — ${condition}. Non-ambulatory, we need a full litter carry back to Trailhead EMS!`,
    ({ patient, condition, quad }) => `Got ${patient} stabilized in ${quad} (${condition}). They cannot walk at all — recommend extra hands for a litter team ASAP.`,
    ({ patient, condition, quad }) => `Patient contact in ${quad}! ${patient} is critical with ${condition}. Packaging for a full litter evacuation — every minute counts.`
  ]
};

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

// Commander Rank progression based on Influence
export const COMMANDER_RANKS = [
  { minInfluence: 0,  title: 'Volunteer Lead',     badgeClass: 'bg-slate-800 text-slate-300 border-slate-700' },
  { minInfluence: 5,  title: 'Operations Chief',   badgeClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60' },
  { minInfluence: 12, title: 'County Coordinator', badgeClass: 'bg-amber-950/80 text-amber-300 border-amber-600/60' },
  { minInfluence: 22, title: 'Regional Director',  badgeClass: 'bg-purple-950/90 text-purple-300 border-purple-500/70' }
];

export function getCommanderRank(influence) {
  const inf = Math.max(0, Number(influence) || 0);
  let rank = COMMANDER_RANKS[0];
  for (let i = 0; i < COMMANDER_RANKS.length; i++) {
    if (inf >= COMMANDER_RANKS[i].minInfluence) {
      rank = COMMANDER_RANKS[i];
    }
  }
  return rank;
}

// Sequential HQ Facility Tiers (Level 1 -> Level 4)
export const HQ_TIERS = [
  {
    level: 1,
    name: 'Small Operations Shack',
    maxVolunteers: 2,
    maxMissions: 3,
    vehicleBays: 0,
    intelBonus: 0,
    cost: 0,
    unlocksText: '2 Crew Cap, 3 Active Calls, 0 Vehicle Bays, Basic Radio Desk.'
  },
  {
    level: 2,
    name: 'Reinforced Operations Cabin',
    maxVolunteers: 4,
    maxMissions: 4,
    vehicleBays: 1,
    intelBonus: 1,
    cost: 650,
    unlocksText: '4 Crew Cap, 4 Active Calls, 1 Vehicle Bay, +1 Starting Intel, Night Ops.'
  },
  {
    level: 3,
    name: 'County SAR Outpost',
    maxVolunteers: 6,
    maxMissions: 5,
    vehicleBays: 2,
    intelBonus: 2,
    cost: 1800,
    unlocksText: '6 Crew Cap, 5 Active Calls, 2 Vehicle Bays, +2 Starting Intel, Dedicated Radio Room.'
  },
  {
    level: 4,
    name: 'Regional Incident Command Center',
    maxVolunteers: 10,
    maxMissions: 6,
    vehicleBays: 4,
    intelBonus: 4,
    cost: 4200,
    unlocksText: '10 Crew Cap, 6 Active Calls, 4 Vehicle Bays, +4 Starting Intel, Helipad & Regional Ops.'
  }
];

// Purchasable Field Gear (no bays) and Vehicles (require HQ Vehicle Bays)
export const EQUIPMENT_CATALOG = [
  {
    id: 'vhf_radios',
    name: 'Upgraded VHF Radios',
    category: 'gear',
    storageKey: 'gear',
    usesBay: false,
    cost: 350,
    effectTag: '+18% Search Speed (All Terrain)',
    description: 'Improves field coordination to speed up quadrant searches across every terrain type.'
  },
  {
    id: 'trauma_med_kits',
    name: 'Trauma Med Kits',
    category: 'gear',
    storageKey: 'gear',
    usesBay: false,
    cost: 450,
    effectTag: '-25% Injury Risk & +35m Extraction Timer',
    description: 'Field trauma kits that reduce crew injury risk on all quadrants and add +35m of stabilization to every patient Extraction Timer.'
  },
  {
    id: 'headlamps',
    name: 'Advanced Headlamps',
    category: 'gear',
    storageKey: 'gear',
    usesBay: false,
    cost: 500,
    effectTag: 'Cuts Night Ops Difficulty, Travel & Risk',
    description: 'High-lumen SAR headlamps that cut Night Operation search difficulty, travel slowdown, and crew injury risk.'
  },
  {
    id: 'climbing_rig',
    name: 'Technical Climbing Rig',
    category: 'gear',
    storageKey: 'gear',
    usesBay: false,
    cost: 600,
    effectTag: '-30% Risk & -25% Travel (Ridge/Cave; negates carry penalty)',
    description: 'Ropes, harnesses, and anchors for safer, faster sweeps and zero patient-carry slowdown or extra risk on ridges and caves.'
  },
  {
    id: 'trail_atv',
    name: '4x4 Trail ATV',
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
    category: 'vehicle',
    storageKey: 'trucks',
    usesBay: true,
    cost: 1500,
    effectTag: '-35% HQ → Trailhead Transit',
    description: 'All-weather SAR transport that cuts mobilization time from HQ to the Trailhead.'
  }
];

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
    travelMult: 1.0,
    searchMult: 1.0,
    riskMult: 1.0,
    effectText: 'No modifiers'
  },
  {
    id: 'rain',
    icon: '🌧️',
    name: 'Light Rain',
    travelMult: 1.10,
    searchMult: 1.0,
    riskMult: 1.0,
    effectText: '+10% Travel Time'
  },
  {
    id: 'fog',
    icon: '🌫️',
    name: 'Dense Fog',
    travelMult: 1.0,
    searchMult: 0.85,
    riskMult: 1.0,
    effectText: '-15% Search Speed'
  },
  {
    id: 'wind',
    icon: '💨',
    name: 'High Winds',
    travelMult: 1.10,
    searchMult: 1.0,
    riskMult: 1.10,
    effectText: '+10% Travel, +10% Risk'
  },
  {
    id: 'storm',
    icon: '⛈️',
    name: 'Heavy Storm',
    travelMult: 1.20,
    searchMult: 0.85,
    riskMult: 1.20,
    effectText: '+20% Travel, -15% Search, +20% Risk'
  }
];

// NOAA All Hazards Weather Bulletins keyed by WEATHER_TYPES[].id
export const NOAA_WEATHER_BULLETINS = {
  clear: {
    statusLabel: 'WEATHER UPDATE',
    statusTone: 'sky',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. High-pressure ridge building across the sector. Cloud cover breaking with unrestricted visibility, calm winds, and dry trail conditions expected through the operational period.`
  },
  rain: {
    statusLabel: 'WEATHER ADVISORY',
    statusTone: 'sky',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. Steady light rainfall moving across local drainages and trail networks. Wet rock, slick roots, and muddy footing will slow crew movement across the search area.`
  },
  fog: {
    statusLabel: 'WEATHER ADVISORY',
    statusTone: 'sky',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. Dense Fog Advisory in effect. Visibility dropping rapidly as thick fog settles into the valley and timber stands, restricting visual sweep range for ground teams.`
  },
  wind: {
    statusLabel: 'WEATHER WARNING',
    statusTone: 'amber',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. Wind Advisory in effect. Strong ridge gusts and erratic crosswinds developing across exposed terrain. Watch for falling limbs, blowing debris, and elevated footing hazards.`
  },
  storm: {
    statusLabel: 'SEVERE WEATHER',
    statusTone: 'amber',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. Severe Thunderstorm Warning in effect. Heavy downpours, gusty outflow winds, and reduced visibility sweeping the backcountry. Expect slowed travel, degraded search coverage, and elevated field risk.`
  }
};

// County Services Agencies & Active Field Support Abilities
export const COUNTY_AGENCIES = [
  {
    key: 'police',
    name: 'Police',
    threshold: 5,
    cooldownLabel: 'Once / Mission',
    role: 'Trailhead & Perimeter Containment',
    abilityShort: '+3 Intel (recalculates lead) & -50% remaining HQ → TH transit.',
    assistance: 'Boosts mission Intel (+3 Intel, recalculates assumed quadrant) and cuts remaining HQ-to-Trailhead transit time in half.'
  },
  {
    key: 'fire',
    name: 'Fire',
    threshold: 10,
    cooldownLabel: 'Once / Mission',
    role: 'Wildfire & Heavy Terrain Support',
    abilityShort: '-50% crew injury risk on Fire, Ridge & Timber quadrants.',
    assistance: 'Deploys brush crews and technical rope teams to reduce crew injury risk by 50% on Fire, Ridge, and Timber quadrants for the rest of the mission.'
  },
  {
    key: 'ems',
    name: 'EMS',
    threshold: 15,
    cooldownLabel: 'Once / Mission',
    role: 'Trauma Stabilization & Medevac',
    abilityShort: 'Stabilizes missing & extracting patients (+3h Search & Extraction timers).',
    assistance: 'Stages paramedics to stabilize all missing and located/extracting patients, extending both Search and Extraction timers by +3h.'
  },
  {
    key: 'nationalGuard',
    name: 'National Guard',
    threshold: 22,
    cooldownLabel: 'Once / Mission',
    role: 'Aerial Search & Regional Airlift',
    abilityShort: 'Thermal heli sweep clears 3–5 empty quads & narrows sector (+2 Intel).',
    assistance: 'Runs an aerial helicopter thermal sweep that instantly clears 3–5 empty quadrants and narrows down the patient\'s sector (+2 Intel).'
  }
];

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

export const RADIO_PULLOUT_STORIES = {
  injuries: {
    low: [
      (q) => `Tripped over a hidden root in ${q} and cut my arm open pretty good—bleeding too much to keep searching. Leaving the field now.`,
      (q) => `Stepped right into a yellowjacket nest in ${q} and took a nasty bee sting. Swelling up fast—heading back to base.`,
      (q) => `Tweaked my knee stepping off a wet log in ${q}. Can't put real weight on it—pulling out for the rest of this mission.`,
      (q) => `Took a bad cut on my leg from jagged brush in ${q}. Got gauze wrapped around it, but I'm hobbling back out now.`,
      (q) => `Heat exhaustion is hitting me hard in ${q}—feeling dizzy. Pulling myself from the field before I become a second patient.`,
      {
        standard: `Hey IC, I stepped right into a ground yellowjacket nest in the deadfall and took at least six stings. My hand is swelling up fast—pulling out.`,
        mature: `Oh, SHIT—yellowjackets! I stepped straight into a ground nest and they lit me up! Swelling up fast, IC, I'm bailing out.`
      },
      {
        standard: `IC, a dead pine branch snapped back and caught me right above the eyebrow. Bleeding pretty good—wrapping gauze on it and heading out.`,
        mature: `SON OF A BITCH! Took a dead branch right across the forehead and I'm bleeding into my fucking eyes. Wrapping it up and pulling out, IC.`
      },
      {
        standard: `Hey IC, both calves just locked up solid on this climb and my head is pounding. Burned through my water too fast—headed down to TH.`,
        mature: `Ugh, screw this hill—both calves just seized up like bricks and my head is splitting. I'm cooked, IC, heading down.`
      },
      {
        standard: `Hey IC, the sole just tore clean off my left boot and my heel is torn up raw. I'm barely making half speed—limping back to the trucks.`,
        mature: `You've gotta be shitting me—the sole just ripped clean off my boot and my heel is hamburger. Limping back to the trailhead, IC.`
      }
    ],
    medium: [
      (q) => `Slipped on loose scree in ${q} and twisted my ankle pretty bad. I can barely limp—sorry IC, I'm out for this search.`,
      (q) => `Nasty bee sting reaction out here in ${q}—popped my antihistamine, but medical protocol says I have to pull out right now.`,
      (q) => `Took a hard spill over wet deadfall in ${q} and wrenched my shoulder. Can't safely keep searching—heading back to base.`,
      (q) => `Bad cut on my leg from a sharp rock shelf in ${q}. Pressure bandage is holding, but I need stitches—leaving the field now.`,
      (q) => `Heat exhaustion caught up to me climbing through ${q}. Cramping up bad and lightheaded—RTB to recover.`,
      {
        standard: `IC, I lost my footing on wet moss crossing the creek and slammed my knee on a boulder. I'm soaked and limping—heading back to TH.`,
        mature: `GODDAMMIT! Slipped on wet river rock and smashed my knee straight into a boulder. Freezing my ass off and limping—RTB.`
      },
      {
        standard: `Hey IC, my foot punched through a rotten log and twisted my knee sideways. It's locking up every time I step—gotta call my search here.`,
        mature: `AH, FUCK—my boot went straight through a rotten log and wrecked my knee. It's locking up on me, IC, I'm done for the day.`
      },
      {
        standard: `IC, caught an old rusted fence line hidden in the blackberries and sliced my forearm open. Putting pressure on it and walking out for stitches.`,
        mature: `WHAT THE HELL—there's rusted barbed wire buried in these brush piles and it sliced my arm open. Wrapping it and heading for stitches. Fucking inbred rednecks.`
      },
      {
        standard: `IC, caught my toe on a hidden root and broke my fall with my right hand. Wrist is already throbbing and bruising—can't scramble safely anymore.`,
        mature: `CRAP—tripped on a damn root and jammed my wrist catching myself. It's already turning purple, IC, I'm heading back.`
      },
      {
        standard: `IC, a wind shift pushed heavy smoke straight into my gully and I can't stop coughing. Eyes are watering too bad to see—backing out to TH.`,
        mature: `Coughing my damn lungs out over here—wind dumped thick smoke right on top of me and I can't see shit. Pulling out, IC.`
      }
    ],
    high: [
      (q) => `Broke my ankle coming down a steep drop in ${q}—sorry IC, I can't continue searching on this mission. Self-evacuating to trailhead.`,
      (q) => `Lost footing on the slope in ${q} and took a bad tumble—pretty sure I cracked a rib. I'm sidelined, heading out slow.`,
      (q) => `Slipped on slick rock in ${q} and dislocated my shoulder. Can't scramble safely like this—RTB immediately.`,
      (q) => `Rockslide clipped my shin in ${q}, pretty sure it's fractured. Sorry IC, I'm out for the rest of the search.`,
      (q) => `Slammed my head on a low overhang in ${q}—seeing stars, definitely a mild concussion. Pulling out per safety protocol.`,
      {
        standard: `IC, my boot rolled hard on loose scree and I heard a loud pop in my ankle. I can't put weight on it—need to limp back to the trailhead.`,
        mature: `FUCK! IC, I just snapped my ankle on this loose scree! Zero chance I'm walking this ridge—calling it and hobbling out.`
      },
      {
        standard: `IC, the slope gave way under me and I slid twenty feet down shale. Palms and elbows are chewed up raw—need to patch up back at TH.`,
        mature: `SHIT, IC—the whole damn slope gave out and I cheese-grated twenty feet down shale. Hands are shredded, heading back.`
      },
      {
        standard: `IC, stood up too fast under a low rock ledge and rang my bell pretty hard. Feeling dizzy and seeing spots—pulling out to play it safe.`,
        mature: `DAMMIT, just cracked my skull on a low rock overhang. Seeing stars over here, IC—no way I'm staying out like this.`
      }
    ]
  },
  funny: [
    {
      gender: 'male',
      build: (q) => `Hey IC, my wife just went into labor—I gotta go be a father! Leaving ${q} at a full sprint!`
    },
    {
      gender: 'male',
      build: (q) => `My Wi-Fi just went down and my girlfriend can't reset the router—heading back from ${q}, sorry IC.`
    },
    {
      gender: 'female',
      build: (q) => `My Wi-Fi just went down and my boyfriend can't reset the router—heading back from ${q}, sorry IC.`
    },
    {
      gender: 'female',
      build: (q) => `Hey IC, my husband just called—he locked himself out on the porch with the toddler inside. Heading back from ${q}!`
    },
    {
      gender: 'neutral',
      build: (q) => `Uh, IC? Neighbor just called—my golden retriever figured out how to open the fridge again. Gotta run from ${q}!`
    },
    {
      gender: 'neutral',
      build: (q) => `Sorry IC, I just realized I left my slow-cooker chili on high with the lid off. Pulling out of ${q} before I start a house fire.`
    },
    {
      gender: 'neutral',
      build: (q) => `Hey IC, my landlord just texted that the plumber showed up three hours early. I have to bail from ${q}!`
    },
    {
      gender: 'neutral',
      build: (q) => `Bad news IC—my lucky search boot just split clean in half in ${q}. I'm basically barefoot out here, heading back.`
    },
    {
      gender: 'neutral',
      build: (q) => `IC, my kid just locked themselves in the bathroom with a permanent marker and the dog. Emergency RTB from ${q}, sorry!`
    },
    {
      gender: 'neutral',
      build: (q) => `Sorry IC, my roommate just texted that the dog swallowed my spare truck keys—I have to head back from ${q} before dark.`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, my neighbor just texted that my goats broke the fence and are eating the mayor's prize hydrangeas. I gotta go wrangle them before I get fined!`,
      matureBuild: () => `Hey IC, my damn goats broke the fence again and they're tearing up the mayor's yard. If I don't go grab them right now, he's gonna rip me a new one!`
    },
    {
      gender: 'neutral',
      build: () => `IC, I just realized I left a pot roast on high and forgot to turn the burner down before dispatch. Gotta run home before the fire department gets a second call.`,
      matureBuild: () => `I forgot my damn roast! I'm over this mission anyways. Peace out loser!`
    },
    {
      gender: 'male',
      build: () => `Hey IC, my wife just called—our golden retriever ate an entire loaf of bread, plastic bag and all. I gotta meet her at the vet clinic.`,
      matureBuild: () => `IC, my damn dog just swallowed a whole loaf of bread—plastic bag and all. Wife's freaking out, I gotta get to the vet.`
    },
    {
      gender: 'neutral',
      build: () => `Uh, IC? My manager at the hardware store just reminded me I'm the only one with the keys to lock up tonight. Gotta head back or I'm out of a job.`,
      matureBuild: () => `Fuck you, fuck my boss, fuck my life, I hope everyone gets fucked in the ass.`
    },
    {
      gender: 'female',
      build: () => `IC, my husband stepped onto the porch in his bathrobe to grab the mail and locked himself out in the cold. I'm the only one with a spare key—sorry!`,
      matureBuild: () => `IC, my dumbass husband locked himself on the porch in a bathrobe and I've got the only spare key. Gotta go rescue him before he freezes.`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, the babysitter just sent a photo—my three-year-old found a permanent marker and redecorated the dog and the drywall. Gotta go handle containment at home.`
    },
    {
      gender: 'neutral',
      build: () => `IC, I think I left my headlights on in the trailhead lot and my battery is already hanging on by a thread. Gonna hustle back before I'm stranded out here.`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, remember that breakfast burrito I grabbed at the Exxon on the way to HQ? Yeah, bad tactical decision—I need a real restroom immediately.`,
      matureBuild: () => `IC, that gas station burrito I ate before roll call is staging a full-scale mutiny. I need a real toilet RIGHT NOW—I'm out!`
    },
    {
      gender: 'neutral',
      build: () => `IC, my buddy at the diner says the tow truck is eyeing my pickup because I parked in the loading zone when the pager went off. Gotta go move it!`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, my phone just pinged a water-leak alarm from the basement sump pump. If I don't go bail it out now, my garage is turning into a trout pond.`,
      matureBuild: () => `Shit, IC—my basement water alarm is blowing up my phone. If I don't get home and kick the sump pump, I'm losing my whole workshop.`
    },
    {
      gender: 'neutral',
      build: () => `IC, my mother-in-law just pulled into my driveway two hours early and the house looks like a tornado hit it. If I don't go help my spouse, I'm sleeping in the shed.`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, coach just called—apparently I was on carpool duty today and my kid is still standing by the bleachers. Gotta sprint back to town!`
    }
  ]
};

// IC Pull-Out Response Lines (Standard + Mature Variants with 430px-safe Pause / Resume button labels)
export const RADIO_IC_PULLOUT_RESPONSES = {
  standard: [
    {
      pauseLabel: 'Copy (Pause)',
      resumeLabel: 'Copy — Resume',
      fullLine: 'Copy. Head back safely.'
    },
    {
      pauseLabel: 'Copy — RTB',
      resumeLabel: 'RTB — Resume',
      fullLine: 'Understood — mark yourself RTB.'
    },
    {
      pauseLabel: 'Roger (Pause)',
      resumeLabel: 'Roger — Resume',
      fullLine: 'Roger that. Keep your radio on until you hit pavement.'
    },
    {
      pauseLabel: 'Copy (Pause)',
      resumeLabel: 'Copy — Resume',
      fullLine: "Copy, we'll adjust the grid."
    }
  ],
  mature: [
    {
      pauseLabel: 'DAMMIT! (Pause)',
      resumeLabel: 'DAMMIT! — Resume',
      fullLine: 'DAMMIT! Fine — head back.'
    },
    {
      pauseLabel: 'COME ON! (Pause)',
      resumeLabel: 'COME ON! — Resume',
      fullLine: 'COME ON! Are you kidding me right now? Copy, RTB.'
    },
    {
      pauseLabel: 'SERIOUSLY? (Pause)',
      resumeLabel: 'SERIOUSLY? — Resume',
      fullLine: 'SERIOUSLY?! Alright, go handle it.'
    },
    {
      pauseLabel: 'UGH, COPY (Pause)',
      resumeLabel: 'UGH — Resume',
      fullLine: 'FOR CRYING OUT LOUD... Copy, watch your step heading out.'
    },
    {
      pauseLabel: 'UNBELIEVABLE (Hold)',
      resumeLabel: 'RTB! — Resume',
      fullLine: 'UNBELIEVABLE. Copy that, get back to TH.'
    }
  ]
};

// Trailhead Arrival Setbacks (75% Funny/Personal Excuses vs. 25% Minor Trailhead Injuries)
export const RADIO_TRAILHEAD_PULLOUTS = {
  funny: [
    {
      gender: 'neutral',
      build: () => `Uh, IC... I just unpacked at the Trailhead and realized I left my hiking boots back at the shack—I'm wearing flip-flops. Heading back!`
    },
    {
      gender: 'neutral',
      build: () => `Sorry IC, my truck battery just died in the Trailhead lot because I left the dome light on all morning. Gotta deal with a jump-start.`
    },
    {
      gender: 'neutral',
      build: () => `Bad news at the Trailhead, IC — I just locked my keys and my gear bag inside the rig. Waiting on a locksmith, I'm out for this call.`
    }
  ],
  injuries: [
    () => `Stepped out of the rig onto loose gravel at the Trailhead and rolled my ankle hard — can't hike in like this, heading back to base.`,
    () => `Slammed my fingers in the truck tailgate unloading packs at the Trailhead — swelling up fast, I have to pull out and ice it.`,
    () => `Tweaked my lower back hoisting a gear crate off the bumper at the Trailhead. Sorry IC, I can't take the trail today.`
  ]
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

// Trailhead Witness & Register Check First-Person Radio Reports (+1 Good Lead / 0 Dead End / -1 Misleading Tip)
export const TH_INTEL_STORIES = {
  plus: [
    ({ quad }) => `IC, I matched a clear entry in the Trailhead register — looks like our subject headed toward ${quad}.`,
    ({ quad }) => `IC, I just spoke with day hikers coming off the trail who gave a solid sighting near ${quad}.`,
    ({ quad }) => `Found a backcountry itinerary note on the subject's parked dashboard — narrowing our lead to ${quad}.`,
    ({ quad }) => `Cross-referenced parking permits with an outbound trail runner's report — pointing us toward ${quad}.`,
    ({ quad }) => `Spoke with a camper at the Trailhead kiosk who saw them take the fork toward ${quad}.`,
    () => `Talked to an early-morning jogger in the lot—they saw someone matching the subject's jacket heading up the fork about two hours ago.`,
    () => `Checked the vehicle plates against the trail register and spotted a folded topo map on the dash with a circled ridge. Narrowing the search zone now.`
  ],
  zero: [
    () => `Checked the Trailhead register, IC, but rain smudged the latest pages — couldn't pull any new leads.`,
    () => `Waited by the Trailhead kiosk for the full check, but nobody came off the trail — no new intel to report.`,
    () => `Interviewed two passing hiking groups at the Trailhead, but neither saw anyone matching the subject's description.`,
    () => `Reviewed the sign-in logbook, IC, but the handwriting was too faded to confirm a direction.`,
    () => `Swept the Trailhead parking permits and notice board — turned up no fresh leads out here.`,
    () => `Canvassed three hikers coming off the loop, IC—nobody saw a thing and the trail register hasn't been signed since Tuesday.`,
    () => `Walked the parking area and checked the bulletin board notes, but the lot's empty and the rain washed out every track near the kiosk.`
  ],
  minus: [
    ({ quad }) => `Bad news, IC — a tourist's tip mixed up East and West, so our bearing just got muddied (new estimate: ${quad}).`,
    ({ quad }) => `Realized I misread an older date in the Trailhead sign-in log — that earlier lead isn't solid (shifting to ${quad}).`,
    ({ quad }) => `Turns out the witness sighting was a different hiker in a matching jacket — losing confidence on the sector (${quad}).`,
    ({ quad }) => `Double-checked a rushed hiker interview and caught a wrong trail-junction name — widening our search estimate (${quad}).`,
    ({ quad }) => `A secondhand parking-lot rumor didn't hold up under verification — our intel picture just got blurrier (${quad}).`,
    () => `A camper swore they heard shouting near the creek, IC, but it turned out to be teenagers with a Bluetooth speaker. We were chasing a ghost—re-evaluating leads.`,
    () => `Wait—the signature we were going off in the logbook is from last weekend's hike, not today. Bad starting intel, IC; widening the grid back out.`
  ]
};

// Appended Field Clue Discovery Lines (combined with existing clueLines in engine.js)
export const RADIO_CLUE_EXTRA_FOUND = [
  ({ tileLabel, dir }) => `Cleared ${tileLabel} — spotted a crushed energy bar wrapper and fresh boot tread pressing ${dir}.`,
  ({ tileLabel, dir }) => `No subject in ${tileLabel}, IC, but I caught a faint whistle echo bouncing from the ${dir} side.`,
  ({ tileLabel, dir }) => `Found a dropped beanie snagged on a low hemlock branch in ${tileLabel}; disturbed pine needles trail off ${dir}.`,
  ({ tileLabel, dir }) => `Nothing in ${tileLabel}, though a fresh trekking pole scuff in the mud points straight ${dir}.`,
  ({ tileLabel, dir }) => `Swept ${tileLabel} clean, IC — spotted a dog's paw prints next to hiking boots cutting ${dir} off the main path.`,
  ({ tileLabel, dir }) => `No visual in ${tileLabel}, but I found a hastily stacked rock cairn on the outcrop facing ${dir}.`
];

// Arrival Radio Check-In Transmission Pools (Fresh vs. Tired/Fatigued)
export const RADIO_ARRIVAL_STORIES = {
  fresh: [
    (q) => `IC, I'm on sector at ${q} and feeling fresh. Ready to begin sweeping on your mark.`,
    (q) => `Arrived at ${q}—good footing and clear sightlines. Standing by to start the grid search.`,
    (q) => `Copy IC, boots are on the ground in ${q}. Pack's secure—want me to start sweeping now?`,
    (q) => `Made it into ${q} ahead of schedule. Ready to comb the quadrant whenever you give the word.`,
    (q) => `On position in ${q}, IC. Eyes sharp and radio clear—awaiting search orders.`,
    (q) => `On site at ${q}, IC — standing by for search clearance.`,
    (q) => `Reached ${q} and caught my breath — ready to sweep on your word.`,
    (q) => `Checking in from ${q}; visibility looks decent. Say when to start.`,
    (q) => `Arrived at ${q} perimeter — awaiting green light to grid-search.`,
    (q) => `Boots on the ground in ${q}, IC. Ready to begin sweep.`,
    (q) => `Made it into ${q} — holding position for orders.`
  ],
  tired: [
    (q) => `Made it to ${q}, IC... legs are burning from that push. Could really use a quick breather before I sweep.`,
    (q) => `On sector at ${q}, catching my breath—stamina's getting pretty low. Want me to rest up or push right in?`,
    (q) => `Reached ${q}, IC. I'm dragging a bit after that hike—a 20-minute rest or full break would sharpen my sweep.`,
    (q) => `In position at ${q}, running low on gas. I can search now if it's urgent, or take a rest first—your call, IC.`
  ]
};

// Sector Cleared — No Sign of Subject Radio Log Pool (existing baseline + appended variety)
export const RADIO_SECTOR_CLEARED_LOGS = [
  (q) => `Cleared ${q} — no sign of subject.`,
  (q) => `Cleared ${q} — all quiet, no sign of subject.`,
  (q) => `Finished sweeping ${q}; nothing turned up.`,
  (q) => `${q} is clean, IC — zero tracks or gear.`,
  (q) => `Grid search complete in ${q} — negative contact.`,
  (q) => `Wrapped up ${q}; checked every hollow and rock pile, nothing.`,
  (q) => `${q} cleared — moving on whenever you're ready.`,
  (q) => `No luck in ${q}, IC. Marking sector clear.`,
  (q) => `Completed sweep of ${q} — empty timber, no subject.`
];

// Weather & Night Ops Atmosphere Cues (paired alongside mechanical modifier tags)
export const WEATHER_ATMOSPHERE_CUES = {
  clear: [
    'Skies are opening up over the valley — crisp air and long sightlines across the ridgeline.',
    'Clear conditions holding steady; footing is dry and radio reception is loud and clear.'
  ],
  rain: [
    'Steady drizzle rolling in across the pines — rocks and roots are starting to turn slick.',
    "Light rain tapping through the canopy; visibility's still decent, just watch the wet slopes."
  ],
  fog: [
    'Heavy fog bank just settled into the hollows — hard to see past twenty yards out here.',
    'Low clouds swallowed the ridgeline; teams are relying on compasses and tight call-outs.'
  ],
  wind: [
    'Strong gusts roaring through the ridge timber — watch for falling limbs and muffled calls.',
    'Wind is howling across the exposed slopes, making it tough to hear whistles or shouts.'
  ],
  storm: [
    'Squall line just slammed the valley — driving rain, slick rock, and brutal visibility.',
    "Storm's picking up fast, IC — creeks are rising and the wind is cutting straight through rain gear."
  ],
  night: [
    "Sun's down and temperatures are dropping — headlamp beams are cutting through the dark timber.",
    'Pitch black under the canopy out here; keeping eyes on reflective markers and footing.',
    "Night air's biting cold now, IC — sound carries farther, but every root is a trip hazard."
  ]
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

// Cause-Aware Agency Administrator Review Message Pools (Phase 1)
export const AGENCY_ADMIN_REVIEWS = {
  first_mission_pass: [
    ({ townName, location }) => `Good work bringing your first call home cleanly at ${location}. Do not get comfortable—that was a straightforward starter call, and real county emergencies in ${townName} will only get tougher from here.`,
    ({ townName }) => `You handled your opening call smoothly, Commander. Take the win, put those funds to work, and stay sharp—${townName} calls get much harsher, faster, and riskier from this point on.`,
    ({ townName, repType }) => `Nice start on a textbook ${repType} call. Consider this your warm-up; the county dispatch board is opening up to full emergencies now, and they will test every responder you have in ${townName}.`
  ],
  first_mission_fail: [
    ({ townName, location }) => `That call at ${location} was one of the easiest assignments you will ever see, and we still lost the subject. Take this as a blunt wake-up call—county emergencies in ${townName} will only get harder from here.`,
    ({ townName }) => `Failing your very first starter call does not inspire confidence at the county office. Operations in ${townName} are about to get significantly tougher, so tighten your routing and field safety immediately.`,
    ({ townName, repType }) => `A ${repType} call with strong starting intel should have been an easy win. Real backcountry disasters in ${townName} will be far less forgiving—do not let this become a pattern.`
  ],
  full_success: [
    ({ townName, totalPatients, repType }) => totalPatients > 1
      ? `Outstanding multi-casualty coordination out there. Getting all ${totalPatients} subjects out alive on a ${repType} call reflects well on the entire ${townName} unit.`
      : `Clean extraction and decisive field dispatch. The county board is taking notice of how reliably ${townName} SAR closes out calls.`,
    ({ townName, location }) => `Well executed at ${location}. Fast mobilization, disciplined grid coverage, and everyone came home upright—that is the standard we expect in ${townName}.`,
    ({ townName, totalPatients }) => totalPatients > 1
      ? `Pulling ${totalPatients} patients off that ridge before their survival windows closed took real command judgment. Keep setting the pace for ${townName}.`
      : `Solid work from start to finish. Your crew stayed ahead of the clock and delivered a textbook rescue for ${townName}.`,
    ({ townName, repType }) => `Strong response on that ${repType} incident. Results like this make it much easier to defend ${townName} SAR's funding at county meetings.`
  ],
  streak_broken: [
    ({ townName, previousStreak }) => `That is the turnaround ${townName} needed. Breaking a ${previousStreak}-mission losing streak with a clean rescue restores real confidence in your command.`,
    ({ townName }) => `Relief across the county office today. You stopped the slide, steadied the roster, and reminded ${townName} what this unit is capable of.`,
    ({ townName, location }) => `About time we had good news out of ${location}. That rescue clears your standing with the Agency—do not let ${townName} slip back into old habits.`
  ],
  partial_success: [
    ({ townName, rescuedCount, totalPatients, extractionLosses = 0 }) => extractionLosses > 0
      ? `You brought ${rescuedCount} of ${totalPatients} home, though losing a located patient during extraction hurts. Keep litter teams ready and watch your stamina before the next multi-casualty call in ${townName}—no strike added.`
      : `You brought ${rescuedCount} of ${totalPatients} home, and those families owe your crew everything. Still, losing anyone in ${townName}'s sector means we need tighter dispatch discipline—no strike added, consider this an operational caution.`,
    ({ townName, location, extractionLosses = 0 }) => extractionLosses > 0
      ? `Saving lives at ${location} kept this from becoming a formal failure, but a located subject still expired before reaching Trailhead EMS. Build stronger carry support for ${townName}.`
      : `Saving lives at ${location} kept this from becoming a formal failure, but a partial extraction is never the goal. Tighten your routing and intel work before the next multi-casualty call in ${townName}.`,
    ({ townName, rescuedCount, totalPatients }) => `Mixed marks on this file: ${rescuedCount} saved out of ${totalPatients}. I am holding your strike count steady out of respect for the lives recovered, but ${townName} expects tighter execution next time.`
  ],
  timer_expired: [
    ({ townName, location }) => `We ran out of clock at ${location}, and a family in ${townName} paid the price. The Agency expects faster mobilization, sharper intel use, and less wasted transit time.`,
    ({ townName, repType }) => `Too slow on a time-critical ${repType} call. Hesitation and inefficient quadrant coverage cost us the survival window—${townName} needs a commander who stays ahead of the timer.`,
    ({ townName, location }) => `Unacceptable turnaround at ${location}. The survival clock does not wait for guesswork; tighten your search grid priorities immediately or oversight will step in.`,
    ({ townName }) => `Another missed survival window puts serious pressure on my desk. County leadership funds ${townName} SAR for rapid results, not late arrivals.`
  ],
  extraction_expired: [
    ({ townName, location }) => `Your crew found the subject at ${location}, which makes losing them on the carry out even harder to swallow. Commit a Litter Team, pack Trauma Med Kits, and manage carrier stamina before tackling the return route in ${townName}.`,
    ({ townName, repType }) => `Search is only half the mission on a ${repType} call. We located the patient and still lost the Extraction Window—${townName} needs faster evac coordination and better gear support off the mountain.`,
    ({ townName, location }) => `They had eyes on the patient at ${location}, yet we could not get them to Trailhead EMS in time. Use multi-searcher carry teams and Trail/ATV routes to shave minutes when every second counts in ${townName}.`,
    ({ townName }) => `Locating a patient without completing the rescue leaves the mission unfinished. County leadership expects ${townName} SAR to plan both the search and the extraction.`
  ],
  crew_sidelined: [
    ({ townName, location, injuredRtbCount = 0, pulledOutRtbCount = 0, extractionLosses = 0 }) => extractionLosses > 0
      ? `Our team located the subject at ${location}, but injuries and pull-outs collapsed the carry line before reaching Trailhead EMS. Protect your carriers with Litter Teams, capability, and gear before deploying ${townName} crews again.`
      : injuredRtbCount === 0 && pulledOutRtbCount > 0
        ? `Every single responder at ${location} pulled themselves off the line before the search finished. ${townName} SAR needs real crew commitment and command authority—use your Influence or build a steadier roster.`
        : injuredRtbCount > 0 && pulledOutRtbCount > 0
          ? `Between field injuries and early crew pull-outs at ${location}, your entire line collapsed before the subject was found. Audit your crew capability, gear, and command readiness before deploying ${townName} personnel again.`
          : `Sending every responder at ${location} into hazards until the whole roster is sidelined is a command failure. Audit your crew capability ratings and risk exposure before deploying ${townName} personnel again.`,
    ({ townName, repType, injuredRtbCount = 0, pulledOutRtbCount = 0 }) => injuredRtbCount === 0 && pulledOutRtbCount > 0
      ? `I am looking at an empty field line from that ${repType} call because every volunteer bailed early. County leadership expects ${townName} responders to stay on task when lives are on the line.`
      : `I am looking at an empty field line and a full incident report from that ${repType} call. High-risk terrain demands proper gear, Fire support, or seasoned specialists—not reckless assignments.`,
    ({ townName, injuredRtbCount = 0, pulledOutRtbCount = 0 }) => injuredRtbCount === 0 && pulledOutRtbCount > 0
      ? `Zero patients recovered because your entire ${townName} team walked off the search grid. Tighten crew reliability and keep your command voice strong when calls go sideways.`
      : `Your volunteers trust you to bring them back in one piece. Burning through the entire ${townName} crew in hazardous quadrants raises serious questions about field safety and readiness.`,
    ({ townName, location, injuredRtbCount = 0, pulledOutRtbCount = 0 }) => injuredRtbCount === 0 && pulledOutRtbCount > 0
      ? `Zero patients recovered and every searcher pulled out of ${location} mid-mission. The Agency cannot fund a unit that abandons an active search.`
      : `Zero patients recovered and every searcher pulled out of ${location}. The Agency cannot tolerate avoidable crew casualties—get your safety protocol under control.`
  ],
  first_failure_grace: [
    ({ townName, location, wasFirstMission }) => wasFirstMission
      ? `That starter call at ${location} got away from us. Because this is your first failed operation, I am holding off on a formal strike or fine—consider this your one-time grace warning. Your SAR Agency Standing took a -1 hit, and future county calls in ${townName} will only get tougher with full strikes and escalating penalties.`
      : `We lost that call at ${location}, Commander. Because this is your first failed mission, I am granting a one-time grace warning—no formal strike, fine, or Influence loss this time. Your SAR Agency Standing still dropped by -1, and any future failure in ${townName} will carry full strikes and penalties.`,
    ({ townName, repType, wasFirstMission }) => wasFirstMission
      ? `Losing an easy opening ${repType} call is a rough start, Commander. I am extending a one-time first-failure grace—no strike on your record yet, only a -1 drop in SAR Agency Standing. Real emergencies in ${townName} get much harder from here, and future failures will trigger full strikes and penalties.`
      : `A failed ${repType} response hurts, but I am holding your strike count at 0/4 under our first-failure grace policy. Take the -1 SAR Agency Standing warning seriously—every failed operation in ${townName} after this one brings formal strikes, fines, and oversight action.`,
    ({ townName, location }) => `Because this is your first failed operation at ${location}, County Oversight is applying a one-time grace warning instead of a formal strike. Your SAR Agency Standing still dropped -1—tighten your dispatch plan before the next call in ${townName}, because full strikes apply from here on out.`
  ],
  termination_standing_zero: [
    ({ commanderName, townName }) => `Effective immediately, the County SAR Oversight Board has revoked the commission of Incident Commander ${commanderName} for ${townName}. Your SAR Agency Standing has fallen to 0/15, leaving the county with zero operational confidence in your command.`,
    ({ commanderName, townName }) => `Order of Removal — ${townName} SAR Unit: With SAR Agency Standing collapsing to 0/15, County Oversight can no longer authorize Incident Commander ${commanderName} to lead emergency field operations. Your contract is terminated effective immediately.`
  ],
  termination_both: [
    ({ commanderName, townName }) => `Effective immediately, the County SAR Oversight Board has permanently revoked the commission of Incident Commander ${commanderName} for ${townName}. Reaching both 4 consecutive mission failures and 0/15 SAR Agency Standing leaves this office no choice but to relieve you of command.`,
    ({ commanderName, townName }) => `Order of Removal — ${townName} SAR Unit: Four consecutive failed operations and a complete collapse to 0/15 SAR Agency Standing have forced the Agency Administrator to terminate Commander ${commanderName}'s appointment effective immediately.`
  ],
  victory: [
    ({ commanderName, townName, difficultyLabel }) => `Commander ${commanderName}, you took a leaking shack with zero funding and built ${townName} into the premier Search & Rescue command in the region. Achieving 15/15 SAR Agency Standing on ${difficultyLabel} earns you the County Board's highest commendation—the mountain is in the best hands it has ever known.`,
    ({ commanderName, townName }) => `Official Commendation — ${townName} SAR Command: Reaching 15/15 SAR Agency Standing is a landmark achievement. Under Incident Commander ${commanderName}'s leadership, families across ${townName} sleep safer knowing your crews will bring them home. The radio is yours for as long as you choose to serve.`,
    ({ commanderName, townName, difficultyLabel }) => `Remarkable work, Commander ${commanderName}. Every rescue, night push, and tough call on the radio brought ${townName} to 15/15 Agency Standing (${difficultyLabel}). County leadership grants you full permanent charter—continue commanding in Endless Mode whenever the dispatch board lights up.`
  ],
  termination: [
    ({ commanderName, townName, outcomeReason }) => outcomeReason === 'crew_sidelined'
      ? `Effective immediately, the County SAR Oversight Board has revoked the commission of Incident Commander ${commanderName} for ${townName}. Four consecutive failed operations—culminating in a complete field safety breakdown—leave this office no choice but to relieve you of command.`
      : `Effective immediately, the County SAR Oversight Board has revoked the commission of Incident Commander ${commanderName} for ${townName}. Four consecutive failed operations—ending in another missed survival window—demonstrate an inability to meet minimum operational standards.`,
    ({ commanderName, townName }) => `Order of Removal — ${townName} SAR Unit: After four consecutive mission failures despite formal warnings, financial oversight penalties, and crew morale breakdowns, Incident Commander ${commanderName} is hereby relieved of duty effective immediately.`,
    ({ commanderName, townName, outcomeReason }) => outcomeReason === 'crew_sidelined'
      ? `This office can no longer put ${townName} volunteers at risk under your leadership. Following a fourth consecutive failure marked by total crew incapacitation, Commander ${commanderName}'s authority over ${townName} SAR is permanently terminated.`
      : `Public trust in ${townName} Search & Rescue has reached a breaking point. Four straight failed calls have forced the Agency Administrator to terminate Commander ${commanderName}'s appointment effective immediately.`
  ]
};

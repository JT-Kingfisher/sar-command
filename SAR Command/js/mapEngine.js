import { CONFIG, BUDDY_TEAM_CONFIG, CARRY_TIERS, LITTER_TEAM_BONUSES, ROW_LETTERS, getFieldGearStats, randInt, pick } from './config.js';
import { state, hasEquipment, getGearLevel } from './state.js';

/* =======================================================
   TERRAIN GENERATION, PATHFINDING & SEARCH CALCULATIONS
   ======================================================= */
/**
 * Generates a connected backcountry terrain grid with continuous trail,
 * raging river, ridgelines, cave pockets, dense timber, and meadow.
 */
export function generateTerrainMap(size, report) {
  const tiles = [];
  const grid = [];
  for (let r = 0; r < size; r++) {
    grid[r] = [];
    for (let c = 0; c < size; c++) {
      const coord = `${ROW_LETTERS[r]}${c + 1}`;
      const tile = {
        id: coord,
        row: r,
        col: c,
        terrain: 'meadow',
        trailDirs: { n: false, s: false, e: false, w: false },
        riverDirs: { n: false, s: false, e: false, w: false },
        ridgeDirs: { n: false, s: false, e: false, w: false },
        hasFord: false,
        difficulty: 1,
        risk: 1,
        progress: 0,
        cleared: false,
        hasTarget: false,
        found: false,
        weatherMod: 0
      };
      tiles.push(tile);
      grid[r][c] = tile;
    }
  }

  const inBounds = (r, c) => r >= 0 && r < size && c >= 0 && c < size;
  const linkDirs = (a, b, key) => {
    if (b.row < a.row) { a[key].n = true; b[key].s = true; }
    else if (b.row > a.row) { a[key].s = true; b[key].n = true; }
    else if (b.col > a.col) { a[key].e = true; b[key].w = true; }
    else if (b.col < a.col) { a[key].w = true; b[key].e = true; }
  };

  // 1. Continuous trail entering from bottom-center Trailhead
  let tr = size - 1;
  let tc = Math.floor((size - 1) / 2);
  const startTile = grid[tr][tc];
  startTile.terrain = 'trail';
  startTile.trailDirs.s = true;
  if (size % 2 === 0 && tc + 1 < size) {
    grid[tr][tc + 1].trailDirs.s = true;
    grid[tr][tc + 1].terrain = 'trail';
    linkDirs(startTile, grid[tr][tc + 1], 'trailDirs');
  }

  const trailVisited = new Set([startTile.id]);
  const trailSteps = size + 1;
  for (let step = 0; step < trailSteps; step++) {
    const candidates = [];
    if (inBounds(tr - 1, tc) && !trailVisited.has(grid[tr - 1][tc].id)) {
      candidates.push([tr - 1, tc], [tr - 1, tc]);
    }
    if (inBounds(tr, tc - 1) && !trailVisited.has(grid[tr][tc - 1].id)) {
      candidates.push([tr, tc - 1]);
    }
    if (inBounds(tr, tc + 1) && !trailVisited.has(grid[tr][tc + 1].id)) {
      candidates.push([tr, tc + 1]);
    }
    if (candidates.length === 0) break;
    const [nr, nc] = pick(candidates);
    linkDirs(grid[tr][tc], grid[nr][nc], 'trailDirs');
    grid[nr][nc].terrain = 'trail';
    trailVisited.add(grid[nr][nc].id);
    tr = nr;
    tc = nc;
  }

  // 2. Continuous raging river cutting across the upper/mid map
  let rr = randInt(0, Math.max(1, size - 2));
  let rc = 0;
  const riverPath = [grid[rr][rc]];
  grid[rr][rc].riverDirs.w = true;
  while (rc < size - 1) {
    const moveVertical = Math.random() < 0.35;
    let nr = rr;
    let nc = rc;
    if (moveVertical) {
      const dr = Math.random() < 0.5 ? -1 : 1;
      if (inBounds(rr + dr, rc) && !riverPath.includes(grid[rr + dr][rc])) {
        nr = rr + dr;
      } else {
        nc = rc + 1;
      }
    } else {
      nc = rc + 1;
    }
    const prev = grid[rr][rc];
    const next = grid[nr][nc];
    linkDirs(prev, next, 'riverDirs');
    riverPath.push(next);
    rr = nr;
    rc = nc;
  }
  grid[rr][rc].riverDirs.e = true;
  riverPath.forEach((t) => {
    if (t.terrain === 'trail') t.hasFord = true;
    t.terrain = 'river';
  });

  // 3. Connected steep ridgeline (2-4 tiles)
  const freeTiles = () => tiles.filter((t) => t.terrain === 'meadow');
  const ridgeCandidates = freeTiles().filter((t) => t.row <= size - 2);
  const ridgeTiles = [];
  if (ridgeCandidates.length > 0) {
    let cur = pick(ridgeCandidates);
    cur.terrain = 'ridge';
    ridgeTiles.push(cur);
    const ridgeLen = randInt(2, Math.min(4, size));
    for (let i = 1; i < ridgeLen; i++) {
      const nbrs = [
        [cur.row - 1, cur.col], [cur.row + 1, cur.col],
        [cur.row, cur.col - 1], [cur.row, cur.col + 1]
      ]
        .filter(([r, c]) => inBounds(r, c) && grid[r][c].terrain === 'meadow')
        .map(([r, c]) => grid[r][c]);
      if (nbrs.length === 0) break;
      const nxt = pick(nbrs);
      nxt.terrain = 'ridge';
      ridgeTiles.push(nxt);
      cur = nxt;
    }
  }

  // 4. Cave/Cliff pocket adjacent to a ridge tile
  const caveSpotCandidates = [];
  ridgeTiles.forEach((rt) => {
    [
      [rt.row - 1, rt.col], [rt.row + 1, rt.col],
      [rt.row, rt.col - 1], [rt.row, rt.col + 1]
    ].forEach(([r, c]) => {
      if (inBounds(r, c) && grid[r][c].terrain === 'meadow') {
        caveSpotCandidates.push(grid[r][c]);
      }
    });
  });
  if (caveSpotCandidates.length > 0) {
    pick(caveSpotCandidates).terrain = 'cave';
  }

  tiles.forEach((t) => {
    if (t.terrain !== 'ridge' && t.terrain !== 'cave') return;
    [
      [t.row - 1, t.col, 'n'], [t.row + 1, t.col, 's'],
      [t.row, t.col - 1, 'w'], [t.row, t.col + 1, 'e']
    ].forEach(([r, c, dir]) => {
      if (inBounds(r, c) && (grid[r][c].terrain === 'ridge' || grid[r][c].terrain === 'cave')) {
        t.ridgeDirs[dir] = true;
      }
    });
  });

  // 5. Dense timber clusters
  const timberTarget = randInt(3, Math.max(4, Math.floor(tiles.length * 0.3)));
  const timberPool = freeTiles();
  if (timberPool.length > 0) {
    let seed = pick(timberPool);
    seed.terrain = 'timber';
    const cluster = [seed];
    for (let i = 1; i < timberTarget; i++) {
      const frontier = [];
      cluster.forEach((ct) => {
        [
          [ct.row - 1, ct.col], [ct.row + 1, ct.col],
          [ct.row, ct.col - 1], [ct.row, ct.col + 1]
        ].forEach(([r, c]) => {
          if (inBounds(r, c) && grid[r][c].terrain === 'meadow') {
            frontier.push(grid[r][c]);
          }
        });
      });
      const nextTimber = frontier.length > 0 ? pick(frontier) : (freeTiles().length > 0 ? pick(freeTiles()) : null);
      if (!nextTimber) break;
      nextTimber.terrain = 'timber';
      cluster.push(nextTimber);
    }
  }

  // 6. Derive Difficulty (D: 1-5) and Risk (R: 1-5) from terrain + mission urgency
  const urgencyBump = report.urgency === 'high' ? 1 : 0;
  const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
  const terrainStats = {
    trail:  { d: [1, 2], r: [1, 1] },
    meadow: { d: [1, 2], r: [1, 2] },
    timber: { d: [2, 4], r: [2, 3] },
    river:  { d: [3, 4], r: [3, 5] },
    ridge:  { d: [3, 5], r: [3, 5] },
    cave:   { d: [4, 5], r: [4, 5] }
  };

  tiles.forEach((t) => {
    if (report.isTutorial && Array.isArray(report.diffRange) && Array.isArray(report.riskRange)) {
      t.difficulty = randInt(report.diffRange[0], report.diffRange[1]);
      t.risk = randInt(report.riskRange[0], report.riskRange[1]);
      return;
    }
    const base = terrainStats[t.terrain] || terrainStats.meadow;
    const dMin = clamp(base.d[0] + (t.terrain === 'trail' ? 0 : urgencyBump), 1, 5);
    const dMax = clamp(base.d[1] + urgencyBump, dMin, 5);
    const rMin = clamp(base.r[0] + (t.terrain === 'trail' ? 0 : urgencyBump), 1, 5);
    const rMax = clamp(base.r[1] + urgencyBump, rMin, 5);
    t.difficulty = randInt(dMin, dMax);
    t.risk = randInt(rMin, rMax);
    if (t.hasFord) t.risk = Math.max(2, t.risk - 1);
  });

  // Place missing subject(s) in distinct random tiles
  const reportPatients = Array.isArray(report.patients) && report.patients.length > 0
    ? report.patients
    : [{ id: 'pat-1', name: report.victimName, severity: report.severity }];
  const availableTargetTiles = [...tiles];
  reportPatients.forEach((pat) => {
    if (availableTargetTiles.length === 0) return;
    const idx = Math.floor(Math.random() * availableTargetTiles.length);
    const chosen = availableTargetTiles.splice(idx, 1)[0];
    chosen.hasTarget = true;
    chosen.patientId = pat.id;
  });

  return tiles;
}

/**
 * Returns the live paired Buddy Team partner for a searcher (verifying symmetry
 * and that neither partner is sidelined RTB), or null if solo.
 */
export function getBuddyPartner(vol) {
  if (!vol || !vol.buddyPartnerId || vol.status === 'injured') return null;
  const roster = state.commanderState?.roster || [];
  const partner = roster.find(
    (v) => v && v.id === vol.buddyPartnerId && v.id !== vol.id && v.status !== 'injured'
  );
  if (!partner || partner.buddyPartnerId !== vol.id) return null;
  return partner;
}

/**
 * Returns true iff the searcher is currently paired with an active non-injured partner.
 */
export function isBuddyPaired(vol) {
  return Boolean(getBuddyPartner(vol));
}

/**
 * Returns [lead, partner] in deterministic canonical ID order when paired, or [vol] when solo.
 */
export function getBuddyPairMembers(vol) {
  if (!vol) return [];
  const partner = getBuddyPartner(vol);
  if (!partner) return [vol];
  return String(vol.id).localeCompare(String(partner.id)) <= 0 ? [vol, partner] : [partner, vol];
}

/**
 * Returns true for solo searchers and for the canonical first member of a paired Buddy Team,
 * ensuring simulation ticks process movement, search, clues, and risk rolls strictly once per unit.
 */
export function isBuddyLead(vol) {
  if (!vol) return false;
  const partner = getBuddyPartner(vol);
  if (!partner) return true;
  return String(vol.id).localeCompare(String(partner.id)) <= 0;
}

/**
 * Returns a clean display name for a solo searcher or paired Buddy Team ("NameA & NameB").
 */
export function getBuddyTeamLabel(vol) {
  if (!vol) return '';
  const members = getBuddyPairMembers(vol);
  return members.length > 1 ? `${members[0].name} & ${members[1].name}` : vol.name;
}

/**
 * Computes exact averaged (A + B) / 2 effective stats and worst-partner stamina flags
 * for a 2-person Buddy Team (shared single source of truth across math, TH Duty, and Team Pill UI).
 */
export function getBuddyTeamEffectiveStats(memberA, memberB = null) {
  const pair = memberB ? [memberA, memberB].filter(Boolean) : getBuddyPairMembers(memberA);
  const a = pair[0];
  const b = pair[1] || a;
  if (!a) {
    return {
      travelSpeed: 2,
      searchSpeed: 2,
      capability: 1,
      currentStamina: 4,
      maxStamina: 4,
      minCurrentStamina: 4,
      hasExhaustedMember: false,
      hasFatiguedMember: false,
      hasLowStaminaMember: false,
      hasInjuredMember: false,
      combinedRating: 7
    };
  }

  const effA = getEffectiveVolunteerStats(a);
  const effB = getEffectiveVolunteerStats(b);
  const maxA = Number.isFinite(Number(a.maxStamina)) ? Number(a.maxStamina) : 4;
  const maxB = Number.isFinite(Number(b.maxStamina)) ? Number(b.maxStamina) : 4;
  const stmA = Number.isFinite(Number(a.currentStamina)) ? Number(a.currentStamina) : maxA;
  const stmB = Number.isFinite(Number(b.currentStamina)) ? Number(b.currentStamina) : maxB;

  const travelSpeed = (effA.travelSpeed + effB.travelSpeed) / 2;
  const searchSpeed = (effA.searchSpeed + effB.searchSpeed) / 2;
  const capability = (effA.capability + effB.capability) / 2;
  const currentStamina = (stmA + stmB) / 2;
  const maxStamina = (maxA + maxB) / 2;
  const minCurrentStamina = Math.min(stmA, stmB);
  const hasExhaustedMember = minCurrentStamina <= 0;
  const hasFatiguedMember = !hasExhaustedMember && minCurrentStamina <= (CONFIG.STAMINA_FATIGUED_THRESHOLD ?? 1.0);
  const hasLowStaminaMember = minCurrentStamina <= (CONFIG.STAMINA_LOW_THRESHOLD ?? 1.5);
  const hasInjuredMember = Boolean(a.injuredInField || b.injuredInField);
  const combinedRating = travelSpeed + searchSpeed + capability + (maxStamina * 0.5);

  return {
    travelSpeed,
    searchSpeed,
    capability,
    currentStamina,
    maxStamina,
    minCurrentStamina,
    hasExhaustedMember,
    hasFatiguedMember,
    hasLowStaminaMember,
    hasInjuredMember,
    combinedRating
  };
}

/**
 * Returns a volunteer's effective stats for the active mission, applying any
 * temporary in-field injury penalties clamped to a minimum of 1.
 */
export function getEffectiveVolunteerStats(volunteer) {
  const base = volunteer?.stats || {};
  const pen = volunteer?.tempPenalties || {};
  return {
    travelSpeed: Math.max(1, (base.travelSpeed ?? 2) - (pen.travelSpeed || 0)),
    searchSpeed: Math.max(1, (base.searchSpeed ?? 2) - (pen.searchSpeed || 0)),
    capability: Math.max(1, (base.capability ?? 1) - (pen.capability || 0))
  };
}

/**
 * Returns fatigue/exhaustion multipliers based on a volunteer's currentStamina.
 * - Fresh (> 1.0): no penalty
 * - Fatigued (<= 1.0): +10% travel time, -20% search speed, +10% risk
 * - Exhausted (<= 0):  +35% travel time, -50% search speed, +25% risk
 */
export function getStaminaModifiers(volunteer) {
  const maxStm = Number.isFinite(Number(volunteer?.maxStamina)) ? Number(volunteer.maxStamina) : 4;
  const curStm = Number.isFinite(Number(volunteer?.currentStamina)) ? Number(volunteer.currentStamina) : maxStm;
  if (curStm <= 0) {
    return { state: 'exhausted', travelMult: 1.35, searchMult: 0.50, riskMult: 1.25 };
  }
  if (curStm <= (CONFIG.STAMINA_FATIGUED_THRESHOLD ?? 1.0)) {
    return { state: 'fatigued', travelMult: 1.10, searchMult: 0.80, riskMult: 1.10 };
  }
  return { state: 'fresh', travelMult: 1.0, searchMult: 1.0, riskMult: 1.0 };
}

/**
 * Computes total stamina drained across a multi-tile travel path:
 * ~0.2 per quadrant step (0.1 on trails or ATV-assisted trails/meadows),
 * scaled by 0.80x per searcher when traveling as a paired Buddy Team.
 */
export function computeRouteStaminaCost(waypoints, vol = null) {
  if (!Array.isArray(waypoints) || waypoints.length < 2 || !state.missionState) return 0;
  let total = 0;
  for (let i = 1; i < waypoints.length; i++) {
    const id = waypoints[i];
    if (id === 'TH' || id === 'HQ') continue;
    const tile = state.missionState.tiles.find((t) => t.id === id);
    if (!tile) {
      total += 0.2;
      continue;
    }
    const isEasyStep =
      tile.terrain === 'trail' ||
      ((tile.terrain === 'trail' || tile.terrain === 'meadow') && hasEquipment('trail_atv'));
    total += isEasyStep ? 0.1 : 0.2;
  }
  const stmRed = getActiveSupportEffects().staminaDrainReductionPct || 0;
  const buddyMult = vol && isBuddyPaired(vol) ? (BUDDY_TEAM_CONFIG.staminaDrainMultiplier ?? 0.80) : 1.0;
  return total * (1 - stmRed) * buddyMult;
}

/**
 * Full-quadrant stamina cost (0% -> 100% search), averaging ~0.8 scaled lightly by difficulty/terrain,
 * and scaled by 0.80x per searcher when searching as a paired Buddy Team.
 */
export function getQuadrantSearchStaminaCost(tile, vol = null) {
  if (!tile) return 0.8;
  const byDiff = { 1: 0.65, 2: 0.75, 3: 0.80, 4: 0.90, 5: 1.00 };
  let cost = byDiff[tile.difficulty] ?? 0.80;
  if (tile.terrain === 'ridge' || tile.terrain === 'cave') {
    cost = Math.min(1.05, cost + 0.08);
  } else if (tile.terrain === 'meadow' || tile.terrain === 'trail') {
    cost = Math.max(0.60, cost - 0.05);
  }
  const stmRed = getActiveSupportEffects().staminaDrainReductionPct || 0;
  const buddyMult = vol && isBuddyPaired(vol) ? (BUDDY_TEAM_CONFIG.staminaDrainMultiplier ?? 0.80) : 1.0;
  return cost * (1 - stmRed) * buddyMult;
}

/**
 * Returns active County Services mission-wide support effects object (safe fallback).
 */
export function getActiveSupportEffects() {
  return state.missionState?.activeSupportEffects || {};
}

/**
 * Returns true if active County Fire risk-reduction support applies to the given quadrant.
 */
function doesFireRiskSupportApply(tile) {
  if (!tile) return false;
  const eff = getActiveSupportEffects();
  if (!(eff.fireRiskReductionPct > 0)) return false;
  const terrains = Array.isArray(eff.fireRiskTerrains) ? eff.fireRiskTerrains : [];
  return terrains.includes(tile.terrain) || (terrains.includes('fire') && isFireMission());
}

/**
 * Returns true when SAR Agency Standing is 8-10, granting a dynamic non-destructive
 * +10% mission performance boost (travel speed, search speed, and risk mitigation).
 */
export function hasHighStandingBonus() {
  const standing = state.commanderState?.agencyStanding ?? (CONFIG.AGENCY_STANDING_START ?? 3);
  return standing >= (CONFIG.AGENCY_STANDING_STAT_BONUS_MIN ?? 8);
}

/**
 * Returns true when the active mission is a Night Operation.
 */
export function isNightMission() {
  return Boolean(state.missionState?.isNight);
}

function isFireMission(report = state.missionState?.report) {
  return Boolean(
    report?.type &&
    (report.type.includes('Fire') || report.type.includes('Wildfire'))
  );
}

/**
 * Effective transit minutes adjusted by volunteer Travel Speed (1-5), Stamina fatigue,
 * High SAR Agency Standing (8-15: -10% travel time), and Buddy Team (+15% travel speed / 0.85x time).
 */
export function getEffectiveTransitMinutes(volunteer, baseMinutes) {
  if (baseMinutes <= 0) return 0;
  const members = getBuddyPairMembers(volunteer);
  const paired = members.length > 1;
  const travelSpeed = paired
    ? getBuddyTeamEffectiveStats(members[0], members[1]).travelSpeed
    : getEffectiveVolunteerStats(volunteer).travelSpeed;
  const mult = Math.max(0.55, 1 - (travelSpeed - 2) * 0.14);
  const stmMult = paired
    ? Math.max(getStaminaModifiers(members[0]).travelMult, getStaminaModifiers(members[1]).travelMult)
    : getStaminaModifiers(volunteer).travelMult;
  const standingMult = hasHighStandingBonus() ? 0.90 : 1.0;
  const buddyMult = paired ? (BUDDY_TEAM_CONFIG.travelTimeMultiplier ?? 0.85) : 1.0;
  return Math.max(5, Math.round(baseMinutes * mult * stmMult * standingMult * buddyMult));
}

/**
 * Raw base terrain movement step cost (minutes) before gear, carry, weather, or night modifiers.
 */
export function getBaseTerrainStepMinutes(tile) {
  if (!tile) return 45;
  switch (tile.terrain) {
    case 'trail':  return 24;
    case 'meadow': return 42;
    case 'timber': return 60;
    case 'river':  return tile.hasFord ? 36 : 84;
    case 'ridge':  return 92;
    case 'cave':   return 100;
    default:       return 45;
  }
}

/**
 * Base movement step cost (minutes) to enter a quadrant, modified by owned gear/vehicles and weather.
 */
export function getTerrainStepCostMinutes(tile) {
  if (!tile) return 45;
  let mins = getBaseTerrainStepMinutes(tile);
  if ((tile.terrain === 'trail' || tile.terrain === 'meadow') && hasEquipment('trail_atv')) {
    mins *= 0.65;
  }
  if (tile.terrain === 'ridge' || tile.terrain === 'cave') {
    const climbStats = getFieldGearStats('climbing_rig', getGearLevel('climbing_rig'));
    if (climbStats.travelReduction > 0) {
      mins *= (1 - climbStats.travelReduction);
    }
  }
  const supEff = getActiveSupportEffects();
  if (tile.terrain !== 'trail' && supEff.offTrailTravelReductionPct > 0) {
    mins *= (1 - supEff.offTrailTravelReductionPct);
  }
  const wxTravelMult = state.missionState?.currentWeather?.travelMult ?? 1.0;
  const hlStats = getFieldGearStats('headlamps', getGearLevel('headlamps'));
  const nightTravelMult = isNightMission() ? (1 + hlStats.nightTravelPenalty) : 1.0;
  return mins * wxTravelMult * nightTravelMult;
}

/**
 * Step cost (minutes) while carrying/escorting a patient across a quadrant.
 * Applies Carry Tier slowdown, level-scaled Climbing Rig mitigation on Ridge/Cave, EMS T3 carry mitigation,
 * Fire T2 off-trail reduction, ATV -25% on Trail/Meadow, weather, and Night Ops darkness penalty.
 */
export function getExtractionStepCostMinutes(tile, carryTier = 'assisted') {
  if (!tile) return 55;
  const tier = CARRY_TIERS[carryTier] || CARRY_TIERS.assisted;
  const supEff = getActiveSupportEffects();
  let mins = getBaseTerrainStepMinutes(tile);
  const isRoughClimb = tile.terrain === 'ridge' || tile.terrain === 'cave';
  let carryPenalty = Math.max(0, (tier.travelMult || 1) - 1);
  if (isRoughClimb) {
    const climbStats = getFieldGearStats('climbing_rig', getGearLevel('climbing_rig'));
    carryPenalty *= (1 - climbStats.carryPenaltyMitigation);
    if (supEff.carrySlowdownHalved) carryPenalty *= 0.5;
    mins *= (1 + carryPenalty) * (1 - climbStats.travelReduction);
  } else {
    if (supEff.carrySlowdownHalved) carryPenalty *= 0.5;
    mins *= (1 + carryPenalty);
  }
  if ((tile.terrain === 'trail' || tile.terrain === 'meadow') && hasEquipment('trail_atv')) {
    mins *= 0.75;
  }
  if (tile.terrain !== 'trail' && supEff.offTrailTravelReductionPct > 0) {
    mins *= (1 - supEff.offTrailTravelReductionPct);
  }
  const wxTravelMult = state.missionState?.currentWeather?.travelMult ?? 1.0;
  const hlStats = getFieldGearStats('headlamps', getGearLevel('headlamps'));
  const nightTravelMult = isNightMission() ? (1 + hlStats.nightTravelPenalty) : 1.0;
  return mins * wxTravelMult * nightTravelMult;
}

/**
 * Search progress gained per minute (% of 100), modified by Search Speed, gear/vehicles, Police K-9 support,
 * weather, Stamina fatigue, High Standing, Night Operation darkness, and Buddy Team (+30% search speed).
 */
export function getSearchGainPerMinute(volunteer, tile) {
  const baseHourlyMap = { 1: 100, 2: 68, 3: 52, 4: 42, 5: 34 };
  const basePerHour = baseHourlyMap[tile.difficulty] || 42;
  const members = getBuddyPairMembers(volunteer);
  const paired = members.length > 1;
  const searchSpeed = paired
    ? getBuddyTeamEffectiveStats(members[0], members[1]).searchSpeed
    : getEffectiveVolunteerStats(volunteer).searchSpeed;
  let mult = 1 + (searchSpeed - 2) * 0.18;
  const vhfStats = getFieldGearStats('vhf_radios', getGearLevel('vhf_radios'));
  if (vhfStats.searchBonus > 0) mult *= (1 + vhfStats.searchBonus);
  if ((tile.terrain === 'timber' || tile.terrain === 'ridge') && hasEquipment('thermal_drone')) {
    mult *= 1.35;
  }
  const supSearchBonus = getActiveSupportEffects().searchSpeedBonusPct || 0;
  if (supSearchBonus > 0) {
    mult *= (1 + supSearchBonus);
  }
  const wxSearchMult = state.missionState?.currentWeather?.searchMult ?? 1.0;
  const stmSearchMult = paired
    ? Math.min(getStaminaModifiers(members[0]).searchMult, getStaminaModifiers(members[1]).searchMult)
    : getStaminaModifiers(volunteer).searchMult;
  const standingSearchMult = hasHighStandingBonus() ? 1.10 : 1.0;
  const hlStats = getFieldGearStats('headlamps', getGearLevel('headlamps'));
  const nightSearchMult = isNightMission() ? (1 - hlStats.nightSearchPenalty) : 1.0;
  const buddyMult = paired ? (BUDDY_TEAM_CONFIG.searchSpeedMultiplier ?? 1.30) : 1.0;
  mult *= wxSearchMult * stmSearchMult * standingSearchMult * nightSearchMult * buddyMult;
  return (basePerHour * mult) / 60;
}

/**
 * Effective hourly injury probability, modified by Capability, gear, County Fire support, weather,
 * Stamina fatigue, High Standing, Night Operation darkness, and Buddy Team R1-R5 risk ceiling caps
 * (5% / 10% / 14% / 18% / 20%) with a "never worse than solo" 0.75x rule.
 */
export function getEffectiveHourlyRisk(volunteer, tile) {
  const riskChanceMap = { 1: 0.02, 2: 0.06, 3: 0.12, 4: 0.20, 5: 0.28 };
  const baseChance = riskChanceMap[tile.risk] || 0.05;
  const members = getBuddyPairMembers(volunteer);
  const paired = members.length > 1;
  const cap = paired
    ? getBuddyTeamEffectiveStats(members[0], members[1]).capability
    : getEffectiveVolunteerStats(volunteer).capability;
  let eff = baseChance * Math.max(0.25, 1 - (cap - 1) * 0.15);
  const medStats = getFieldGearStats('trauma_med_kits', getGearLevel('trauma_med_kits'));
  if (medStats.riskReduction > 0) eff *= (1 - medStats.riskReduction);
  if (tile.terrain === 'ridge' || tile.terrain === 'cave') {
    const climbStats = getFieldGearStats('climbing_rig', getGearLevel('climbing_rig'));
    if (climbStats.riskReduction > 0) {
      eff *= (1 - climbStats.riskReduction);
    }
  }
  if (doesFireRiskSupportApply(tile)) {
    eff *= (1 - (getActiveSupportEffects().fireRiskReductionPct || 0));
  }
  const wxRiskMult = state.missionState?.currentWeather?.riskMult ?? 1.0;
  const stmRiskMult = paired
    ? Math.max(getStaminaModifiers(members[0]).riskMult, getStaminaModifiers(members[1]).riskMult)
    : getStaminaModifiers(volunteer).riskMult;
  const standingRiskMult = hasHighStandingBonus() ? 0.90 : 1.0;
  const hlStats = getFieldGearStats('headlamps', getGearLevel('headlamps'));
  const nightRiskMult = isNightMission() ? (1 + hlStats.nightRiskPenalty) : 1.0;
  eff *= wxRiskMult * stmRiskMult * standingRiskMult * nightRiskMult;

  if (paired) {
    const rTier = Math.max(1, Math.min(5, Math.round(tile.risk || 1)));
    const tierCap = BUDDY_TEAM_CONFIG.riskCapsByRating?.[rTier] ?? 0.20;
    const soloMult = BUDDY_TEAM_CONFIG.soloRiskReductionMultiplier ?? 0.75;
    const teamRisk = Math.max(0.01, Math.min(eff * soloMult, tierCap));
    return teamRisk;
  }

  return Math.max(0.005, eff);
}

/**
 * Dijkstra shortest path from a volunteer's current location ('TH' or quadrant ID)
 * to a target quadrant ID, favoring trails/roads and owned vehicle bonuses.
 */
export function findShortestPath(startLoc, targetTileId) {
  if (startLoc === targetTileId) {
    return { waypoints: [targetTileId], rawMinutes: 0 };
  }

  const size = state.missionState.gridSize;
  const tileById = new Map(state.missionState.tiles.map((t) => [t.id, t]));
  const dist = new Map();
  const prev = new Map();
  const unvisited = new Set(['TH', ...state.missionState.tiles.map((t) => t.id)]);

  unvisited.forEach((node) => dist.set(node, Infinity));
  dist.set(startLoc, 0);

  const thEntryIds = size % 2 === 0
    ? [`${ROW_LETTERS[size - 1]}${size / 2}`, `${ROW_LETTERS[size - 1]}${size / 2 + 1}`]
    : [`${ROW_LETTERS[size - 1]}${Math.ceil(size / 2)}`];

  const getNeighbors = (nodeId) => {
    if (nodeId === 'TH') {
      return thEntryIds.map((id) => ({
        id,
        cost: getTerrainStepCostMinutes(tileById.get(id)) * 0.65
      }));
    }
    const t = tileById.get(nodeId);
    if (!t) return [];
    const out = [];
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    dirs.forEach(([dr, dc]) => {
      const nr = t.row + dr;
      const nc = t.col + dc;
      if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
        const nid = `${ROW_LETTERS[nr]}${nc + 1}`;
        out.push({ id: nid, cost: getTerrainStepCostMinutes(tileById.get(nid)) });
      }
    });
    if (targetTileId === 'TH' && thEntryIds.includes(nodeId)) {
      out.push({ id: 'TH', cost: getTerrainStepCostMinutes(t) * 0.65 });
    }
    return out;
  };

  while (unvisited.size > 0) {
    let curr = null;
    let best = Infinity;
    unvisited.forEach((n) => {
      const d = dist.get(n);
      if (d < best) {
        best = d;
        curr = n;
      }
    });
    if (curr === null || best === Infinity) break;
    unvisited.delete(curr);
    if (curr === targetTileId) break;

    getNeighbors(curr).forEach(({ id, cost }) => {
      if (!unvisited.has(id)) return;
      const alt = best + cost;
      if (alt < dist.get(id)) {
        dist.set(id, alt);
        prev.set(id, curr);
      }
    });
  }

  const waypoints = [];
  let step = targetTileId;
  while (step) {
    waypoints.unshift(step);
    step = prev.get(step);
  }
  return {
    waypoints: waypoints.length > 0 ? waypoints : [startLoc, targetTileId],
    rawMinutes: dist.get(targetTileId) ?? 30
  };
}

/**
 * Builds the Assignment Preview data object for a volunteer and target quadrant,
 * including active gear/vehicle and County Support bonuses.
 */
export function buildAssignmentPreview(vol, tileId) {
  const tile = state.missionState.tiles.find((t) => t.id === tileId);
  const startLoc = vol.location || 'TH';
  const { waypoints, rawMinutes } = findShortestPath(startLoc, tileId);
  const travelMinutes = rawMinutes > 0 ? getEffectiveTransitMinutes(vol, rawMinutes) : 0;

  const members = getBuddyPairMembers(vol);
  const paired = members.length > 1;
  const moveOnly = Boolean(tile.cleared);
  const gainPerMin = getSearchGainPerMinute(vol, tile);
  const remainingPct = Math.max(1, 100 - tile.progress);
  const searchMinutes = moveOnly ? 0 : Math.max(1, Math.ceil(remainingPct / gainPerMin));
  const staminaCost = Number(computeRouteStaminaCost(waypoints, vol).toFixed(2));

  const effChance = getEffectiveHourlyRisk(vol, tile);
  let riskLabel = 'Low';
  let riskColor = 'text-emerald-400';
  if (paired) {
    const pct = Math.max(1, Math.round(effChance * 100));
    riskLabel = pct <= 7 ? `Low (${pct}%)` : pct <= 14 ? `Medium (${pct}%)` : `Capped (${pct}%)`;
    riskColor = pct <= 7 ? 'text-emerald-400' : pct <= 14 ? 'text-cyan-300' : 'text-amber-300';
  } else if (effChance >= 0.15) {
    riskLabel = 'High';
    riskColor = 'text-rose-400';
  } else if (effChance >= 0.07) {
    riskLabel = 'Medium';
    riskColor = 'text-amber-300';
  }

  const activeBonuses = [];
  if (paired) {
    activeBonuses.push('Buddy Team (+15% TRV • +30% SRC • Risk Cap 5–20%)');
  }
  const pathTiles = waypoints
    .map((wp) => state.missionState.tiles.find((t) => t.id === wp))
    .filter(Boolean);
  if (hasEquipment('trail_atv') && pathTiles.some((t) => t.terrain === 'trail' || t.terrain === 'meadow')) {
    activeBonuses.push('ATV -35% Travel');
  }
  const climbLvl = getGearLevel('climbing_rig');
  if (climbLvl >= 1 && (tile.terrain === 'ridge' || tile.terrain === 'cave' || pathTiles.some((t) => t.terrain === 'ridge' || t.terrain === 'cave'))) {
    const cs = getFieldGearStats('climbing_rig', climbLvl);
    activeBonuses.push(`Climbing Rig Lv.${climbLvl} (-${Math.round(cs.riskReduction * 100)}% Risk, -${Math.round(cs.travelReduction * 100)}% Travel)`);
  }
  const vhfLvl = getGearLevel('vhf_radios');
  if (vhfLvl >= 1) {
    const vs = getFieldGearStats('vhf_radios', vhfLvl);
    activeBonuses.push(`VHF Lv.${vhfLvl} (+${Math.round(vs.searchBonus * 100)}% Search)`);
  }
  if (hasEquipment('thermal_drone') && (tile.terrain === 'timber' || tile.terrain === 'ridge')) {
    activeBonuses.push('Drone +35% Search');
  }
  const medLvl = getGearLevel('trauma_med_kits');
  if (medLvl >= 1) {
    const ms = getFieldGearStats('trauma_med_kits', medLvl);
    activeBonuses.push(`Med Kits Lv.${medLvl} (-${Math.round(ms.riskReduction * 100)}% Risk)`);
  }
  const supEff = getActiveSupportEffects();
  if (supEff.searchSpeedBonusPct > 0) {
    activeBonuses.push(`K-9 Unit (+${Math.round(supEff.searchSpeedBonusPct * 100)}% Search)`);
  }
  if (doesFireRiskSupportApply(tile)) {
    activeBonuses.push(`Fire Support (-${Math.round(supEff.fireRiskReductionPct * 100)}% Risk)`);
  }
  if (supEff.offTrailTravelReductionPct > 0 && pathTiles.some((t) => t.terrain !== 'trail')) {
    activeBonuses.push(`Fire Support (-${Math.round(supEff.offTrailTravelReductionPct * 100)}% Off-Trail)`);
  }
  if (supEff.staminaDrainReductionPct > 0) {
    activeBonuses.push(`Fire Support (-${Math.round(supEff.staminaDrainReductionPct * 100)}% STM Drain)`);
  }
  if (hasHighStandingBonus()) {
    activeBonuses.push('Standing 8+: +10% Stats');
  }
  if (isNightMission()) {
    const hlLvl = getGearLevel('headlamps');
    const hs = getFieldGearStats('headlamps', hlLvl);
    const sPct = Math.round(hs.nightSearchPenalty * 100);
    const rPct = Math.round(hs.nightRiskPenalty * 100);
    const tPct = Math.round(hs.nightTravelPenalty * 100);
    const tStr = tPct > 0 ? `, +${tPct}% Travel` : '';
    activeBonuses.push(`🌙 Night Ops (-${sPct}% Search, +${rPct}% Risk${tStr})`);
    if (hlLvl >= 1) {
      activeBonuses.push(`🔦 Headlamps Lv.${hlLvl}`);
    }
  }

  const stmStates = members.map((m) => getStaminaModifiers(m).state);
  if (stmStates.includes('exhausted')) {
    activeBonuses.push('Exhausted (-50% Search, +25% Risk)');
  } else if (stmStates.includes('fatigued')) {
    activeBonuses.push('Fatigued (-20% Search, +10% Risk)');
  }

  return {
    volunteerId: vol.id,
    volunteerName: getBuddyTeamLabel(vol),
    isBuddyTeam: paired,
    tileId,
    moveOnly,
    waypoints,
    travelMinutes,
    searchMinutes,
    staminaCost,
    riskLabel,
    riskColor,
    activeBonuses
  };
}

/**
 * Builds an Assignment Preview data object for ordering a searcher
 * back to the Trailhead (for a 30m Trailhead Duty Intel check if eligible, else Ready @ TH).
 */
export function buildReturnToTrailheadPreview(vol) {
  const startLoc = vol.location || 'TH';
  const { waypoints, rawMinutes } = findShortestPath(startLoc, 'TH');
  const travelMinutes = rawMinutes > 0 ? getEffectiveTransitMinutes(vol, rawMinutes) : 0;
  const members = getBuddyPairMembers(vol);
  const paired = members.length > 1;
  const memberIds = new Set(members.map((m) => m.id));
  const maxAttempts = CONFIG.TH_DUTY_MAX_ATTEMPTS ?? 2;
  const roster = state.commanderState?.roster || [];
  const inFlightDuty = roster.filter(
    (v) =>
      !memberIds.has(v.id) &&
      isBuddyLead(v) &&
      (v.status === 'th_duty' || (v.status === 'returning_th' && v.returningForThDuty))
  ).length;
  const intelEligible = Boolean(
    members.some((m) => !m.didThIntelDuty) &&
    ((state.missionState?.thDutyAttempts || 0) + inFlightDuty) < maxAttempts &&
    (state.missionState?.intel || 0) < 10
  );

  const activeBonuses = [];
  if (paired) {
    activeBonuses.push('Buddy Team (+15% TRV • +30% SRC • Risk Cap 5–20%)');
  }
  const pathTiles = waypoints
    .map((wp) => state.missionState.tiles.find((t) => t.id === wp))
    .filter(Boolean);
  if (hasEquipment('trail_atv') && pathTiles.some((t) => t.terrain === 'trail' || t.terrain === 'meadow')) {
    activeBonuses.push('ATV -35% Travel');
  }
  const climbLvl = getGearLevel('climbing_rig');
  if (climbLvl >= 1 && pathTiles.some((t) => t.terrain === 'ridge' || t.terrain === 'cave')) {
    activeBonuses.push(`Climbing Rig Lv.${climbLvl}`);
  }
  const supEff = getActiveSupportEffects();
  if (supEff.offTrailTravelReductionPct > 0 && pathTiles.some((t) => t.terrain !== 'trail')) {
    activeBonuses.push(`Fire Support (-${Math.round(supEff.offTrailTravelReductionPct * 100)}% Off-Trail)`);
  }
  if (supEff.staminaDrainReductionPct > 0) {
    activeBonuses.push(`Fire Support (-${Math.round(supEff.staminaDrainReductionPct * 100)}% STM Drain)`);
  }
  if (hasHighStandingBonus()) {
    activeBonuses.push('Standing 8+: +10% Stats');
  }
  if (intelEligible) {
    activeBonuses.push('Trailhead Duty (30m)');
  } else {
    activeBonuses.push('Return to Trailhead (Ready)');
  }

  return {
    isReturnToTh: true,
    volunteerId: vol.id,
    volunteerName: getBuddyTeamLabel(vol),
    isBuddyTeam: paired,
    tileId: 'TH',
    waypoints,
    travelMinutes,
    searchMinutes: intelEligible ? (CONFIG.TH_INTEL_DUTY_MINUTES ?? 30) : 0,
    intelEligible,
    riskLabel: 'Safe',
    riskColor: 'text-emerald-400',
    activeBonuses
  };
}

/**
 * Dijkstra shortest extraction carry path from a quadrant to the Trailhead ('TH'),
 * weighted by carry-tier step costs and ATV / Climbing Rig extraction synergies.
 */
export function findShortestExtractionPath(startTileId, carryTier = 'assisted') {
  if (!state.missionState || startTileId === 'TH') {
    return { waypoints: ['TH'], rawMinutes: 0 };
  }

  const size = state.missionState.gridSize;
  const tileById = new Map(state.missionState.tiles.map((t) => [t.id, t]));
  const dist = new Map();
  const prev = new Map();
  const unvisited = new Set(['TH', ...state.missionState.tiles.map((t) => t.id)]);

  unvisited.forEach((node) => dist.set(node, Infinity));
  dist.set(startTileId, 0);

  const thEntryIds = size % 2 === 0
    ? [`${ROW_LETTERS[size - 1]}${size / 2}`, `${ROW_LETTERS[size - 1]}${size / 2 + 1}`]
    : [`${ROW_LETTERS[size - 1]}${Math.ceil(size / 2)}`];

  const getNeighbors = (nodeId) => {
    if (nodeId === 'TH') return [];
    const t = tileById.get(nodeId);
    if (!t) return [];
    const out = [];
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    dirs.forEach(([dr, dc]) => {
      const nr = t.row + dr;
      const nc = t.col + dc;
      if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
        const nid = `${ROW_LETTERS[nr]}${nc + 1}`;
        out.push({ id: nid, cost: getExtractionStepCostMinutes(tileById.get(nid), carryTier) });
      }
    });
    if (thEntryIds.includes(nodeId)) {
      out.push({ id: 'TH', cost: getExtractionStepCostMinutes(t, carryTier) * 0.65 });
    }
    return out;
  };

  while (unvisited.size > 0) {
    let curr = null;
    let best = Infinity;
    unvisited.forEach((n) => {
      const d = dist.get(n);
      if (d < best) {
        best = d;
        curr = n;
      }
    });
    if (curr === null || best === Infinity) break;
    unvisited.delete(curr);
    if (curr === 'TH') break;

    getNeighbors(curr).forEach(({ id, cost }) => {
      if (!unvisited.has(id)) return;
      const alt = best + cost;
      if (alt < dist.get(id)) {
        dist.set(id, alt);
        prev.set(id, curr);
      }
    });
  }

  const waypoints = [];
  let step = 'TH';
  while (step) {
    waypoints.unshift(step);
    step = prev.get(step);
  }
  return {
    waypoints: waypoints.length > 0 ? waypoints : [startTileId, 'TH'],
    rawMinutes: dist.get('TH') ?? 45
  };
}

/**
 * Duration (minutes) for a 1-3 person team to carry a patient one step from fromId to toId.
 */
export function getTeamExtractionStepMinutes(carriers, fromId, toId, carryTier = 'assisted') {
  const tileById = new Map((state.missionState?.tiles || []).map((t) => [t.id, t]));
  const rawStep = toId === 'TH'
    ? getExtractionStepCostMinutes(tileById.get(fromId), carryTier) * 0.65
    : getExtractionStepCostMinutes(tileById.get(toId), carryTier);

  const list = Array.isArray(carriers) && carriers.length > 0 ? carriers : [];
  let avgCarrierMult = 1.0;
  if (list.length > 0) {
    const sumMult = list.reduce((acc, vol) => {
      const trv = getEffectiveVolunteerStats(vol).travelSpeed;
      const speedMult = Math.max(0.55, 1 - (trv - 2) * 0.14);
      const stmMult = getStaminaModifiers(vol).travelMult;
      return acc + speedMult * stmMult;
    }, 0);
    avgCarrierMult = sumMult / list.length;
  }
  const standingMult = hasHighStandingBonus() ? 0.90 : 1.0;
  const teamSize = Math.max(1, Math.min(3, list.length || 1));
  const teamMult = (LITTER_TEAM_BONUSES[teamSize] || LITTER_TEAM_BONUSES[1]).travelMult;
  return Math.max(3, rawStep * avgCarrierMult * standingMult * teamMult);
}

/**
 * Estimates total remaining carry minutes from a team's live step progress all the way to 'TH'.
 */
export function estimateExtractionRemainingMinutes(carriers, route, stepIndex = 0, stepProgress = 0, carryTier = 'assisted') {
  if (!Array.isArray(route) || route.length < 2) return 0;
  let total = 0;
  const start = Math.max(0, Math.min(route.length - 2, stepIndex || 0));
  for (let i = start; i < route.length - 1; i++) {
    const stepMins = getTeamExtractionStepMinutes(carriers, route[i], route[i + 1], carryTier);
    total += i === start ? stepMins * Math.max(0, 1 - (stepProgress || 0)) : stepMins;
  }
  return Math.max(1, Math.ceil(total));
}

/**
 * Computes the mathematically fair Extraction Window when a patient is first located,
 * returning a structured Base + Modifiers = Total breakdown:
 * - baseMinutes: rounded solo carry path + Carry Tier cushion/buffer (BEFORE flat gear/special bonuses)
 * - modifiers: ordered list of signed minute adjustments (Trauma Med Kits Lv.1-4, Easy Starter buffer, etc.)
 * - totalMinutes: Math.max(15, baseMinutes + sum(modifiers.deltaMinutes))
 */
export function computeExtractionWindowMinutes(startTileId, carryTier = 'assisted', isTutorial = false) {
  const tier = CARRY_TIERS[carryTier] || CARRY_TIERS.assisted;
  const { rawMinutes } = findShortestExtractionPath(startTileId, carryTier);
  const soloCarryMinutes = Math.max(10, rawMinutes);

  const rawBase = Math.ceil((soloCarryMinutes * tier.cushionMult + tier.flatBuffer) / 5) * 5;
  const baseMinutes = Math.max(45, rawBase);

  const modifiers = [];
  const medLvl = getGearLevel('trauma_med_kits');
  const medStats = getFieldGearStats('trauma_med_kits', medLvl);
  const medKitBonus = medStats.extractionBonusMinutes || 0;
  if (medKitBonus !== 0) {
    const medLabel = medLvl >= 4
      ? 'Trauma Med Kits (Lv.4 MAX)'
      : `Trauma Med Kits (Lv.${medLvl})`;
    modifiers.push({
      id: 'trauma_med_kits',
      label: medLabel,
      deltaMinutes: medKitBonus
    });
  }

  if (isTutorial) {
    modifiers.push({
      id: 'tutorial_buffer',
      label: 'Starter Mission Buffer',
      deltaMinutes: 45
    });
  }

  const modifierSum = modifiers.reduce((sum, m) => sum + (Number(m.deltaMinutes) || 0), 0);
  const totalMinutes = Math.max(15, baseMinutes + modifierSum);

  return {
    baseMinutes,
    modifiers,
    totalMinutes,
    medKitBonus,
    soloCarryMinutes: Math.max(5, Math.ceil(soloCarryMinutes))
  };
}

/**
 * Per-searcher stamina cost to step across a quadrant while carrying/escorting a patient.
 */
export function getCarryStepStaminaCost(tile, carryTier = 'assisted', teamSize = 1) {
  const isEasyStep =
    tile?.terrain === 'trail' ||
    ((tile?.terrain === 'trail' || tile?.terrain === 'meadow') && hasEquipment('trail_atv'));
  const baseCost = isEasyStep ? 0.1 : 0.2;
  const tier = CARRY_TIERS[carryTier] || CARRY_TIERS.assisted;
  const clampedTeam = Math.max(1, Math.min(3, teamSize || 1));
  const teamBonus = LITTER_TEAM_BONUSES[clampedTeam] || LITTER_TEAM_BONUSES[1];
  const stmRed = getActiveSupportEffects().staminaDrainReductionPct || 0;
  return baseCost * tier.staminaMult * teamBonus.staminaMult * (1 - stmRed);
}

/**
 * Single scaled quadrant-entry risk probability for an extraction team stepping onto enteredTile.
 */
export function getExtractionEntryRisk(carriers, enteredTile, carryTier = 'assisted') {
  if (!enteredTile || !Array.isArray(carriers) || carriers.length === 0) return 0;
  const avgBase = carriers.reduce((acc, v) => acc + getEffectiveHourlyRisk(v, enteredTile) * 0.30, 0) / carriers.length;
  const tier = CARRY_TIERS[carryTier] || CARRY_TIERS.assisted;
  const isRough = enteredTile.terrain === 'ridge' || enteredTile.terrain === 'river' || enteredTile.terrain === 'cave';
  const isClimbTile = enteredTile.terrain === 'ridge' || enteredTile.terrain === 'cave';
  const climbMit = isClimbTile ? getFieldGearStats('climbing_rig', getGearLevel('climbing_rig')).carryPenaltyMitigation : 0;
  const carryRiskMult = 1 + (tier.riskMult - 1) * (1 - climbMit);
  const roughMult = isRough ? (1 + ((tier.roughTerrainRiskMult || 1.0) - 1) * (1 - climbMit)) : 1.0;
  const clampedTeam = Math.max(1, Math.min(3, carriers.length));
  const teamRiskMult = (LITTER_TEAM_BONUSES[clampedTeam] || LITTER_TEAM_BONUSES[1]).riskMult;
  let risk = avgBase * carryRiskMult * roughMult * teamRiskMult;
  if (state.commanderState?.difficulty !== 'hard' && !state.commanderState?.firstMissionDone) {
    risk *= 0.50;
  }
  return Math.min(0.65, risk);
}

/**
 * Builds an Assignment Preview payload for starting or assisting a patient extraction.
 */
export function buildExtractionPreview(vol, patient) {
  if (!vol || !patient || !state.missionState) return null;
  const tier = CARRY_TIERS[patient.carryTier] || CARRY_TIERS.assisted;
  const patTileId = patient.currentTileId || patient.tileId;
  const volLoc = vol.location || 'TH';
  const onSameTile = volLoc === patTileId;
  const extractRoute = findShortestExtractionPath(patTileId, patient.carryTier).waypoints;
  const roster = state.commanderState?.roster || [];

  const pairMembers = getBuddyPairMembers(vol);
  const pairIds = new Set(pairMembers.map((m) => m.id));
  const existingCarriers = (patient.carrierIds || [])
    .map((id) => roster.find((v) => v.id === id))
    .filter(Boolean);
  const readyOnTile = patient.status === 'located' && onSameTile
    ? roster.filter((v) => !pairIds.has(v.id) && v.status === 'ready' && v.location === patTileId)
    : [];

  const isBegin = patient.status === 'located' && onSameTile;
  const projectedTeam = isBegin
    ? [...pairMembers, ...readyOnTile].slice(0, CONFIG.MAX_LITTER_TEAM_SIZE || 3)
    : [...existingCarriers, ...pairMembers].slice(0, CONFIG.MAX_LITTER_TEAM_SIZE || 3);

  const intercept = onSameTile
    ? { waypoints: [patTileId], rawMinutes: 0 }
    : findShortestPath(volLoc, patTileId);
  const travelMinutes = intercept.rawMinutes > 0 ? getEffectiveTransitMinutes(vol, intercept.rawMinutes) : 0;
  const carryMinutes = estimateExtractionRemainingMinutes(
    projectedTeam,
    extractRoute,
    0,
    0,
    patient.carryTier
  );

  const activeBonuses = [tier.label];
  if (projectedTeam.length >= 2) {
    const tb = LITTER_TEAM_BONUSES[projectedTeam.length];
    activeBonuses.push(`${tb.label} (${projectedTeam.length === 2 ? '-25% Time, -30% Risk' : '-40% Time, -50% Risk'})`);
  }
  const routeTiles = extractRoute
    .map((id) => state.missionState.tiles.find((t) => t.id === id))
    .filter(Boolean);
  if (hasEquipment('trail_atv') && routeTiles.some((t) => t.terrain === 'trail' || t.terrain === 'meadow')) {
    activeBonuses.push('ATV -25% Carry');
  }
  const climbLvl = getGearLevel('climbing_rig');
  if (climbLvl >= 1 && routeTiles.some((t) => t.terrain === 'ridge' || t.terrain === 'cave')) {
    const cs = getFieldGearStats('climbing_rig', climbLvl);
    const mitPct = Math.round(cs.carryPenaltyMitigation * 100);
    activeBonuses.push(mitPct >= 100 ? `Climbing Rig Lv.${climbLvl} (No Carry Penalty)` : `Climbing Rig Lv.${climbLvl} (-${mitPct}% Carry Penalty)`);
  }
  const supEff = getActiveSupportEffects();
  if (supEff.carrySlowdownHalved) {
    activeBonuses.push('Flight Medics (-50% Carry Slowdown)');
  }
  if (supEff.offTrailTravelReductionPct > 0 && routeTiles.some((t) => t.terrain !== 'trail')) {
    activeBonuses.push(`Fire Support (-${Math.round(supEff.offTrailTravelReductionPct * 100)}% Off-Trail)`);
  }
  if (supEff.staminaDrainReductionPct > 0) {
    activeBonuses.push(`Fire Support (-${Math.round(supEff.staminaDrainReductionPct * 100)}% STM Drain)`);
  }
  if (hasHighStandingBonus()) {
    activeBonuses.push('Standing 8+: +10% Stats');
  }

  return {
    isExtractionOrder: true,
    extractAction: isBegin ? 'begin' : 'assist',
    patientId: patient.id,
    patientName: patient.name,
    carryTier: patient.carryTier,
    volunteerId: vol.id,
    volunteerName: getBuddyTeamLabel(vol),
    isBuddyTeam: pairMembers.length > 1,
    tileId: patTileId,
    waypoints: intercept.waypoints,
    extractRouteWaypoints: extractRoute,
    travelMinutes,
    carryMinutes,
    searchMinutes: 0,
    projectedTeamSize: projectedTeam.length,
    riskLabel: tier.id === 'litter' ? 'High' : tier.id === 'assisted' ? 'Medium' : 'Low',
    riskColor: tier.id === 'litter' ? 'text-rose-400' : tier.id === 'assisted' ? 'text-amber-300' : 'text-emerald-400',
    activeBonuses
  };
}

/**
 * Returns true if a patient is still in play (missing, located on map, or actively extracting).
 */
export function isPatientActive(pat) {
  return Boolean(
    pat && (pat.status === 'missing' || pat.status === 'located' || pat.status === 'extracting')
  );
}

/**
 * Returns the most urgent currently missing patient in missionState (or null if none).
 */
export function getMostUrgentMissingPatient(patients) {
  if (!Array.isArray(patients)) return null;
  const missing = patients.filter((p) => p.status === 'missing');
  if (missing.length === 0) return null;
  return missing.reduce((best, cur) => (cur.minutesRemaining < best.minutesRemaining ? cur : best), missing[0]);
}

/**
 * Returns the most urgent active patient across BOTH Search ('missing') and Extraction
 * ('located' / 'extracting') stages for header countdown display.
 */
export function getMostUrgentActivePatient(patients) {
  if (!Array.isArray(patients)) return null;
  const active = patients.filter(isPatientActive);
  if (active.length === 0) return null;

  let best = null;
  active.forEach((p) => {
    const mode = p.status === 'missing' ? 'SEARCH' : 'EXTRACT';
    const remaining = mode === 'SEARCH'
      ? Math.max(0, Number(p.minutesRemaining) || 0)
      : Math.max(0, Number(p.extractionMinutesRemaining) || 0);
    const total = mode === 'SEARCH'
      ? Math.max(1, Number(p.maxMinutes) || 1)
      : Math.max(1, Number(p.extractionMinutesTotal) || 1);
    if (
      !best ||
      remaining < best.remaining ||
      (remaining === best.remaining && mode === 'EXTRACT' && best.mode === 'SEARCH')
    ) {
      best = { patient: p, mode, remaining, total };
    }
  });
  return best;
}

/**
 * Shared idle-crew soft-lock safeguard used by both engine.js and ui.js:
 * - While any patient is 'missing': true if any uncleared tile lacks assigned/resting coverage.
 * - Once zero 'missing' patients remain: true ONLY if a 'located' patient has no helper en route
 *   (so extra Ready crew never block Execute while extraction/pickup teams are moving).
 */
export function hasPendingCrewTasks() {
  if (!state.missionState || !Array.isArray(state.missionState.tiles)) return false;
  const roster = state.commanderState?.roster || [];
  const patients = state.missionState.patients || [];
  const anyMissing = patients.some((p) => p.status === 'missing');

  if (anyMissing) {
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

  return patients.some((p) => {
    if (p.status !== 'located') return false;
    const hasHelperEnRoute = roster.some(
      (v) => v.status === 'assisting_extract' && v.assistingPatientId === p.id
    );
    return !hasHelperEnRoute;
  });
}

/**
 * Computes an assumed patient quadrant based on current Intel (0-10).
 * 0 = unknown (null), 10 = exact patient quadrant, 1-9 = shrinking distance band.
 */
export function computeAssumedQuadrant(intel, tiles, excludeTileId = null, targetTileOverride = null) {
  if (!intel || intel <= 0) return null;
  const targetTile = targetTileOverride || tiles.find((t) => t.hasTarget && !t.found);
  if (!targetTile) return null;
  if (intel >= 10) return targetTile.id;

  const uncleared = tiles.filter((t) => !t.cleared);
  let pool = uncleared.filter((t) => t.id !== excludeTileId);
  if (pool.length === 0) pool = uncleared;
  if (pool.length === 0) return targetTile.id;

  const distOf = (t) => Math.abs(t.row - targetTile.row) + Math.abs(t.col - targetTile.col);
  let maxDist = Infinity;
  if (intel >= 8) maxDist = 1;
  else if (intel >= 6) maxDist = 2;
  else if (intel >= 4) maxDist = 3;

  let candidates = pool.filter((t) => distOf(t) <= maxDist);
  if (candidates.length === 0) {
    // Fallback to closest available uncleared tiles
    const minDist = Math.min(...pool.map(distOf));
    candidates = pool.filter((t) => distOf(t) <= minDist + 1);
  } else if (intel <= 3 && candidates.length > 2) {
    // For low intel (1-3), slightly prefer closer tiles as intel rises
    const sorted = [...candidates].sort((a, b) => distOf(a) - distOf(b));
    const sliceSize = intel === 3 ? Math.ceil(sorted.length * 0.65) : intel === 2 ? Math.ceil(sorted.length * 0.85) : sorted.length;
    candidates = sorted.slice(0, Math.max(1, sliceSize));
  }

  return pick(candidates).id;
}

/**
 * Computes cardinal direction and proximity phrase from a searched tile to the real target tile.
 */
export function getDirectionAndProximity(fromTile, targetTile) {
  const dr = targetTile.row - fromTile.row;
  const dc = targetTile.col - fromTile.col;
  const ns = dr < 0 ? 'north' : dr > 0 ? 'south' : '';
  const ew = dc < 0 ? 'west' : dc > 0 ? 'east' : '';
  const dir = (ns + ew) || 'nearby';

  const dist = Math.abs(dr) + Math.abs(dc);
  let prox = 'faint in the distance';
  if (dist <= 1) prox = pick(['it sounded close', 'it sounded very close']);
  else if (dist === 2) prox = 'not too far off';

  return { dir, prox };
}

/**
 * Computes active environmental, gear/vehicle, and County Agency modifiers
 * affecting a given sector tile (pure data-driven helper — Phase 5 Hex-ready).
 */
export function getSectorModifiers(tile) {
  if (!tile || !state.missionState) return [];
  const mods = [];

  const wx = state.missionState.currentWeather;
  if (wx && wx.id !== 'clear') {
    const isSevere = wx.id === 'storm' || wx.id === 'winds';
    mods.push({
      label: `${wx.icon} ${wx.name}: ${wx.effectText}`,
      tone: isSevere ? 'rose' : 'amber'
    });
  }

  const vhfLvl = getGearLevel('vhf_radios');
  if (vhfLvl >= 1) {
    const vs = getFieldGearStats('vhf_radios', vhfLvl);
    mods.push({ label: `VHF Lv.${vhfLvl} (+${Math.round(vs.searchBonus * 100)}% Search)`, tone: 'emerald' });
  }
  const medLvl = getGearLevel('trauma_med_kits');
  if (medLvl >= 1) {
    const ms = getFieldGearStats('trauma_med_kits', medLvl);
    mods.push({ label: `Med Kits Lv.${medLvl} (-${Math.round(ms.riskReduction * 100)}% Risk)`, tone: 'emerald' });
  }
  if (hasEquipment('trail_atv') && (tile.terrain === 'trail' || tile.terrain === 'meadow')) {
    mods.push({ label: '4x4 ATV (-35% Travel)', tone: 'sky' });
  }
  const climbLvl = getGearLevel('climbing_rig');
  if (climbLvl >= 1 && (tile.terrain === 'ridge' || tile.terrain === 'cave')) {
    const cs = getFieldGearStats('climbing_rig', climbLvl);
    mods.push({ label: `Climbing Rig Lv.${climbLvl} (-${Math.round(cs.travelReduction * 100)}% Travel, -${Math.round(cs.riskReduction * 100)}% Risk)`, tone: 'sky' });
  }
  if (hasEquipment('thermal_drone') && (tile.terrain === 'timber' || tile.terrain === 'ridge')) {
    mods.push({ label: 'Thermal Drone (+35% Search)', tone: 'emerald' });
  }

  const supEff = getActiveSupportEffects();
  if (supEff.searchSpeedBonusPct > 0) {
    mods.push({ label: `🚓 K-9 Unit (+${Math.round(supEff.searchSpeedBonusPct * 100)}% Search)`, tone: 'sky' });
  }
  if (doesFireRiskSupportApply(tile)) {
    mods.push({ label: `🚒 Fire Support (-${Math.round(supEff.fireRiskReductionPct * 100)}% Risk)`, tone: 'emerald' });
  }
  if (supEff.offTrailTravelReductionPct > 0 && tile.terrain !== 'trail') {
    mods.push({ label: `🚒 Fire Support (-${Math.round(supEff.offTrailTravelReductionPct * 100)}% Off-Trail)`, tone: 'sky' });
  }
  if (supEff.staminaDrainReductionPct > 0) {
    mods.push({ label: `🚒 Fire Support (-${Math.round(supEff.staminaDrainReductionPct * 100)}% STM Drain)`, tone: 'emerald' });
  }
  if (supEff.carrySlowdownHalved) {
    mods.push({ label: '🚑 Flight Medics (-50% Carry Slowdown)', tone: 'emerald' });
  }
  if (hasHighStandingBonus()) {
    mods.push({ label: 'Standing 8+: +10% Stats', tone: 'sky' });
  }
  if (isNightMission()) {
    const hlLvl = getGearLevel('headlamps');
    const hs = getFieldGearStats('headlamps', hlLvl);
    const sPct = Math.round(hs.nightSearchPenalty * 100);
    const rPct = Math.round(hs.nightRiskPenalty * 100);
    const tPct = Math.round(hs.nightTravelPenalty * 100);
    const tStr = tPct > 0 ? `, +${tPct}% Travel` : '';
    mods.push({ label: `🌙 Night Ops (-${sPct}% Search, +${rPct}% Risk${tStr})`, tone: 'indigo' });
    if (hlLvl >= 1) {
      mods.push({ label: `🔦 Headlamps Lv.${hlLvl} (-${hs.mitigationPct}% Darkness)`, tone: 'emerald' });
    }
  }

  return mods;
}

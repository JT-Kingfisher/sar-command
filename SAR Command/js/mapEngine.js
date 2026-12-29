import { CONFIG, ROW_LETTERS, randInt, pick } from './config.js';
import { state, hasEquipment } from './state.js';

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
 * ~0.2 per quadrant step (0.1 on trails or ATV-assisted trails/meadows).
 */
export function computeRouteStaminaCost(waypoints) {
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
  return total;
}

/**
 * Full-quadrant stamina cost (0% -> 100% search), averaging ~0.8 scaled lightly by difficulty/terrain.
 */
export function getQuadrantSearchStaminaCost(tile) {
  if (!tile) return 0.8;
  const byDiff = { 1: 0.65, 2: 0.75, 3: 0.80, 4: 0.90, 5: 1.00 };
  let cost = byDiff[tile.difficulty] ?? 0.80;
  if (tile.terrain === 'ridge' || tile.terrain === 'cave') {
    cost = Math.min(1.05, cost + 0.08);
  } else if (tile.terrain === 'meadow' || tile.terrain === 'trail') {
    cost = Math.max(0.60, cost - 0.05);
  }
  return cost;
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

/**
 * Effective transit minutes adjusted by volunteer Travel Speed (1-5), Stamina fatigue,
 * and High SAR Agency Standing (8-10: -10% travel time).
 */
export function getEffectiveTransitMinutes(volunteer, baseMinutes) {
  if (baseMinutes <= 0) return 0;
  const travelSpeed = getEffectiveVolunteerStats(volunteer).travelSpeed;
  const mult = Math.max(0.55, 1 - (travelSpeed - 2) * 0.14);
  const stmMult = getStaminaModifiers(volunteer).travelMult;
  const standingMult = hasHighStandingBonus() ? 0.90 : 1.0;
  return Math.max(5, Math.round(baseMinutes * mult * stmMult * standingMult));
}

/**
 * Base movement step cost (minutes) to enter a quadrant, modified by owned gear/vehicles and weather.
 */
export function getTerrainStepCostMinutes(tile) {
  if (!tile) return 45;
  let mins = 45;
  switch (tile.terrain) {
    case 'trail':  mins = 24; break;
    case 'meadow': mins = 42; break;
    case 'timber': mins = 60; break;
    case 'river':  mins = tile.hasFord ? 36 : 84; break;
    case 'ridge':  mins = 92; break;
    case 'cave':   mins = 100; break;
    default:       mins = 45; break;
  }
  if ((tile.terrain === 'trail' || tile.terrain === 'meadow') && hasEquipment('trail_atv')) {
    mins *= 0.65;
  }
  if ((tile.terrain === 'ridge' || tile.terrain === 'cave') && hasEquipment('climbing_rig')) {
    mins *= 0.75;
  }
  const wxTravelMult = state.missionState?.currentWeather?.travelMult ?? 1.0;
  const nightTravelMult = isNightMission() && !hasEquipment('headlamps') ? 1.15 : 1.0;
  return mins * wxTravelMult * nightTravelMult;
}

/**
 * Search progress gained per minute (% of 100), modified by Search Speed, gear/vehicles, weather,
 * Stamina fatigue, High Standing, and Night Operation darkness (mitigated by Advanced Headlamps).
 */
export function getSearchGainPerMinute(volunteer, tile) {
  const baseHourlyMap = { 1: 100, 2: 68, 3: 52, 4: 42, 5: 34 };
  const basePerHour = baseHourlyMap[tile.difficulty] || 42;
  const searchSpeed = getEffectiveVolunteerStats(volunteer).searchSpeed;
  let mult = 1 + (searchSpeed - 2) * 0.18;
  if (hasEquipment('vhf_radios')) mult *= 1.18;
  if ((tile.terrain === 'timber' || tile.terrain === 'ridge') && hasEquipment('thermal_drone')) {
    mult *= 1.35;
  }
  const wxSearchMult = state.missionState?.currentWeather?.searchMult ?? 1.0;
  const stmSearchMult = getStaminaModifiers(volunteer).searchMult;
  const standingSearchMult = hasHighStandingBonus() ? 1.10 : 1.0;
  const nightSearchMult = isNightMission()
    ? (hasEquipment('headlamps') ? 0.90 : 0.65)
    : 1.0;
  mult *= wxSearchMult * stmSearchMult * standingSearchMult * nightSearchMult;
  return (basePerHour * mult) / 60;
}

/**
 * Effective hourly injury probability, modified by Capability, gear, Fire Support, weather,
 * Stamina fatigue, High Standing, and Night Operation darkness (mitigated by Advanced Headlamps).
 */
export function getEffectiveHourlyRisk(volunteer, tile) {
  const riskChanceMap = { 1: 0.02, 2: 0.06, 3: 0.12, 4: 0.20, 5: 0.28 };
  const baseChance = riskChanceMap[tile.risk] || 0.05;
  const cap = getEffectiveVolunteerStats(volunteer).capability;
  let eff = baseChance * Math.max(0.25, 1 - (cap - 1) * 0.15);
  if (hasEquipment('trauma_med_kits')) eff *= 0.75;
  if ((tile.terrain === 'ridge' || tile.terrain === 'cave') && hasEquipment('climbing_rig')) {
    eff *= 0.70;
  }
  const isFireMission = Boolean(
    state.missionState?.report?.type &&
    (state.missionState.report.type.includes('Fire') || state.missionState.report.type.includes('Wildfire'))
  );
  if (
    state.missionState?.agencySupport?.fire &&
    (isFireMission || tile.terrain === 'ridge' || tile.terrain === 'timber')
  ) {
    eff *= 0.50;
  }
  const wxRiskMult = state.missionState?.currentWeather?.riskMult ?? 1.0;
  const stmRiskMult = getStaminaModifiers(volunteer).riskMult;
  const standingRiskMult = hasHighStandingBonus() ? 0.90 : 1.0;
  const nightRiskMult = isNightMission()
    ? (hasEquipment('headlamps') ? 1.15 : 1.50)
    : 1.0;
  eff *= wxRiskMult * stmRiskMult * standingRiskMult * nightRiskMult;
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

  const gainPerMin = getSearchGainPerMinute(vol, tile);
  const remainingPct = Math.max(1, 100 - tile.progress);
  const searchMinutes = Math.max(1, Math.ceil(remainingPct / gainPerMin));

  const effChance = getEffectiveHourlyRisk(vol, tile);
  let riskLabel = 'Low';
  let riskColor = 'text-emerald-400';
  if (effChance >= 0.15) {
    riskLabel = 'High';
    riskColor = 'text-rose-400';
  } else if (effChance >= 0.07) {
    riskLabel = 'Medium';
    riskColor = 'text-amber-300';
  }

  const activeBonuses = [];
  const pathTiles = waypoints
    .map((wp) => state.missionState.tiles.find((t) => t.id === wp))
    .filter(Boolean);
  if (hasEquipment('trail_atv') && pathTiles.some((t) => t.terrain === 'trail' || t.terrain === 'meadow')) {
    activeBonuses.push('ATV -35% Travel');
  }
  if (hasEquipment('climbing_rig') && (tile.terrain === 'ridge' || tile.terrain === 'cave' || pathTiles.some((t) => t.terrain === 'ridge' || t.terrain === 'cave'))) {
    activeBonuses.push('Climbing Rig');
  }
  if (hasEquipment('vhf_radios')) {
    activeBonuses.push('VHF +18% Search');
  }
  if (hasEquipment('thermal_drone') && (tile.terrain === 'timber' || tile.terrain === 'ridge')) {
    activeBonuses.push('Drone +35% Search');
  }
  if (hasEquipment('trauma_med_kits')) {
    activeBonuses.push('Med Kits -25% Risk');
  }
  const isFireMission = Boolean(
    state.missionState?.report?.type &&
    (state.missionState.report.type.includes('Fire') || state.missionState.report.type.includes('Wildfire'))
  );
  if (
    state.missionState?.agencySupport?.fire &&
    (isFireMission || tile.terrain === 'ridge' || tile.terrain === 'timber')
  ) {
    activeBonuses.push('Fire Dept -50% Risk');
  }
  if (hasHighStandingBonus()) {
    activeBonuses.push('Standing 8+: +10% Stats');
  }
  if (isNightMission()) {
    if (hasEquipment('headlamps')) {
      activeBonuses.push('🌙 Night Ops (-10% Search, +15% Risk)');
      activeBonuses.push('🔦 Advanced Headlamps');
    } else {
      activeBonuses.push('🌙 Night Ops (-35% Search, +50% Risk, +15% Travel)');
    }
  }

  const stmMod = getStaminaModifiers(vol);
  if (stmMod.state === 'exhausted') {
    activeBonuses.push('Exhausted (-50% Search, +25% Risk)');
  } else if (stmMod.state === 'fatigued') {
    activeBonuses.push('Fatigued (-20% Search, +10% Risk)');
  }

  return {
    volunteerId: vol.id,
    volunteerName: vol.name,
    tileId,
    waypoints,
    travelMinutes,
    searchMinutes,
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
  const maxAttempts = CONFIG.TH_DUTY_MAX_ATTEMPTS ?? 2;
  const roster = state.commanderState?.roster || [];
  const inFlightDuty = roster.filter(
    (v) => v.id !== vol.id && (v.status === 'th_duty' || (v.status === 'returning_th' && v.returningForThDuty))
  ).length;
  const intelEligible = Boolean(
    !vol.didThIntelDuty &&
    ((state.missionState?.thDutyAttempts || 0) + inFlightDuty) < maxAttempts &&
    (state.missionState?.intel || 0) < 10
  );

  const activeBonuses = [];
  const pathTiles = waypoints
    .map((wp) => state.missionState.tiles.find((t) => t.id === wp))
    .filter(Boolean);
  if (hasEquipment('trail_atv') && pathTiles.some((t) => t.terrain === 'trail' || t.terrain === 'meadow')) {
    activeBonuses.push('ATV -35% Travel');
  }
  if (hasEquipment('climbing_rig') && pathTiles.some((t) => t.terrain === 'ridge' || t.terrain === 'cave')) {
    activeBonuses.push('Climbing Rig');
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
    volunteerName: vol.name,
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
 * Returns the most urgent currently missing patient in missionState (or null if none).
 */
export function getMostUrgentMissingPatient(patients) {
  if (!Array.isArray(patients)) return null;
  const missing = patients.filter((p) => p.status === 'missing');
  if (missing.length === 0) return null;
  return missing.reduce((best, cur) => (cur.minutesRemaining < best.minutesRemaining ? cur : best), missing[0]);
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

  if (hasEquipment('vhf_radios')) {
    mods.push({ label: 'VHF Radios (+18% Search)', tone: 'emerald' });
  }
  if (hasEquipment('trauma_med_kits')) {
    mods.push({ label: 'Med Kits (-25% Risk)', tone: 'emerald' });
  }
  if (hasEquipment('trail_atv') && (tile.terrain === 'trail' || tile.terrain === 'meadow')) {
    mods.push({ label: '4x4 ATV (-35% Travel)', tone: 'sky' });
  }
  if (hasEquipment('climbing_rig') && (tile.terrain === 'ridge' || tile.terrain === 'cave')) {
    mods.push({ label: 'Climbing Rig (-30% Travel/Risk)', tone: 'sky' });
  }
  if (hasEquipment('thermal_drone') && (tile.terrain === 'timber' || tile.terrain === 'ridge')) {
    mods.push({ label: 'Thermal Drone (+35% Search)', tone: 'emerald' });
  }

  const isFireMission = Boolean(
    state.missionState.report?.type &&
    (state.missionState.report.type.includes('Fire') || state.missionState.report.type.includes('Wildfire'))
  );
  if (
    state.missionState.agencySupport?.fire &&
    (isFireMission || tile.terrain === 'ridge' || tile.terrain === 'timber')
  ) {
    mods.push({ label: 'Fire Dept (-50% Risk)', tone: 'emerald' });
  }
  if (hasHighStandingBonus()) {
    mods.push({ label: 'Standing 8+: +10% Stats', tone: 'sky' });
  }
  if (isNightMission()) {
    if (hasEquipment('headlamps')) {
      mods.push({ label: '🌙 Night Ops (-10% Search, +15% Risk)', tone: 'indigo' });
      mods.push({ label: '🔦 Advanced Headlamps (Darkness Mitigated)', tone: 'emerald' });
    } else {
      mods.push({ label: '🌙 Night Ops (-35% Search, +50% Risk, +15% Travel)', tone: 'indigo' });
    }
  }

  return mods;
}

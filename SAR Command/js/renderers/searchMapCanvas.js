import { state, hasEquipment } from '../state.js';

/* =======================================================
   16-BIT ACTIVE SEARCH MAP & TRAILHEAD CANVAS RENDERERS
   ======================================================= */
export function createSeededRng(seed) {
  let s = (seed >>> 0) || 1;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function drawPixelPine(ctx, cx, cy, isSnow, isCharred) {
  const x = Math.floor(cx);
  const y = Math.floor(cy);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x - 2, y + 2, 5, 2);
  ctx.fillStyle = isCharred ? '#292524' : '#5c3a21';
  ctx.fillRect(x, y, 1, 3);
  if (isCharred) {
    ctx.fillStyle = '#44403c';
    ctx.fillRect(x - 1, y - 4, 3, 4);
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(x, y - 2, 1, 1);
    return;
  }
  ctx.fillStyle = isSnow ? '#1e3a3a' : '#143823';
  ctx.fillRect(x - 3, y - 1, 7, 2);
  ctx.fillStyle = isSnow ? '#2d5a5a' : '#1e5631';
  ctx.fillRect(x - 2, y - 3, 5, 2);
  ctx.fillStyle = isSnow ? '#e2e8f0' : '#2e7d32';
  ctx.fillRect(x - 1, y - 5, 3, 2);
  ctx.fillStyle = isSnow ? '#ffffff' : '#4caf50';
  ctx.fillRect(x, y - 6, 1, 1);
}

export function renderSearchMapCanvas() {
  if (!state.missionState) return;
  const canvas = document.getElementById('search-map-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const size = state.missionState.gridSize;
  const cell = W / size;
  const rng = createSeededRng(state.missionState.mapSeed);

  const isSnow = state.missionState.report.type === 'Avalanche';
  const isFire = state.missionState.report.type.includes('Fire') || state.missionState.report.type.includes('Wildfire');

  ctx.fillStyle = isSnow ? '#cbd5e1' : isFire ? '#3f362c' : '#4a7a42';
  ctx.fillRect(0, 0, W, H);

  for (let py = 0; py < H; py += 2) {
    for (let px = 0; px < W; px += 2) {
      const n = rng();
      if (n < 0.25) {
        ctx.fillStyle = isSnow ? '#e2e8f0' : isFire ? '#4d4134' : '#558a4b';
        ctx.fillRect(px, py, 2, 2);
      } else if (n > 0.8) {
        ctx.fillStyle = isSnow ? '#94a3b8' : isFire ? '#2e2720' : '#3d6636';
        ctx.fillRect(px, py, 2, 2);
      }
    }
  }

  const drawTrailSegments = (x0, y0, cw, ch, dirs) => {
    const cx = x0 + Math.floor(cw / 2);
    const cy = y0 + Math.floor(ch / 2);
    const borderCol = isSnow ? '#64748b' : '#7c5d38';
    const dirtCol = isSnow ? '#94a3b8' : '#b89463';
    const rutCol = isSnow ? '#cbd5e1' : '#d2b48c';

    ctx.fillStyle = borderCol;
    ctx.fillRect(cx - 4, cy - 4, 8, 8);
    ctx.fillStyle = dirtCol;
    ctx.fillRect(cx - 3, cy - 3, 6, 6);

    if (dirs.n) {
      ctx.fillStyle = borderCol; ctx.fillRect(cx - 4, y0, 8, cy - y0 + 1);
      ctx.fillStyle = dirtCol;   ctx.fillRect(cx - 3, y0, 6, cy - y0 + 1);
      ctx.fillStyle = rutCol;    ctx.fillRect(cx - 1, y0, 2, cy - y0);
    }
    if (dirs.s) {
      ctx.fillStyle = borderCol; ctx.fillRect(cx - 4, cy, 8, y0 + ch - cy);
      ctx.fillStyle = dirtCol;   ctx.fillRect(cx - 3, cy, 6, y0 + ch - cy);
      ctx.fillStyle = rutCol;    ctx.fillRect(cx - 1, cy, 2, y0 + ch - cy);
    }
    if (dirs.w) {
      ctx.fillStyle = borderCol; ctx.fillRect(x0, cy - 4, cx - x0 + 1, 8);
      ctx.fillStyle = dirtCol;   ctx.fillRect(x0, cy - 3, cx - x0 + 1, 6);
      ctx.fillStyle = rutCol;    ctx.fillRect(x0, cy - 1, cx - x0, 2);
    }
    if (dirs.e) {
      ctx.fillStyle = borderCol; ctx.fillRect(cx, cy - 4, x0 + cw - cx, 8);
      ctx.fillStyle = dirtCol;   ctx.fillRect(cx, cy - 3, x0 + cw - cx, 6);
      ctx.fillStyle = rutCol;    ctx.fillRect(cx, cy - 1, x0 + cw - cx, 2);
    }
    ctx.fillStyle = rutCol;
    ctx.fillRect(cx - 1, cy - 1, 2, 2);
  };

  const drawRiverSegments = (x0, y0, cw, ch, dirs) => {
    const cx = x0 + Math.floor(cw / 2);
    const cy = y0 + Math.floor(ch / 2);
    const bankCol = '#1e293b';
    const deepCol = '#1d4ed8';
    const midCol = '#2563eb';
    const foamCol = '#e0f2fe';

    ctx.fillStyle = bankCol; ctx.fillRect(cx - 6, cy - 6, 12, 12);
    ctx.fillStyle = deepCol; ctx.fillRect(cx - 5, cy - 5, 10, 10);
    ctx.fillStyle = midCol;  ctx.fillRect(cx - 3, cy - 3, 6, 6);

    if (dirs.n) {
      ctx.fillStyle = bankCol; ctx.fillRect(cx - 6, y0, 12, cy - y0 + 1);
      ctx.fillStyle = deepCol; ctx.fillRect(cx - 5, y0, 10, cy - y0 + 1);
      ctx.fillStyle = midCol;  ctx.fillRect(cx - 3, y0, 6, cy - y0 + 1);
      ctx.fillStyle = foamCol; ctx.fillRect(cx - 2, y0 + 3, 1, 3);
    }
    if (dirs.s) {
      ctx.fillStyle = bankCol; ctx.fillRect(cx - 6, cy, 12, y0 + ch - cy);
      ctx.fillStyle = deepCol; ctx.fillRect(cx - 5, cy, 10, y0 + ch - cy);
      ctx.fillStyle = midCol;  ctx.fillRect(cx - 3, cy, 6, y0 + ch - cy);
      ctx.fillStyle = foamCol; ctx.fillRect(cx - 1, cy + 4, 2, 2);
    }
    if (dirs.w) {
      ctx.fillStyle = bankCol; ctx.fillRect(x0, cy - 6, cx - x0 + 1, 12);
      ctx.fillStyle = deepCol; ctx.fillRect(x0, cy - 5, cx - x0 + 1, 10);
      ctx.fillStyle = midCol;  ctx.fillRect(x0, cy - 3, cx - x0 + 1, 6);
      ctx.fillStyle = foamCol; ctx.fillRect(x0 + 3, cy - 2, 3, 1);
    }
    if (dirs.e) {
      ctx.fillStyle = bankCol; ctx.fillRect(cx, cy - 6, x0 + cw - cx, 12);
      ctx.fillStyle = deepCol; ctx.fillRect(cx, cy - 5, x0 + cw - cx, 10);
      ctx.fillStyle = midCol;  ctx.fillRect(cx, cy - 3, x0 + cw - cx, 6);
      ctx.fillStyle = foamCol; ctx.fillRect(cx + 4, cy - 1, 3, 1);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 2, cy - 1, 2, 1);
    ctx.fillRect(cx + 1, cy + 1, 2, 1);
  };

  state.missionState.tiles.forEach((tile) => {
    const x0 = Math.floor(tile.col * cell);
    const y0 = Math.floor(tile.row * cell);
    const cw = Math.ceil(cell);
    const ch = Math.ceil(cell);
    const cx = x0 + Math.floor(cw / 2);
    const cy = y0 + Math.floor(ch / 2);

    if (tile.terrain === 'trail') {
      ctx.fillStyle = isSnow ? '#dce5ef' : '#528543';
      ctx.fillRect(x0 + 1, y0 + 1, cw - 2, ch - 2);
      drawTrailSegments(x0, y0, cw, ch, tile.trailDirs);
      drawPixelPine(ctx, x0 + 6, y0 + 9, isSnow, false);
      drawPixelPine(ctx, x0 + cw - 6, y0 + ch - 6, isSnow, false);
    } else if (tile.terrain === 'river') {
      ctx.fillStyle = isSnow ? '#94a3b8' : '#2d4a36';
      ctx.fillRect(x0 + 1, y0 + 1, cw - 2, ch - 2);
      drawRiverSegments(x0, y0, cw, ch, tile.riverDirs);
      if (tile.hasFord) {
        const horizTrail = tile.trailDirs.e || tile.trailDirs.w;
        ctx.fillStyle = '#5c3a21';
        if (horizTrail) {
          ctx.fillRect(cx - 7, cy - 3, 14, 6);
          ctx.fillStyle = '#925e36';
          for (let px = cx - 6; px <= cx + 5; px += 2) ctx.fillRect(px, cy - 2, 1, 4);
        } else {
          ctx.fillRect(cx - 3, cy - 7, 6, 14);
          ctx.fillStyle = '#925e36';
          for (let py = cy - 6; py <= cy + 5; py += 2) ctx.fillRect(cx - 2, py, 4, 1);
        }
      }
    } else if (tile.terrain === 'ridge') {
      ctx.fillStyle = isSnow ? '#64748b' : '#334155';
      ctx.fillRect(x0, y0, cw, ch);
      ctx.fillStyle = '#475569';
      ctx.fillRect(x0 + 3, y0 + 3, cw - 6, ch - 6);
      if (tile.ridgeDirs.n) ctx.fillRect(x0 + 4, y0, cw - 8, 5);
      if (tile.ridgeDirs.s) ctx.fillRect(x0 + 4, y0 + ch - 5, cw - 8, 5);
      if (tile.ridgeDirs.w) ctx.fillRect(x0, y0 + 4, 5, ch - 8);
      if (tile.ridgeDirs.e) ctx.fillRect(x0 + cw - 5, y0 + 4, 5, ch - 8);
      ctx.fillStyle = isSnow ? '#f1f5f9' : '#94a3b8';
      ctx.fillRect(x0 + 6, y0 + 5, cw - 14, 2);
    } else if (tile.terrain === 'cave') {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x0, y0, cw, ch);
      ctx.fillStyle = '#475569';
      ctx.fillRect(x0 + 2, y0 + 2, cw - 4, ch - 5);
      ctx.fillStyle = '#090c10';
      ctx.fillRect(cx - 6, cy - 2, 12, 10);
      ctx.fillRect(cx - 5, cy - 4, 10, 2);
      ctx.fillRect(cx - 3, cy - 5, 6, 1);
    } else if (tile.terrain === 'timber') {
      ctx.fillStyle = isSnow ? '#94a3b8' : isFire ? '#2b241d' : '#1b3b1e';
      ctx.fillRect(x0, y0, cw, ch);
      for (let i = 0; i < 8; i++) {
        const tx = x0 + 4 + Math.floor(rng() * (cw - 8));
        const ty = y0 + 7 + Math.floor(rng() * (ch - 10));
        drawPixelPine(ctx, tx, ty, isSnow, isFire && rng() < 0.45);
      }
    } else {
      drawPixelPine(ctx, x0 + 7, y0 + 10, isSnow, isFire && rng() < 0.25);
      drawPixelPine(ctx, x0 + cw - 8, y0 + ch - 7, isSnow, false);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(cx - 2, cy + 2, 3, 2);
    }

    if (isFire && (tile.terrain === 'timber' || tile.terrain === 'meadow' || tile.terrain === 'ridge')) {
      for (let e = 0; e < 3; e++) {
        ctx.fillStyle = e % 2 === 0 ? '#f97316' : '#facc15';
        ctx.fillRect(
          x0 + 4 + Math.floor(rng() * (cw - 8)),
          y0 + 4 + Math.floor(rng() * (ch - 8)),
          2,
          2
        );
      }
    }
  });

  state.missionState.mapRendered = true;
}

/**
 * Draws a lightweight midnight-blue night overlay and soft warm radial light pools
 * around active searchers on #search-night-canvas (layered below #search-grid so labels stay crisp).
 * Designed to stay decoupled from square tile art for Phase 5 Hex Grid transfer.
 */
export function renderNightLightingOverlay() {
  const canvas = document.getElementById('search-night-canvas');
  if (!canvas || !state.missionState) return;

  const isNight = Boolean(state.missionState.isNight);
  const revealPatients = Boolean(state.devRevealPatients);

  if (!isNight && !revealPatients) {
    canvas.classList.add('hidden');
    return;
  }

  canvas.classList.remove('hidden');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const size = state.missionState.gridSize;
  const cell = W / size;

  ctx.clearRect(0, 0, W, H);

  if (isNight) {
    const hasHeadlamps = hasEquipment('headlamps');

    // 1. Translucent midnight-blue darkness tint
    ctx.fillStyle = 'rgba(7, 14, 38, 0.56)';
    ctx.fillRect(0, 0, W, H);

    const tileById = new Map(state.missionState.tiles.map((t) => [t.id, t]));
    const activeFieldCrew = (state.commanderState?.roster || []).filter(
      (v) => v.status !== 'injured' && v.location && tileById.has(v.location)
    );

    // 2. Softly cut back darkness around each active searcher (wider with Advanced Headlamps)
    const cutoutRadius = hasHeadlamps ? cell * 1.05 : cell * 0.68;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    activeFieldCrew.forEach((v) => {
      const t = tileById.get(v.location);
      const cx = (t.col + 0.5) * cell;
      const cy = (t.row + 0.5) * cell;
      const grad = ctx.createRadialGradient(cx, cy, cell * 0.08, cx, cy, cutoutRadius);
      grad.addColorStop(0, hasHeadlamps ? 'rgba(0,0,0,0.88)' : 'rgba(0,0,0,0.68)');
      grad.addColorStop(0.55, hasHeadlamps ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.24)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, cutoutRadius, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    // 3. Subtle warm headlamp / flashlight glow pools
    const glowRadius = hasHeadlamps ? cell * 0.92 : cell * 0.58;
    activeFieldCrew.forEach((v) => {
      const t = tileById.get(v.location);
      const cx = (t.col + 0.5) * cell;
      const cy = (t.row + 0.5) * cell;
      const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, glowRadius);
      glow.addColorStop(0, hasHeadlamps ? 'rgba(254, 249, 195, 0.28)' : 'rgba(253, 224, 71, 0.18)');
      glow.addColorStop(0.6, hasHeadlamps ? 'rgba(253, 224, 71, 0.10)' : 'rgba(251, 191, 36, 0.05)');
      glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Optional Dev Mode Reveal Patient(s) debug outline (dashed magenta border around unrescued patient tiles)
  if (revealPatients) {
    const patients = Array.isArray(state.missionState.patients) ? state.missionState.patients : [];
    const tileById = new Map(state.missionState.tiles.map((t) => [t.id, t]));
    ctx.save();
    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    patients.forEach((p) => {
      if (!p || p.status !== 'missing' || !p.tileId) return;
      const t = tileById.get(p.tileId);
      if (!t) return;
      const x0 = Math.floor(t.col * cell) + 2;
      const y0 = Math.floor(t.row * cell) + 2;
      const cw = Math.ceil(cell) - 4;
      const ch = Math.ceil(cell) - 4;
      ctx.fillStyle = 'rgba(232, 121, 249, 0.16)';
      ctx.fillRect(x0, y0, cw, ch);
      ctx.strokeRect(x0, y0, cw, ch);
      ctx.fillStyle = '#e879f9';
      ctx.fillRect(x0 + cw - 5, y0 + 1, 4, 4);
    });
    ctx.restore();
  }
}

export function renderTrailheadCanvas() {
  if (!state.missionState) return;
  const canvas = document.getElementById('trailhead-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const isSnow = state.missionState.report.type === 'Avalanche';

  ctx.fillStyle = isSnow ? '#cbd5e1' : '#3d6636';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = isSnow ? '#64748b' : '#7c5d38';
  ctx.fillRect(15, 0, 10, 14);
  ctx.fillStyle = isSnow ? '#94a3b8' : '#b89463';
  ctx.fillRect(16, 0, 8, 14);
  ctx.fillStyle = isSnow ? '#cbd5e1' : '#d2b48c';
  ctx.fillRect(19, 0, 2, 13);

  ctx.fillStyle = '#334155';
  ctx.fillRect(3, 12, 34, 25);
  ctx.fillStyle = '#475569';
  ctx.fillRect(4, 13, 32, 23);

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(11, 24, 1, 10);
  ctx.fillRect(20, 24, 1, 10);
  ctx.fillRect(29, 24, 1, 10);

  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(6, 25, 4, 7);
  ctx.fillStyle = '#93c5fd';
  ctx.fillRect(7, 26, 2, 2);

  ctx.fillStyle = '#dc2626';
  ctx.fillRect(22, 25, 5, 7);
  ctx.fillStyle = '#fca5a5';
  ctx.fillRect(23, 26, 3, 2);

  ctx.fillStyle = '#5c3a21';
  ctx.fillRect(27, 7, 1, 6);
  ctx.fillRect(33, 7, 1, 6);
  ctx.fillStyle = '#d97706';
  ctx.fillRect(26, 6, 9, 2);
  ctx.fillStyle = '#fde68a';
  ctx.fillRect(28, 8, 5, 3);

  drawPixelPine(ctx, 7, 9, isSnow, false);

  if (state.missionState.isNight) {
    ctx.fillStyle = 'rgba(7, 14, 38, 0.48)';
    ctx.fillRect(0, 0, W, H);
    // Warm parked-truck headlights & trailhead kiosk lantern glow
    const lantern = ctx.createRadialGradient(30, 10, 1, 30, 10, 11);
    lantern.addColorStop(0, 'rgba(254, 240, 138, 0.45)');
    lantern.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = lantern;
    ctx.fillRect(19, 0, 21, 21);
    ctx.fillStyle = 'rgba(254, 249, 195, 0.55)';
    ctx.fillRect(7, 23, 2, 2);
    ctx.fillRect(23, 23, 3, 2);
  }
}

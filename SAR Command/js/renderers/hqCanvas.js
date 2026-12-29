import { state, hasEquipment } from '../state.js';
import { drawPixelPine } from './searchMapCanvas.js';

/* =======================================================
   16-BIT HQ STAGING AREA & EXTERIOR COMPOUND RENDERERS
   ======================================================= */
export function drawPixelResponder(ctx, x, y, vestColor, hatColor) {
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x - 1, y + 6, 5, 2);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(x, y + 4, 1, 3);
  ctx.fillRect(x + 2, y + 4, 1, 3);
  ctx.fillStyle = vestColor;
  ctx.fillRect(x - 1, y + 1, 5, 3);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(x, y + 2, 3, 1);
  ctx.fillStyle = '#f1c27d';
  ctx.fillRect(x, y - 1, 3, 2);
  ctx.fillStyle = hatColor;
  ctx.fillRect(x, y - 2, 3, 1);
}

/**
 * Renders the 16-bit Operations Headquarters Staging Area below the map,
 * visually upgrading across HQ Levels 1–4 and cleanly arranging up to 10 crew sprites.
 */
export function renderStagingCanvas() {
  if (!state.commanderState) return;
  const canvas = document.getElementById('staging-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const lvl = state.commanderState.station?.level || 1;

  ctx.fillStyle = '#244225';
  ctx.fillRect(0, 0, W, H);

  // Pad upgrades from gravel (Lvl 1-2) to paved asphalt apron (Lvl 3-4)
  ctx.fillStyle = lvl >= 3 ? '#334155' : '#6b645c';
  ctx.fillRect(10, 10, 140, 27);
  ctx.fillStyle = lvl >= 3 ? '#475569' : '#7d756c';
  ctx.fillRect(14, 12, 132, 23);

  // Trailhead exit road
  ctx.fillStyle = lvl >= 3 ? '#64748b' : '#a6895b';
  ctx.fillRect(73, 0, 14, 14);

  drawPixelPine(ctx, 5, 18, false, false);
  drawPixelPine(ctx, 5, 33, false, false);
  drawPixelPine(ctx, 154, 17, false, false);
  drawPixelPine(ctx, 154, 33, false, false);

  // HQ Building visual progression by level
  const sx = 16;
  const sy = 14;
  if (lvl === 1) {
    ctx.fillStyle = '#7c4d2b'; ctx.fillRect(sx, sy + 6, 30, 13);
    ctx.fillStyle = '#334155'; ctx.fillRect(sx - 2, sy + 4, 34, 3);
    ctx.fillStyle = '#fbbf24'; ctx.fillRect(sx + 15, sy + 11, 8, 4);
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(sx + 25, sy - 6, 1, 10);
    ctx.fillStyle = '#ef4444'; ctx.fillRect(sx + 25, sy - 7, 1, 1);
  } else if (lvl === 2) {
    ctx.fillStyle = '#854d0e'; ctx.fillRect(sx, sy + 5, 38, 15);
    ctx.fillStyle = '#1e3a2f'; ctx.fillRect(sx - 2, sy + 2, 42, 4);
    ctx.fillStyle = '#fbbf24'; ctx.fillRect(sx + 6, sy + 10, 8, 4);
    ctx.fillStyle = '#334155'; ctx.fillRect(sx + 22, sy + 10, 12, 10); // 1 Vehicle Bay
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(sx + 34, sy - 6, 1, 8);
  } else if (lvl === 3) {
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(sx, sy + 4, 46, 16);
    ctx.fillStyle = '#1e293b'; ctx.fillRect(sx - 1, sy + 2, 48, 3);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(sx + 4, sy + 8, 10, 4);
    ctx.fillStyle = '#334155'; ctx.fillRect(sx + 18, sy + 10, 11, 10); // Bay 1
    ctx.fillStyle = '#334155'; ctx.fillRect(sx + 32, sy + 10, 11, 10); // Bay 2
  } else {
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(sx, sy + 3, 52, 17);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(sx - 1, sy + 1, 54, 3);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(sx + 4, sy + 6, 16, 4);
    ctx.fillStyle = '#334155';
    for (let b = 0; b < 4; b++) ctx.fillRect(sx + 4 + b * 11, sy + 12, 9, 8);
    // Mini Helipad 'H'
    ctx.fillStyle = '#1e293b'; ctx.fillRect(sx + 56, sy + 10, 12, 10);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(sx + 59, sy + 12, 1, 6);
    ctx.fillRect(sx + 64, sy + 12, 1, 6);
    ctx.fillRect(sx + 59, sy + 15, 6, 1);
  }

  // Crew staged at HQ (2x5 formation supporting up to 10 crew members)
  const atHqVols = state.commanderState.roster.filter(
    (v) => v.status !== 'injured' && (v.location || 'HQ') === 'HQ' && (v.status === 'ready' || (state.missionState && state.missionState.minutesElapsed === 0))
  );
  const injuredRtbVols = state.commanderState.roster.filter(
    (v) => v.status === 'injured' && v.rtbReason !== 'pulled_out'
  );
  const pulledOutRtbVols = state.commanderState.roster.filter(
    (v) => v.status === 'injured' && v.rtbReason === 'pulled_out'
  );

  atHqVols.slice(0, 10).forEach((vol, idx) => {
    const col = idx % 5;
    const row = Math.floor(idx / 5);
    const vx = 84 + col * 11;
    const vy = 16 + row * 11;
    const isPro = vol.type === 'employee';
    drawPixelResponder(ctx, vx, vy, isPro ? '#0284c7' : '#ea580c', isPro ? '#f8fafc' : '#facc15');
  });

  // Distinct staging markers: red medical cross for Injured - RTB, amber RTB badge for Pulled Out - RTB
  injuredRtbVols.slice(0, 3).forEach((vol, idx) => {
    const mx = 118 + idx * 10;
    const my = 28;
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(mx, my, 8, 5);
    ctx.fillStyle = '#ef4444'; ctx.fillRect(mx + 3, my + 1, 2, 3);
    ctx.fillRect(mx + 2, my + 2, 4, 1);
  });
  pulledOutRtbVols.slice(0, 3).forEach((vol, idx) => {
    const mx = 118 + idx * 10;
    const my = 20;
    ctx.fillStyle = '#fef3c7'; ctx.fillRect(mx, my, 8, 5);
    ctx.fillStyle = '#d97706'; ctx.fillRect(mx + 1, my + 1, 6, 3);
  });

  const hqLabel = document.getElementById('staging-hq-label');
  const volLabel = document.getElementById('staging-vol-count');
  if (hqLabel) hqLabel.textContent = `HQ STAGING: ${state.commanderState.station.name}`;
  if (volLabel) {
    const parts = [`${atHqVols.length} AT HQ`];
    if (injuredRtbVols.length > 0) parts.push(`${injuredRtbVols.length} INJ-RTB`);
    if (pulledOutRtbVols.length > 0) parts.push(`${pulledOutRtbVols.length} OUT-RTB`);
    volLabel.textContent = parts.join(' • ');
  }

  // Lightweight midnight-blue tint + warm HQ floodlight pools during Night Operations
  if (state.missionState?.isNight) {
    ctx.fillStyle = 'rgba(7, 14, 38, 0.45)';
    ctx.fillRect(0, 0, W, H);
    const flood = ctx.createRadialGradient(42, 24, 2, 42, 24, 30);
    flood.addColorStop(0, 'rgba(254, 240, 138, 0.28)');
    flood.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = flood;
    ctx.fillRect(12, 0, 60, H);
  }
}

/* 16-Bit Exterior Operations HQ Compound Renderer & Lightweight Ambient Loop */
let hqAnimTick = 0;
let hqAnimInterval = null;

export function startHqAnimation() {
  if (hqAnimInterval !== null) return;
  hqAnimInterval = setInterval(() => {
    hqAnimTick = (hqAnimTick + 1) % 160;
    renderHqCompoundCanvas();
  }, 320);
}

export function stopHqAnimation() {
  if (hqAnimInterval !== null) {
    clearInterval(hqAnimInterval);
    hqAnimInterval = null;
  }
}

/**
 * Draws a crisp waving flag atop a flagpole at (poleX, topY).
 */
function drawWavingFlag(ctx, poleX, topY, poleHeight, primaryCol, accentCol, tick, litBase = false) {
  // Subtle uplight cone at base for Level 3-4
  if (litBase) {
    ctx.fillStyle = 'rgba(253, 224, 71, 0.16)';
    ctx.fillRect(poleX - 3, topY + poleHeight - 10, 7, 10);
    ctx.fillStyle = 'rgba(253, 224, 71, 0.28)';
    ctx.fillRect(poleX - 1, topY + poleHeight - 2, 3, 2);
  }
  // Pole & finial
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(poleX, topY, 1, poleHeight);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(poleX, topY - 1, 1, 1);

  // Gentle 4-phase wave
  const wave = tick % 4;
  const dy1 = wave === 1 ? -1 : wave === 3 ? 1 : 0;
  const dy2 = wave === 2 ? -1 : wave === 0 ? 1 : 0;

  ctx.fillStyle = primaryCol;
  ctx.fillRect(poleX + 1, topY + 1, 4, 5);
  ctx.fillRect(poleX + 5, topY + 1 + dy1, 4, 5);
  ctx.fillRect(poleX + 9, topY + 1 + dy2, 3, 4);

  // Accent stripe / canton
  ctx.fillStyle = accentCol;
  ctx.fillRect(poleX + 1, topY + 1, 3, 2);
  ctx.fillRect(poleX + 5, topY + 3 + dy1, 4, 1);
  ctx.fillRect(poleX + 9, topY + 3 + dy2, 3, 1);
}

/**
 * Draws a small 16-bit 4x4 Trail ATV parked in the compound yard.
 */
function drawYardAtv(ctx, x, y) {
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x, y + 7, 14, 2);
  // Tires
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(x + 1, y + 4, 4, 4);
  ctx.fillRect(x + 9, y + 4, 4, 4);
  ctx.fillStyle = '#475569';
  ctx.fillRect(x + 2, y + 5, 2, 2);
  ctx.fillRect(x + 10, y + 5, 2, 2);
  // Chassis & fenders (SAR amber)
  ctx.fillStyle = '#d97706';
  ctx.fillRect(x + 1, y + 2, 12, 3);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(x + 2, y + 1, 9, 2);
  // Seat & handlebars
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(x + 5, y + 1, 4, 2);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(x + 10, y - 1, 1, 3);
  ctx.fillRect(x + 9, y - 1, 3, 1);
  // Headlight
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(x + 12, y + 2, 1, 1);
}

/**
 * Draws a Thermal Recon Drone resting on a marked mini launch pad with blinking LED.
 */
function drawYardDronePad(ctx, x, y, tick) {
  // Pad
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(x, y, 14, 10);
  ctx.fillStyle = '#334155';
  ctx.fillRect(x + 1, y + 1, 12, 8);
  // Yellow corner ticks
  ctx.fillStyle = '#facc15';
  ctx.fillRect(x + 1, y + 1, 2, 1); ctx.fillRect(x + 11, y + 1, 2, 1);
  ctx.fillRect(x + 1, y + 8, 2, 1); ctx.fillRect(x + 11, y + 8, 2, 1);
  // Quadcopter arms & rotors
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(x + 3, y + 3, 8, 1);
  ctx.fillRect(x + 3, y + 6, 8, 1);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(x + 2, y + 2, 3, 2);
  ctx.fillRect(x + 9, y + 2, 3, 2);
  ctx.fillRect(x + 2, y + 6, 3, 2);
  ctx.fillRect(x + 9, y + 6, 3, 2);
  // Center body & blinking green status LED
  ctx.fillStyle = '#475569';
  ctx.fillRect(x + 5, y + 3, 4, 4);
  ctx.fillStyle = tick % 4 < 2 ? '#22c55e' : '#14532d';
  ctx.fillRect(x + 6, y + 4, 2, 2);
}

/**
 * Draws the Foreground Parked Dispatch Truck / Response Rig (Zone 1 — Bottom-Left).
 * Upgrades visually across HQ Levels 1-4 and when 4WD Command Truck equipment is owned.
 */
function drawParkedTruck(ctx, lvl, ownsCmdTruck, hasReports, tick) {
  const strobeOn = hasReports && (tick % 4 < 2);
  const headlightBlink = hasReports && (tick % 6 < 2);
  const x = 10;
  const y = 114;

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(x + 1, y + 24, lvl >= 4 ? 62 : 52, 4);

  if (lvl === 1) {
    // Beat-up rusted pickup truck
    ctx.fillStyle = '#7c3a22'; ctx.fillRect(x + 2, y + 12, 26, 10); // bed
    ctx.fillStyle = '#5c2b19'; ctx.fillRect(x + 4, y + 13, 22, 2);  // bed lip
    ctx.fillStyle = '#9a4a2c'; ctx.fillRect(x + 26, y + 6, 20, 16); // cab
    ctx.fillStyle = '#b45309'; ctx.fillRect(x + 29, y + 13, 9, 7);  // mismatched door patch
    ctx.fillStyle = '#93c5fd'; ctx.fillRect(x + 30, y + 8, 13, 5);  // windshield/side window
    ctx.fillStyle = '#7c3a22'; ctx.fillRect(x + 46, y + 12, 8, 10); // hood
    ctx.fillStyle = '#475569'; ctx.fillRect(x + 1, y + 19, 4, 2);   // rear bumper
    ctx.fillRect(x + 53, y + 19, 3, 2);                             // front bumper
    // Single amber roof beacon
    ctx.fillStyle = strobeOn ? '#facc15' : '#92400e';
    ctx.fillRect(x + 34, y + 4, 4, 2);
    if (strobeOn) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.32)';
      ctx.fillRect(x + 31, y + 2, 10, 5);
    }
    // Wheels
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x + 9, y + 19, 9, 7);
    ctx.fillRect(x + 40, y + 19, 9, 7);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(x + 12, y + 21, 3, 3);
    ctx.fillRect(x + 43, y + 21, 3, 3);
    // Headlight
    ctx.fillStyle = headlightBlink ? '#fef08a' : '#ca8a04';
    ctx.fillRect(x + 53, y + 14, 2, 3);
  } else if (lvl === 2) {
    // Clean 4x4 SAR utility pickup with camper shell
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(x + 2, y + 6, 25, 9);   // white gear shell
    ctx.fillStyle = '#dc2626'; ctx.fillRect(x + 2, y + 13, 25, 9);  // red lower bed
    ctx.fillStyle = '#dc2626'; ctx.fillRect(x + 27, y + 6, 19, 16); // cab
    ctx.fillStyle = '#facc15'; ctx.fillRect(x + 2, y + 15, 48, 2);  // SAR gold stripe
    ctx.fillStyle = '#bae6fd'; ctx.fillRect(x + 30, y + 8, 13, 5);  // cab window
    ctx.fillStyle = '#b91c1c'; ctx.fillRect(x + 46, y + 12, 9, 10); // hood
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(x + 1, y + 19, 4, 2);
    ctx.fillRect(x + 54, y + 19, 3, 2);
    // Roof lightbar
    ctx.fillStyle = strobeOn ? '#fbbf24' : '#78350f';
    ctx.fillRect(x + 32, y + 4, 8, 2);
    if (strobeOn) {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.32)';
      ctx.fillRect(x + 29, y + 2, 14, 5);
    }
    // Wheels
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x + 9, y + 19, 9, 7);
    ctx.fillRect(x + 41, y + 19, 9, 7);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x + 12, y + 21, 3, 3);
    ctx.fillRect(x + 44, y + 21, 3, 3);
    ctx.fillStyle = headlightBlink ? '#fef9c3' : '#eab308';
    ctx.fillRect(x + 54, y + 14, 2, 3);
  } else if (lvl === 3) {
    // Marked County SAR Response Rig (utility rescue truck)
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(x + 2, y + 4, 30, 18);  // equipment box
    ctx.fillStyle = '#334155'; ctx.fillRect(x + 5, y + 12, 10, 8);  // locker 1
    ctx.fillStyle = '#334155'; ctx.fillRect(x + 18, y + 12, 10, 8); // locker 2
    ctx.fillStyle = '#dc2626'; ctx.fillRect(x + 2, y + 8, 30, 3);   // red rescue band
    ctx.fillStyle = '#facc15'; ctx.fillRect(x + 2, y + 11, 52, 1);  // amber trim
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(x + 32, y + 6, 16, 16); // cab
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(x + 35, y + 8, 11, 5);  // cab glass
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(x + 48, y + 12, 8, 10); // hood
    // Lightbar
    ctx.fillStyle = strobeOn ? '#f59e0b' : '#78350f';
    ctx.fillRect(x + 35, y + 4, 4, 2);
    ctx.fillStyle = strobeOn ? '#ef4444' : '#7f1d1d';
    ctx.fillRect(x + 39, y + 4, 5, 2);
    if (strobeOn) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
      ctx.fillRect(x + 32, y + 1, 15, 6);
    }
    // Wheels
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x + 10, y + 19, 10, 7);
    ctx.fillRect(x + 42, y + 19, 10, 7);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x + 13, y + 21, 4, 3);
    ctx.fillRect(x + 45, y + 21, 4, 3);
    ctx.fillStyle = headlightBlink ? '#fef9c3' : '#facc15';
    ctx.fillRect(x + 55, y + 14, 2, 3);
  } else {
    // Level 4: Heavy-Duty Mobile Incident Command Rig
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(x + 1, y + 2, 44, 20);  // command body
    ctx.fillStyle = '#0f172a'; ctx.fillRect(x + 1, y + 12, 60, 4);  // dark tactical band
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(x + 1, y + 11, 60, 2);  // gold command stripe
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(x + 6, y + 5, 12, 5);   // command window 1
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(x + 22, y + 5, 14, 5);  // command window 2
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(x + 45, y + 5, 16, 17); // heavy cab
    ctx.fillStyle = '#7dd3fc'; ctx.fillRect(x + 48, y + 7, 11, 5);  // windshield
    // Rooftop comms antenna & dual strobes
    ctx.fillStyle = '#94a3b8'; ctx.fillRect(x + 12, y - 4, 1, 6);
    ctx.fillStyle = strobeOn ? '#ef4444' : '#7f1d1d';
    ctx.fillRect(x + 4, y, 5, 2);
    ctx.fillStyle = strobeOn ? '#facc15' : '#78350f';
    ctx.fillRect(x + 48, y + 3, 7, 2);
    if (strobeOn) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.3)';
      ctx.fillRect(x + 45, y + 1, 13, 5);
    }
    // Triple heavy axles
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x + 8, y + 19, 9, 7);
    ctx.fillRect(x + 20, y + 19, 9, 7);
    ctx.fillRect(x + 47, y + 19, 10, 7);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x + 11, y + 21, 3, 3);
    ctx.fillRect(x + 23, y + 21, 3, 3);
    ctx.fillRect(x + 50, y + 21, 4, 3);
    ctx.fillStyle = headlightBlink ? '#ffffff' : '#fef08a';
    ctx.fillRect(x + 60, y + 15, 2, 3);
  }

  // Owned 4WD Command Truck visual upgrade overlay (bullbar, rack, headlight beam)
  if (ownsCmdTruck) {
    const frontX = lvl >= 4 ? x + 61 : x + 56;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(frontX, y + 13, 3, 8); // heavy steel bullbar
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(x + 8, y + 3, 18, 1);  // tactical roof rack bar
    if (headlightBlink) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.22)';
      ctx.fillRect(frontX + 3, y + 12, 10, 7);
    }
  }
}

/**
 * Draws the Main Operations Building (Zone 2 — Top-Left, Levels 1-4).
 */
function drawMainOperationsBuilding(ctx, lvl, tick) {
  const beaconOn = tick % 6 < 3;

  if (lvl === 1) {
    // Level 1: Crooked wooden shack with patched roof, tin chimney & leaning antenna
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fillRect(10, 72, 56, 3);
    // Leaning antenna
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(19, 32, 1, 16);
    ctx.fillRect(18, 30, 1, 4);
    ctx.fillStyle = beaconOn ? '#ef4444' : '#7f1d1d';
    ctx.fillRect(18, 28, 2, 2);
    // Tin chimney + soft smoke puff
    ctx.fillStyle = '#64748b';
    ctx.fillRect(53, 38, 4, 10);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.fillRect(54 + (tick % 3), 34 - (tick % 4), 3, 2);
    // Patched uneven roof
    ctx.fillStyle = '#334155';
    ctx.fillRect(10, 46, 54, 5);
    ctx.fillRect(14, 43, 46, 4);
    ctx.fillStyle = '#64748b'; // tin patch
    ctx.fillRect(26, 44, 14, 4);
    // Weathered wooden walls
    ctx.fillStyle = '#7c4d2b';
    ctx.fillRect(13, 51, 48, 22);
    ctx.fillStyle = '#5c371d';
    for (let py = 55; py < 73; py += 4) ctx.fillRect(13, py, 48, 1);
    // Door & warm lantern window
    ctx.fillStyle = '#452815'; ctx.fillRect(20, 58, 9, 15);
    ctx.fillStyle = '#fbbf24'; ctx.fillRect(27, 65, 1, 1);
    ctx.fillStyle = '#1e293b'; ctx.fillRect(36, 56, 16, 10);
    ctx.fillStyle = '#fbbf24'; ctx.fillRect(38, 58, 12, 6);
    ctx.fillStyle = '#7c4d2b'; ctx.fillRect(43, 58, 2, 6);
  } else if (lvl === 2) {
    // Level 2: Reinforced timber cabin with green metal roof & straight radio mast
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.fillRect(8, 72, 62, 3);
    // Radio mast + beacon
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(60, 26, 2, 20);
    ctx.fillRect(57, 32, 8, 1);
    ctx.fillStyle = beaconOn ? '#ef4444' : '#7f1d1d';
    ctx.fillRect(60, 24, 2, 2);
    // Pitched green metal roof
    ctx.fillStyle = '#14532d';
    ctx.fillRect(8, 45, 60, 5);
    ctx.fillStyle = '#166534';
    ctx.fillRect(12, 41, 52, 5);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(16, 40, 44, 2);
    // Reinforced log walls
    ctx.fillStyle = '#854d0e';
    ctx.fillRect(11, 50, 54, 23);
    ctx.fillStyle = '#713f12';
    for (let py = 53; py < 73; py += 3) ctx.fillRect(11, py, 54, 1);
    // Door & dual lit windows
    ctx.fillStyle = '#422006'; ctx.fillRect(33, 58, 10, 15);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(16, 55, 12, 9);
    ctx.fillRect(48, 55, 12, 9);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(18, 57, 8, 5);
    ctx.fillRect(50, 57, 8, 5);
  } else if (lvl === 3) {
    // Level 3: Modern metal/brick County SAR Outpost with garage bays & comms dish
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(6, 72, 66, 3);
    // Comms dish + mast
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(20, 37, 2, 6);
    ctx.fillRect(17, 34, 8, 3);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(18, 33, 6, 2);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(62, 24, 2, 19);
    ctx.fillStyle = beaconOn ? '#f59e0b' : '#78350f';
    ctx.fillRect(62, 22, 2, 2);
    // Outpost building
    ctx.fillStyle = '#1e293b'; ctx.fillRect(7, 42, 64, 4);  // roof fascia
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(8, 46, 62, 12); // upper steel cladding
    ctx.fillStyle = '#991b1b'; ctx.fillRect(8, 58, 62, 15); // lower brick band
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(8, 57, 62, 1);  // gold accent line
    // Office window & twin equipment bays
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(12, 49, 16, 6);
    ctx.fillStyle = '#334155';
    ctx.fillRect(34, 58, 15, 15);
    ctx.fillRect(52, 58, 15, 15);
    ctx.fillStyle = '#475569';
    for (let sy = 60; sy < 72; sy += 3) {
      ctx.fillRect(35, sy, 13, 1);
      ctx.fillRect(53, sy, 13, 1);
    }
    ctx.fillStyle = '#1e293b'; ctx.fillRect(14, 61, 10, 12); // entry door
  } else {
    // Level 4: Regional Incident Command Center with illuminated signage & tall comms tower
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fillRect(5, 72, 70, 3);
    // Tall lattice comms tower
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(63, 14, 1, 24);
    ctx.fillRect(67, 14, 1, 24);
    for (let ty = 17; ty < 37; ty += 4) ctx.fillRect(63, ty, 5, 1);
    ctx.fillStyle = beaconOn ? '#ef4444' : '#7f1d1d';
    ctx.fillRect(64, 12, 3, 2);
    if (beaconOn) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.32)';
      ctx.fillRect(62, 10, 7, 5);
    }
    // Multi-story regional HQ
    ctx.fillStyle = '#0f172a'; ctx.fillRect(5, 37, 68, 5);  // dark crown
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(14, 39, 34, 2); // illuminated HQ signage bar
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(6, 42, 66, 31); // concrete facade
    ctx.fillStyle = '#0284c7'; ctx.fillRect(10, 45, 58, 8); // panoramic command glass
    ctx.fillStyle = '#7dd3fc'; ctx.fillRect(12, 46, 22, 3);
    ctx.fillRect(40, 46, 22, 3);
    // 3 lower bays
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(10, 57, 17, 16);
    ctx.fillRect(30, 57, 17, 16);
    ctx.fillRect(50, 57, 17, 16);
    ctx.fillStyle = '#334155';
    for (let sy = 59; sy < 72; sy += 3) {
      ctx.fillRect(11, sy, 15, 1);
      ctx.fillRect(31, sy, 15, 1);
      ctx.fillRect(51, sy, 15, 1);
    }
  }
}

/**
 * Draws the Open Crew Garage / Lounge cutaway (Zone 3 — Top-Right, Levels 1-4).
 */
function drawCrewGarageLounge(ctx, lvl, tick) {
  const tvGlow = tick % 4 === 0 ? '#38bdf8' : tick % 4 === 1 ? '#60a5fa' : tick % 4 === 2 ? '#93c5fd' : '#fde68a';

  if (lvl === 1) {
    // Level 1: Makeshift open lean-to / blue tarp shelter with folding chairs & cooler
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(88, 72, 64, 3);
    // Wooden corner posts
    ctx.fillStyle = '#78350f';
    ctx.fillRect(90, 50, 3, 23);
    ctx.fillRect(148, 52, 3, 21);
    // Slanted blue tarp roof
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(87, 46, 66, 5);
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(88, 48, 64, 3);
    // Folding camp chairs
    ctx.fillStyle = '#475569';
    ctx.fillRect(98, 63, 8, 9);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(99, 64, 6, 4);
    ctx.fillStyle = '#475569';
    ctx.fillRect(132, 63, 8, 9);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(133, 64, 6, 4);
    // Red & white cooler + wooden crate
    ctx.fillStyle = '#dc2626'; ctx.fillRect(114, 66, 11, 6);
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(114, 65, 11, 2);
    ctx.fillStyle = '#92400e'; ctx.fillRect(126, 67, 5, 5);
  } else if (lvl === 2) {
    // Level 2: Covered timber garage bay with couch, flickering CRT TV & gear rack
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.fillRect(86, 72, 68, 3);
    // Timber roof & shell
    ctx.fillStyle = '#14532d'; ctx.fillRect(86, 43, 68, 5);
    ctx.fillStyle = '#854d0e'; ctx.fillRect(88, 48, 64, 25);
    // Open bay cutaway interior
    ctx.fillStyle = '#1c1917'; ctx.fillRect(92, 51, 56, 22);
    // Cozy couch
    ctx.fillStyle = '#9a3412'; ctx.fillRect(95, 62, 22, 9);
    ctx.fillStyle = '#c2410c'; ctx.fillRect(97, 63, 18, 4);
    // Small flickering CRT TV on stand
    ctx.fillStyle = '#475569'; ctx.fillRect(122, 64, 10, 7);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(121, 56, 12, 9);
    ctx.fillStyle = tvGlow;    ctx.fillRect(123, 58, 8, 5);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.fillRect(118, 64, 18, 8);
    // Wall gear rack
    ctx.fillStyle = '#475569'; ctx.fillRect(137, 53, 9, 16);
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(139, 55, 5, 3);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(139, 60, 5, 5);
  } else if (lvl === 3) {
    // Level 3: Open-door metal crew garage/lounge with couches, TV & pool table
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(84, 72, 72, 3);
    ctx.fillStyle = '#1e293b'; ctx.fillRect(84, 41, 72, 4);
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(86, 45, 68, 28);
    // Open garage cutaway
    ctx.fillStyle = '#17202b'; ctx.fillRect(89, 49, 62, 24);
    ctx.fillStyle = '#334155'; ctx.fillRect(89, 49, 62, 3); // rolled-up door header
    // Couch
    ctx.fillStyle = '#475569'; ctx.fillRect(92, 62, 18, 9);
    ctx.fillStyle = '#64748b'; ctx.fillRect(94, 63, 14, 4);
    // Wall-mounted flickering TV
    ctx.fillStyle = '#0f172a'; ctx.fillRect(112, 53, 18, 9);
    ctx.fillStyle = tvGlow;    ctx.fillRect(114, 55, 14, 5);
    // Green-felt pool table
    ctx.fillStyle = '#78350f'; ctx.fillRect(116, 65, 22, 7);
    ctx.fillStyle = '#15803d'; ctx.fillRect(118, 66, 18, 4);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(122, 67, 1, 1);
    ctx.fillStyle = '#facc15'; ctx.fillRect(129, 67, 1, 1);
    ctx.fillStyle = '#ef4444'; ctx.fillRect(131, 68, 1, 1);
    // Gear lockers right
    ctx.fillStyle = '#334155'; ctx.fillRect(142, 54, 7, 18);
  } else {
    // Level 4: Bright regional crew lounge with couches, big-screen TV, pool table & coffee counter
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fillRect(82, 72, 75, 3);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(82, 39, 75, 4);
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(84, 43, 71, 30);
    // Bright lit interior cutaway
    ctx.fillStyle = '#1e293b'; ctx.fillRect(87, 46, 65, 27);
    ctx.fillStyle = '#fef08a'; ctx.fillRect(92, 47, 55, 2); // warm overhead LED strip
    // Plush couch
    ctx.fillStyle = '#334155'; ctx.fillRect(89, 62, 17, 10);
    ctx.fillStyle = '#0284c7'; ctx.fillRect(91, 63, 13, 4);
    // Big-screen flickering TV
    ctx.fillStyle = '#090c10'; ctx.fillRect(108, 51, 22, 10);
    ctx.fillStyle = tvGlow;    ctx.fillRect(110, 53, 18, 6);
    // Pool table
    ctx.fillStyle = '#78350f'; ctx.fillRect(110, 65, 22, 7);
    ctx.fillStyle = '#16a34a'; ctx.fillRect(112, 66, 18, 4);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(115, 67, 1, 1);
    ctx.fillStyle = '#facc15'; ctx.fillRect(123, 67, 1, 1);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(125, 68, 1, 1);
    // Coffee counter / espresso bar
    ctx.fillStyle = '#92400e'; ctx.fillRect(136, 62, 14, 10);
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(136, 61, 14, 2); // counter top
    ctx.fillStyle = '#475569'; ctx.fillRect(142, 56, 6, 5);   // espresso machine
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(138, 59, 2, 2);   // coffee mug
    if (tick % 4 < 2) {
      ctx.fillStyle = 'rgba(248, 250, 252, 0.55)';
      ctx.fillRect(138, 57, 1, 1);
    }
  }
}

/**
 * Draws the Standalone County Sign & Flagpole (Zone 4 — Bottom-Right, Levels 1-4).
 */
function drawCountySignZone(ctx, lvl, tick) {
  if (lvl === 1) {
    // Level 1: Weathered crooked wooden county sign on posts + swaying scrub pine
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fillRect(96, 143, 38, 3);
    // Leaning posts
    ctx.fillStyle = '#5c3a21';
    ctx.fillRect(102, 128, 3, 16);
    ctx.fillRect(126, 129, 3, 15);
    // Crooked wooden sign board
    ctx.fillStyle = '#7c4d2b';
    ctx.fillRect(96, 118, 36, 12);
    ctx.fillStyle = '#a16207';
    ctx.fillRect(98, 120, 32, 8);
    // Weathered lettering bars
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(102, 122, 18, 1);
    ctx.fillRect(104, 125, 22, 1);
    // Gentle swaying scrub pine beside sign
    const sway = tick % 8 < 4 ? 0 : 1;
    drawPixelPine(ctx, 142 + sway, 138, false, false);
  } else if (lvl === 2) {
    // Level 2: Painted wooden county sign + flagpole with gently waving flag
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fillRect(94, 143, 52, 3);
    ctx.fillStyle = '#5c3a21';
    ctx.fillRect(99, 130, 3, 14);
    ctx.fillRect(125, 130, 3, 14);
    ctx.fillStyle = '#14532d'; ctx.fillRect(94, 117, 38, 14);
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(95, 118, 36, 1); ctx.fillRect(95, 129, 36, 1);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(100, 121, 24, 2);
    ctx.fillRect(103, 125, 18, 2);
    drawWavingFlag(ctx, 140, 102, 42, '#1d4ed8', '#facc15', tick, false);
  } else if (lvl === 3) {
    // Level 3: Stone-base county sign + uplighted flagpole
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.fillRect(92, 144, 56, 3);
    // Masonry stone base
    ctx.fillStyle = '#64748b'; ctx.fillRect(94, 134, 38, 10);
    ctx.fillStyle = '#94a3b8'; ctx.fillRect(96, 136, 10, 3); ctx.fillRect(110, 136, 12, 3); ctx.fillRect(102, 140, 14, 3);
    // Clean county plaque
    ctx.fillStyle = '#1e293b'; ctx.fillRect(95, 119, 36, 15);
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(96, 120, 34, 1);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(100, 124, 26, 2);
    ctx.fillRect(104, 128, 18, 2);
    drawWavingFlag(ctx, 141, 100, 44, '#0284c7', '#fbbf24', tick, true);
  } else {
    // Level 4: Illuminated stone County Seal monument flanked by dual flagpoles
    ctx.fillStyle = 'rgba(0,0,0,0.36)';
    ctx.fillRect(88, 144, 66, 3);
    // Warm floodlight glow
    ctx.fillStyle = 'rgba(253, 224, 71, 0.16)';
    ctx.fillRect(101, 118, 38, 26);
    // Dressed stone monument
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(102, 134, 36, 10);
    ctx.fillStyle = '#94a3b8'; ctx.fillRect(100, 141, 40, 3);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(104, 119, 32, 15);
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(104, 119, 32, 1);
    // Gold County Seal emblem
    ctx.fillStyle = '#facc15'; ctx.fillRect(107, 123, 6, 6);
    ctx.fillStyle = '#0284c7'; ctx.fillRect(108, 124, 4, 4);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(116, 123, 17, 2);
    ctx.fillRect(116, 127, 14, 2);
    // Dual waving flagpoles
    drawWavingFlag(ctx, 94, 100, 44, '#1d4ed8', '#facc15', tick, true);
    drawWavingFlag(ctx, 145, 100, 44, '#dc2626', '#f8fafc', tick + 2, true);
  }
}

/**
 * Renders the 16-bit Exterior Operations HQ Compound (160x192) with 4-tier progression,
 * owned vehicles/drones, hanging-out crew sprites, and lightweight ambient animations.
 */
export function renderHqCompoundCanvas() {
  const canvas = document.getElementById('hq-interior-canvas');
  if (!canvas || !state.commanderState) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;  // 160
  const H = canvas.height; // 192
  const lvl = state.commanderState.station?.level || 1;
  const hasReports = (state.dispatchReports?.length || 0) > 0;
  const ownsAtv = hasEquipment('trail_atv');
  const ownsDrone = hasEquipment('thermal_drone');
  const ownsCmdTruck = hasEquipment('command_truck');

  // 1. Alpine Sky Gradient
  ctx.fillStyle = '#14263f'; ctx.fillRect(0, 0, W, 12);
  ctx.fillStyle = '#1d3759'; ctx.fillRect(0, 12, W, 12);
  ctx.fillStyle = '#294c76'; ctx.fillRect(0, 24, W, 11);
  ctx.fillStyle = '#3d6692'; ctx.fillRect(0, 35, W, 10);

  // Slow-drifting distant clouds
  const cloudSpots = [
    { base: 14, y: 7, w: 18 },
    { base: 74, y: 13, w: 22 },
    { base: 132, y: 8, w: 16 }
  ];
  cloudSpots.forEach((c) => {
    const cx = Math.floor((c.base + hqAnimTick) % (W + 30)) - 22;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.22)';
    ctx.fillRect(cx, c.y + 2, c.w, 3);
    ctx.fillStyle = 'rgba(241, 245, 249, 0.34)';
    ctx.fillRect(cx + 3, c.y, c.w - 6, 3);
  });

  // 2. Distant Snow-Capped Mountain Peaks
  const drawMountain = (peakX, peakY, halfW, baseCol, snowH) => {
    const baseY = 46;
    for (let y = peakY; y <= baseY; y++) {
      const frac = (y - peakY) / Math.max(1, baseY - peakY);
      const span = Math.max(1, Math.floor(frac * halfW));
      ctx.fillStyle = (y - peakY) < snowH ? '#e2e8f0' : baseCol;
      ctx.fillRect(peakX - span, y, span * 2, 1);
    }
  };
  drawMountain(28, 18, 34, '#243b55', 6);
  drawMountain(82, 14, 42, '#1e324a', 7);
  drawMountain(138, 19, 36, '#243b55', 6);

  // 3. Back Forest Treeline
  ctx.fillStyle = '#132a1d';
  ctx.fillRect(0, 40, W, 12);
  for (let px = 4; px < W; px += 11) {
    drawPixelPine(ctx, px, 45 + (px % 3), false, false);
  }

  // 4. Compound Yard & Driveway (upgrades by HQ Level 1-4)
  if (lvl === 1) {
    ctx.fillStyle = '#244225'; ctx.fillRect(0, 48, W, H - 48); // wild grass edges
    ctx.fillStyle = '#5a4a3a'; ctx.fillRect(6, 56, W - 12, H - 62); // dirt/gravel yard
    ctx.fillStyle = '#6c5a47'; ctx.fillRect(10, 102, 76, 52); // driveway pad
    // Gravel specks
    ctx.fillStyle = '#483b2e';
    for (let gx = 12; gx < 148; gx += 13) {
      ctx.fillRect(gx, 78 + (gx % 11), 2, 1);
      ctx.fillRect(gx + 5, 118 + (gx % 17), 2, 1);
    }
  } else if (lvl === 2) {
    ctx.fillStyle = '#244225'; ctx.fillRect(0, 48, W, H - 48);
    ctx.fillStyle = '#6b645c'; ctx.fillRect(5, 54, W - 10, H - 58); // graded gravel
    ctx.fillStyle = '#7c756c'; ctx.fillRect(8, 100, W - 16, 56);
    // Timber fence posts along back line
    ctx.fillStyle = '#5c3a21';
    for (let fx = 6; fx < W - 4; fx += 14) ctx.fillRect(fx, 49, 2, 5);
    ctx.fillRect(6, 51, W - 12, 1);
  } else if (lvl === 3) {
    ctx.fillStyle = '#1f3a24'; ctx.fillRect(0, 48, W, H - 48);
    ctx.fillStyle = '#2c3746'; ctx.fillRect(4, 54, W - 8, H - 58); // paved asphalt
    ctx.fillStyle = '#384659'; ctx.fillRect(7, 98, W - 14, 60);
    // Crisp concrete border & dashed lane striping
    ctx.fillStyle = '#64748b'; ctx.fillRect(4, 54, W - 8, 2);
    ctx.fillStyle = '#eab308';
    for (let lx = 10; lx < 82; lx += 10) ctx.fillRect(lx, 148, 6, 1);
  } else {
    ctx.fillStyle = '#1b3320'; ctx.fillRect(0, 48, W, H - 48);
    ctx.fillStyle = '#222d3c'; ctx.fillRect(3, 52, W - 6, H - 54); // regional tarmac
    ctx.fillStyle = '#2f3d50'; ctx.fillRect(6, 94, W - 12, 66);
    // Yellow safety perimeter & lane lines
    ctx.fillStyle = '#facc15';
    ctx.fillRect(6, 94, W - 12, 1);
    for (let lx = 10; lx < 84; lx += 10) ctx.fillRect(lx, 149, 6, 1);
    // Painted Regional Helipad ('H') in center yard
    ctx.fillStyle = '#1e293b'; ctx.fillRect(58, 79, 22, 15);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(59, 80, 20, 1); ctx.fillRect(59, 92, 20, 1);
    ctx.fillRect(65, 83, 2, 7); ctx.fillRect(71, 83, 2, 7); ctx.fillRect(65, 86, 8, 1);
  }

  // 5. Render the 4 Exterior Compound Zones
  drawMainOperationsBuilding(ctx, lvl, hqAnimTick);
  drawCrewGarageLounge(ctx, lvl, hqAnimTick);
  drawParkedTruck(ctx, lvl, ownsCmdTruck, hasReports, hqAnimTick);
  drawCountySignZone(ctx, lvl, hqAnimTick);

  // 6. Dynamic Owned Vehicles in Compound Yard
  if (ownsAtv) {
    drawYardAtv(ctx, 88, 79);
  }
  if (ownsDrone) {
    drawYardDronePad(ctx, lvl >= 4 ? 38 : 66, 80, hqAnimTick);
  }

  // 7. Tiny 16-bit Crew Sprites hanging out near Crew Garage & Truck (capped at 5)
  const crewSpots = [
    [106, 79],
    [122, 81],
    [138, 79],
    [70, 134],
    [14, 82]
  ];
  const roster = Array.isArray(state.commanderState.roster) ? state.commanderState.roster : [];
  roster.slice(0, crewSpots.length).forEach((member, idx) => {
    const [cx, cy] = crewSpots[idx];
    const isPro = member.type === 'employee';
    drawPixelResponder(ctx, cx, cy, isPro ? '#0284c7' : '#ea580c', isPro ? '#f8fafc' : '#facc15');
  });
}

// Preserve backwards-compatible export name used by ui.js
export const renderHqInteriorCanvas = renderHqCompoundCanvas;

import { state } from '../state.js';
import { drawPixelPine } from './searchMapCanvas.js';

/* =======================================================
   16-BIT HQ STAGING AREA & INTERIOR CANVAS RENDERERS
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
  const injuredVols = state.commanderState.roster.filter((v) => v.status === 'injured');

  atHqVols.slice(0, 10).forEach((vol, idx) => {
    const col = idx % 5;
    const row = Math.floor(idx / 5);
    const vx = 84 + col * 11;
    const vy = 16 + row * 11;
    const isPro = vol.type === 'employee';
    drawPixelResponder(ctx, vx, vy, isPro ? '#0284c7' : '#ea580c', isPro ? '#f8fafc' : '#facc15');
  });

  injuredVols.slice(0, 3).forEach((vol, idx) => {
    const mx = 118 + idx * 10;
    const my = 28;
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(mx, my, 8, 5);
    ctx.fillStyle = '#ef4444'; ctx.fillRect(mx + 3, my + 1, 2, 3);
  });

  const hqLabel = document.getElementById('staging-hq-label');
  const volLabel = document.getElementById('staging-vol-count');
  if (hqLabel) hqLabel.textContent = `HQ STAGING: ${state.commanderState.station.name}`;
  if (volLabel) volLabel.textContent = `${atHqVols.length} AT HQ`;
}

/* 16-Bit Operations HQ Interior Renderer & Subtle Animation Loop */
let hqAnimTick = 0;
let hqAnimInterval = null;

export function startHqAnimation() {
  if (hqAnimInterval !== null) return;
  hqAnimInterval = setInterval(() => {
    hqAnimTick = (hqAnimTick + 1) % 24;
    renderHqInteriorCanvas();
  }, 320);
}

export function stopHqAnimation() {
  if (hqAnimInterval !== null) {
    clearInterval(hqAnimInterval);
    hqAnimInterval = null;
  }
}

export function renderHqInteriorCanvas() {
  const canvas = document.getElementById('hq-interior-canvas');
  if (!canvas || !state.commanderState) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;  // 160
  const H = canvas.height; // 192
  const lvl = state.commanderState.station?.level || 1;

  // Walls & floor theme by HQ Level
  const wallColor = lvl === 1 ? '#3b2b20' : lvl === 2 ? '#4a3525' : lvl === 3 ? '#263240' : '#1b2636';
  const plankColor = lvl === 1 ? '#2e2118' : lvl === 2 ? '#3d2b1d' : lvl === 3 ? '#1e293b' : '#141d2b';
  const floorColor = lvl === 1 ? '#261c15' : lvl === 2 ? '#33251b' : lvl === 3 ? '#1e252e' : '#17202b';

  ctx.fillStyle = wallColor;
  ctx.fillRect(0, 0, W, 112);
  ctx.fillStyle = plankColor;
  for (let y = 12; y < 112; y += 14) ctx.fillRect(0, y, W, 2);

  ctx.fillStyle = floorColor;
  ctx.fillRect(0, 112, W, H - 112);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 126; y < H; y += 16) ctx.fillRect(0, y, W, 1);

  // Top-Left: Wall Corkboard & County Emergency Phone
  ctx.fillStyle = '#5c3a21'; ctx.fillRect(10, 14, 58, 40);
  ctx.fillStyle = '#b07d4f'; ctx.fillRect(13, 17, 52, 34);
  ctx.fillStyle = '#f8fafc'; ctx.fillRect(17, 21, 14, 11);
  ctx.fillStyle = '#fef08a'; ctx.fillRect(35, 22, 12, 10);
  ctx.fillStyle = '#fca5a5'; ctx.fillRect(50, 21, 11, 13);
  ctx.fillStyle = '#cbd5e1'; ctx.fillRect(20, 36, 22, 10);
  // County Phone mounted beside corkboard
  ctx.fillStyle = '#dc2626'; ctx.fillRect(70, 26, 7, 14);
  ctx.fillStyle = '#991b1b'; ctx.fillRect(71, 29, 5, 8);

  // Top-Right: Radio Console
  ctx.fillStyle = '#1e293b'; ctx.fillRect(88, 22, 62, 42);
  ctx.fillStyle = '#334155'; ctx.fillRect(91, 25, 56, 24);
  ctx.fillStyle = '#0f172a'; ctx.fillRect(94, 28, 24, 12);
  ctx.fillStyle = '#10b981'; ctx.fillRect(96, 31, 20, 3);
  // Blinking Radio LEDs
  ctx.fillStyle = hqAnimTick % 4 < 2 ? '#22c55e' : '#14532d';
  ctx.fillRect(124, 30, 3, 3);
  ctx.fillStyle = hqAnimTick % 6 < 3 ? '#f59e0b' : '#78350f';
  ctx.fillRect(131, 30, 3, 3);
  ctx.fillStyle = '#64748b'; ctx.fillRect(124, 38, 18, 8);

  // Bottom-Left: Computer Desk
  ctx.fillStyle = lvl >= 3 ? '#334155' : '#633c20';
  ctx.fillRect(10, 126, 62, 26);
  // Monitor(s) with CRT glow
  ctx.fillStyle = '#0f172a'; ctx.fillRect(18, 100, 30, 24);
  ctx.fillStyle = '#0284c7'; ctx.fillRect(21, 103, 24, 17);
  ctx.fillStyle = '#38bdf8'; ctx.fillRect(23, 106, 14, 2);
  ctx.fillRect(23, 110, 18, 2);
  if (hqAnimTick % 2 === 0) {
    ctx.fillStyle = '#e0f2fe'; ctx.fillRect(23, 114, 4, 2);
  }
  if (lvl >= 3) {
    ctx.fillStyle = '#0f172a'; ctx.fillRect(50, 102, 18, 20);
    ctx.fillStyle = '#10b981'; ctx.fillRect(52, 104, 14, 14);
  }

  // Bottom-Right: Toolbox / Workbench
  ctx.fillStyle = lvl >= 3 ? '#334155' : '#5c3a21';
  ctx.fillRect(88, 126, 62, 26);
  ctx.fillStyle = '#dc2626'; ctx.fillRect(94, 114, 24, 12);
  ctx.fillStyle = '#991b1b'; ctx.fillRect(94, 119, 24, 2);
  ctx.fillStyle = '#f8fafc'; ctx.fillRect(103, 116, 6, 2);
  // Pegboard / Equipment Rack on Lvl 2+
  if (lvl >= 2) {
    ctx.fillStyle = '#475569'; ctx.fillRect(124, 104, 22, 20);
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(127, 108, 6, 4);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(136, 108, 7, 10);
  }

  // Level 1 only: Leaky roof stain & animated drip bucket in center
  if (lvl === 1) {
    ctx.fillStyle = '#1e293b'; ctx.fillRect(74, 0, 12, 5);
    const dripY = (hqAnimTick % 8) * 14 + 6;
    if (dripY < 114) {
      ctx.fillStyle = '#38bdf8'; ctx.fillRect(79, dripY, 2, 4);
    }
    ctx.fillStyle = '#64748b'; ctx.fillRect(74, 112, 12, 10);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(75, 113, 10, 2);
    if (hqAnimTick % 8 === 7) {
      ctx.fillStyle = '#bae6fd'; ctx.fillRect(77, 111, 6, 1);
    }
  }
}

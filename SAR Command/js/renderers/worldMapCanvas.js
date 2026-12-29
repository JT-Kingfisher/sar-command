import { state } from '../state.js';
import { drawPixelPine } from './searchMapCanvas.js';

/* =======================================================
   16-BIT REGIONAL WORLD MAP CANVAS RENDERER (DISPATCH)
   ======================================================= */

// Town Center / Operations HQ normalized anchor (lower-center highway junction)
export const WORLD_MAP_HQ_POS = { x: 0.48, y: 0.84 };

let worldMapTick = 0;
let worldMapInterval = null;

export function startWorldMapAnimation() {
  if (worldMapInterval !== null) return;
  renderWorldMapCanvas();
  worldMapInterval = setInterval(() => {
    worldMapTick = (worldMapTick + 1) % 180;
    renderWorldMapCanvas();
  }, 300);
}

export function stopWorldMapAnimation() {
  if (worldMapInterval !== null) {
    clearInterval(worldMapInterval);
    worldMapInterval = null;
  }
}

/**
 * Draws a crisp stylized mountain peak with snowcap and alpine shadow face.
 */
function drawAlpinePeak(ctx, peakX, peakY, baseY, halfW, snowH) {
  for (let y = peakY; y <= baseY; y++) {
    const frac = (y - peakY) / Math.max(1, baseY - peakY);
    const span = Math.max(1, Math.floor(frac * halfW));
    const isSnow = (y - peakY) < snowH;
    // Left sunlit face
    ctx.fillStyle = isSnow ? '#f1f5f9' : '#475569';
    ctx.fillRect(peakX - span, y, span, 1);
    // Right shaded face
    ctx.fillStyle = isSnow ? '#cbd5e1' : '#293548';
    ctx.fillRect(peakX, y, span, 1);
  }
}

/**
 * Renders the stylized 16-bit Regional Backcountry World Map (180x220):
 * - High Alpine / Mountain Peaks (North)
 * - Deep Timber & Backcountry Trails (Central / NW / NE)
 * - River Gorge / Valley Basin (East / SE) with animated shimmer
 * - Foothill Highway & Campgrounds (South / SW)
 * - Town Center / Operations HQ junction marker
 * - Pulsing radar rings beneath active emergency pins & dashed route line to selected incident
 */
export function renderWorldMapCanvas() {
  const canvas = document.getElementById('world-map-canvas');
  if (!canvas || !state.commanderState) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;  // 180
  const H = canvas.height; // 220

  // 1. Base Regional Terrain Palette (Alpine Slate -> Deep Forest -> Foothill Valley)
  ctx.fillStyle = '#1e2c3a';
  ctx.fillRect(0, 0, W, 56);
  ctx.fillStyle = '#244028';
  ctx.fillRect(0, 56, W, 94);
  ctx.fillStyle = '#2e4d2d';
  ctx.fillRect(0, 150, W, H - 150);

  // Subtle elevation contour bands across central hills
  ctx.fillStyle = '#1e3622';
  ctx.fillRect(0, 54, W, 16);
  ctx.fillStyle = '#28472b';
  ctx.fillRect(10, 84, 96, 36);
  ctx.fillStyle = '#345732';
  ctx.fillRect(6, 152, 108, 44);

  // 2. High Alpine / Mountain Peaks across the Northern Ridge (y: 6..66)
  drawAlpinePeak(ctx, 26, 14, 62, 34, 14);
  drawAlpinePeak(ctx, 74, 8, 66, 42, 17);
  drawAlpinePeak(ctx, 126, 11, 64, 38, 15);
  drawAlpinePeak(ctx, 162, 18, 62, 28, 12);
  // Secondary rocky foothills below peaks
  drawAlpinePeak(ctx, 48, 34, 68, 28, 6);
  drawAlpinePeak(ctx, 104, 30, 68, 30, 7);

  // 3. River Gorge / Valley Basin along Eastern & Southeastern Corridor
  const riverPoints = [
    [136, 56], [134, 68], [139, 80], [144, 94], [138, 108],
    [130, 122], [134, 136], [142, 150], [148, 166], [154, 182], [160, 200], [164, 220]
  ];
  // Canyon walls flanking the river
  for (let i = 0; i < riverPoints.length - 1; i++) {
    const [x1, y1] = riverPoints[i];
    const [x2, y2] = riverPoints[i + 1];
    const steps = 8;
    for (let s = 0; s <= steps; s++) {
      const rx = Math.round(x1 + ((x2 - x1) * s) / steps);
      const ry = Math.round(y1 + ((y2 - y1) * s) / steps);
      ctx.fillStyle = '#334155';
      ctx.fillRect(rx - 12, ry - 2, 24, 5);
      ctx.fillStyle = '#475569';
      ctx.fillRect(rx - 10, ry - 2, 3, 5);
      ctx.fillRect(rx + 7, ry - 2, 3, 5);
      // Deep blue river water
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(rx - 6, ry - 2, 12, 5);
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(rx - 3, ry - 2, 6, 5);
    }
  }
  // Animated river shimmer sparkles
  for (let i = 0; i < riverPoints.length - 1; i++) {
    const [rx, ry] = riverPoints[i];
    const shimmerPhase = (worldMapTick + i * 3) % 8;
    if (shimmerPhase < 3) {
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(rx - 2 + (shimmerPhase % 3), ry + 1, 3, 1);
    }
  }

  // 4. Backcountry Dirt Trail Network across Central & Northern Timber
  const drawTrailLine = (pts) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
      for (let s = 0; s <= steps; s += 2) {
        const tx = Math.round(x1 + ((x2 - x1) * s) / Math.max(1, steps));
        const ty = Math.round(y1 + ((y2 - y1) * s) / Math.max(1, steps));
        ctx.fillStyle = '#7c5d38';
        ctx.fillRect(tx - 1, ty - 1, 3, 3);
        ctx.fillStyle = '#c2a273';
        ctx.fillRect(tx, ty, 1, 1);
      }
    }
  };
  // Main backcountry trail heading north from HQ into timber & alpine pass
  drawTrailLine([[86, 184], [82, 152], [68, 126], [56, 98], [62, 70]]);
  // West timber spur
  drawTrailLine([[68, 126], [42, 114], [24, 92]]);
  // East ridge / river trail spur
  drawTrailLine([[56, 98], [88, 92], [116, 102]]);

  // 5. Deep Timber Pine Clusters across Central / NW / NE Hills
  const pineSpots = [
    [14, 74], [26, 78], [38, 72], [48, 82], [74, 74], [92, 72], [108, 76], [118, 68],
    [18, 96], [34, 94], [46, 104], [78, 88], [102, 88], [114, 92],
    [16, 116], [30, 122], [52, 124], [84, 112], [104, 118], [112, 134],
    [22, 138], [44, 142], [96, 138], [108, 150], [164, 86], [168, 106], [164, 128]
  ];
  pineSpots.forEach(([px, py]) => drawPixelPine(ctx, px, py, false, false));

  // 6. Foothill Highway & Campgrounds along Southern / SW Edge
  // SW Campground clearing with tiny pixel tents
  ctx.fillStyle = '#4b6844';
  ctx.fillRect(14, 144, 34, 20);
  const drawMiniTent = (tx, ty, col) => {
    ctx.fillStyle = col;
    ctx.fillRect(tx, ty + 2, 6, 3);
    ctx.fillRect(tx + 1, ty + 1, 4, 1);
    ctx.fillRect(tx + 2, ty, 2, 1);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(tx + 2, ty + 3, 2, 2);
  };
  drawMiniTent(20, 149, '#f59e0b');
  drawMiniTent(32, 153, '#38bdf8');
  drawMiniTent(26, 156, '#ef4444');

  // Winding paved Foothill Highway across lower edge through Town HQ
  const hwyPts = [
    [0, 174], [28, 176], [58, 182], [86, 186], [118, 184], [150, 178], [180, 174]
  ];
  for (let i = 0; i < hwyPts.length - 1; i++) {
    const [x1, y1] = hwyPts[i];
    const [x2, y2] = hwyPts[i + 1];
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let s = 0; s <= steps; s++) {
      const hx = Math.round(x1 + ((x2 - x1) * s) / Math.max(1, steps));
      const hy = Math.round(y1 + ((y2 - y1) * s) / Math.max(1, steps));
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(hx - 1, hy - 3, 3, 7);
      ctx.fillStyle = '#334155';
      ctx.fillRect(hx, hy - 2, 1, 5);
      if ((hx + i) % 8 < 4) {
        ctx.fillStyle = '#eab308';
        ctx.fillRect(hx, hy, 1, 1);
      }
    }
  }
  // Small highway bridge over river
  ctx.fillStyle = '#64748b';
  ctx.fillRect(143, 173, 18, 9);
  ctx.fillStyle = '#334155';
  ctx.fillRect(143, 175, 18, 5);

  // 7. Town Center / Operations HQ Junction Cluster
  const hqX = Math.round(WORLD_MAP_HQ_POS.x * W);
  const hqY = Math.round(WORLD_MAP_HQ_POS.y * H);
  // Subtle town footprint & glowing HQ halo
  ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
  ctx.fillRect(hqX - 14, hqY - 10, 28, 20);
  // Mini town roofs around HQ
  ctx.fillStyle = '#475569';
  ctx.fillRect(hqX - 11, hqY - 6, 7, 5);
  ctx.fillRect(hqX + 6, hqY - 5, 6, 5);
  ctx.fillRect(hqX - 9, hqY + 3, 6, 4);
  // Central HQ badge square
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(hqX - 4, hqY - 4, 9, 9);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(hqX - 3, hqY - 3, 7, 7);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(hqX - 2, hqY - 2, 5, 5);

  // 8. Slow-Drifting Alpine Clouds
  const clouds = [
    { base: 18, y: 6, w: 20 },
    { base: 96, y: 12, w: 24 },
    { base: 150, y: 4, w: 16 }
  ];
  clouds.forEach((c) => {
    const cx = Math.floor((c.base + worldMapTick) % (W + 34)) - 24;
    ctx.fillStyle = 'rgba(241, 245, 249, 0.16)';
    ctx.fillRect(cx, c.y + 2, c.w, 3);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.24)';
    ctx.fillRect(cx + 4, c.y, c.w - 8, 3);
  });

  // 9. Pulsing Radar Rings beneath active Emergency Pins + Route Line to Selected Incident
  const reports = Array.isArray(state.dispatchReports) ? state.dispatchReports : [];
  reports.forEach((rep, idx) => {
    if (!rep?.mapPos) return;
    const px = Math.round(rep.mapPos.x * W);
    const py = Math.round(rep.mapPos.y * H);
    const isSelected = state.selectedReportId === rep.id;

    // Expanding radar ring animation (slightly tighter when 5-6 pins are active for crisp clarity)
    const ringPhase = (worldMapTick + idx * 3) % 10;
    const ringScale = reports.length >= 5 ? 0.85 : 1.1;
    const radius = 4.5 + ringPhase * ringScale;
    const alpha = Math.max(0.06, 0.55 - ringPhase * 0.05);
    const ringRgb = rep.isNight
      ? '129, 140, 248'
      : (rep.urgency === 'high' || rep.isRegional)
        ? '244, 63, 94'
        : rep.urgency === 'medium'
          ? '245, 158, 11'
          : '52, 211, 153';

    ctx.strokeStyle = `rgba(${ringRgb}, ${isSelected ? Math.min(0.9, alpha + 0.3) : alpha})`;
    ctx.lineWidth = isSelected ? 1.5 : 1;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Animated dashed dispatch vector from Town HQ to the inspected emergency pin
    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.lineDashOffset = -(worldMapTick % 7);
      ctx.beginPath();
      ctx.moveTo(hqX, hqY);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.restore();
    }
  });
}

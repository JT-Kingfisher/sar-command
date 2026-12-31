import {
  CONFIG,
  WEATHER_TYPES,
  CARRY_TIERS,
  LITTER_TEAM_BONUSES,
  PATIENT_INTEL_COLORS,
  TERRAIN_META,
  getStaminaTier,
  getCrewCombinedRating,
  getSectorRatingLabel,
  formatClockHHMM,
  formatDuration
} from '../config.js';
import {
  state,
  getGearLevel
} from '../state.js';
import {
  buildAssignmentPreview,
  getMostUrgentMissingPatient,
  getMostUrgentActivePatient,
  hasPendingCrewTasks,
  getEffectiveVolunteerStats,
  getSectorModifiers,
  getBuddyPartner,
  isBuddyPaired,
  getBuddyPairMembers,
  isBuddyLead,
  getBuddyTeamLabel,
  getBuddyTeamEffectiveStats
} from '../mapEngine.js';
import {
  renderSearchMapCanvas,
  renderNightLightingOverlay,
  renderExtractionOverlay,
  renderTrailheadCanvas
} from '../renderers/searchMapCanvas.js';
import {
  renderStagingCanvas
} from '../renderers/hqCanvas.js';
import {
  copyPlaytestReport,
  downloadPlaytestReport,
  sharePlaytestReport
} from '../playtestReport.js';
import {
  showToast
} from './shared.js';
import {
  renderLoadoutStrip
} from './hubScreens.js';

/* =======================================================
   ACTIVE SEARCH HUD, GRID, SECTOR INSPECTOR & RADIO LOG
   ======================================================= */
/**
 * Renders the Active Search Screen (Top bar, 16-bit Map + Grid, HQ Staging, Radio Log, Volunteer Bar).
 */
export function renderSearchScreen() {
  const rep = state.missionState.report;
  const patients = state.missionState.patients || [];
  const isMulti = patients.length > 1;
  const urgentActive = getMostUrgentActivePatient(patients);
  const urgentPat = urgentActive ? urgentActive.patient : getMostUrgentMissingPatient(patients);
  const timerMode = urgentActive ? urgentActive.mode : (state.missionState.activeTimerMode || 'SEARCH');
  const displayRemaining = urgentActive ? urgentActive.remaining : state.missionState.minutesRemaining;
  const displayTotal = urgentActive ? urgentActive.total : Math.max(1, state.missionState.maxMinutes);

  const supportBtn = document.getElementById('btn-search-support');
  if (supportBtn) {
    const usedSupport = state.missionState.agencySupportUsed;
    if (usedSupport) {
      supportBtn.textContent = 'Support ✓';
      supportBtn.title = `Deployed: ${usedSupport.agencyName} — ${usedSupport.tierName}`;
      supportBtn.className = 'px-2 py-2 rounded-lg bg-emerald-950/75 border border-emerald-500/65 text-[11px] font-bold text-emerald-300 active:scale-95';
    } else {
      supportBtn.textContent = 'Support';
      supportBtn.title = 'Request County Agency Support (1 per mission)';
      supportBtn.className = 'px-2 py-2 rounded-lg bg-amber-950/70 border border-amber-500/60 text-[11px] font-bold text-amber-300 active:scale-95';
    }
  }

  if (isMulti) {
    const rescuedCnt = patients.filter((p) => p.status === 'rescued').length;
    document.getElementById('search-event-title').textContent = `${rep.type} (${rescuedCnt}/${patients.length} Saved)`;
    document.getElementById('search-patient-status').textContent = urgentPat
      ? `${timerMode === 'EXTRACT' ? 'Extract' : 'Urgent'}: ${urgentPat.name} (${urgentPat.severity})`
      : `All patients accounted for`;
  } else {
    document.getElementById('search-event-title').textContent = `${rep.type} — ${rep.victimName}`;
    const single = patients[0];
    if (single && (single.status === 'located' || single.status === 'extracting')) {
      const tLabel = (CARRY_TIERS[single.carryTier] || CARRY_TIERS.assisted).shortLabel;
      document.getElementById('search-patient-status').textContent =
        `${single.status === 'extracting' ? 'Extracting' : 'Stabilized'} • ${tLabel} (${single.carrierIds?.length || 0}/3 Crew)`;
    } else if (single && single.status === 'rescued') {
      document.getElementById('search-patient-status').textContent = `Rescued — Delivered to Trailhead EMS`;
    } else {
      document.getElementById('search-patient-status').textContent = `Condition: ${rep.severity}`;
    }
  }

  const patStrip = document.getElementById('search-patients-strip');
  if (patStrip) {
    if (isMulti) {
      patStrip.classList.remove('hidden');
      patStrip.innerHTML = patients.map((p, idx) => {
        const firstName = p.name.split(' ')[0];
        const cIdx = Number.isInteger(p.colorIndex) ? p.colorIndex % PATIENT_INTEL_COLORS.length : idx % PATIENT_INTEL_COLORS.length;
        const pCol = PATIENT_INTEL_COLORS[cIdx] || PATIENT_INTEL_COLORS[0];
        const dotHtml = `<span class="inline-block w-2 h-2 rounded-full ${pCol.dotClass} shrink-0"></span>`;
        if (p.status === 'rescued') {
          return `<span title="${p.name}: ${p.severity}" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-emerald-950/80 text-emerald-300 border-emerald-700/60">${dotHtml}<span>${firstName}: RESCUED &#10003;</span></span>`;
        }
        if (p.status === 'lost') {
          return `<span title="${p.name}: ${p.severity}" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-rose-950/70 text-rose-400 border-rose-800/60 line-through">${dotHtml}<span>${firstName}: LOST</span></span>`;
        }
        if (p.status === 'located' || p.status === 'extracting') {
          const rem = Math.max(0, p.extractionMinutesRemaining || 0);
          const tot = Math.max(1, p.extractionMinutesTotal || 1);
          const crit = rem <= 60 || rem / tot <= 0.25;
          const style = crit
            ? 'bg-rose-950/85 text-rose-200 border-rose-500/80 timer-critical'
            : `bg-emerald-950/85 text-cyan-200 ${pCol.stripBorder}`;
          return `<span title="${p.name}: ${p.severity} (${(CARRY_TIERS[p.carryTier] || CARRY_TIERS.assisted).label})" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${style}">${dotHtml}<span>${firstName}: EXTRACT ${formatClockHHMM(rem)}</span></span>`;
        }
        const crit = p.minutesRemaining <= 180 || p.minutesRemaining / Math.max(1, p.maxMinutes) <= 0.25;
        const style = crit
          ? 'bg-rose-950/80 text-rose-300 border-rose-600/70 timer-critical'
          : `bg-[#0f141a] ${pCol.textClass} ${pCol.stripBorder}`;
        return `<span title="${p.name}: ${p.severity}" class="inline-flex items-center gap-1 text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${style}">${dotHtml}<span>${firstName}: SEARCH ${formatClockHHMM(p.minutesRemaining)}</span></span>`;
      }).join('');
    } else {
      patStrip.classList.add('hidden');
      patStrip.innerHTML = '';
    }
  }

  const chainBadge = document.getElementById('search-chain-badge');
  if (chainBadge) {
    chainBadge.classList.toggle('hidden', !state.missionState.isChainedMission);
  }
  const nightBadge = document.getElementById('search-night-badge');
  if (nightBadge) {
    nightBadge.classList.toggle('hidden', !state.missionState.isNight);
  }
  const stormBadge = document.getElementById('search-storm-badge');
  if (stormBadge) {
    const stormPct = Math.round((Number(state.missionState.severeWeatherStayBonus) || 0) * 100);
    if (stormPct > 0) {
      stormBadge.textContent = `⛈️ STORM +${stormPct}%`;
      stormBadge.classList.remove('hidden');
    } else {
      stormBadge.classList.add('hidden');
    }
  }

  renderLoadoutStrip('search-loadout-strip', true);

  // Render 16-bit map once per mission (deterministic seed)
  if (!state.missionState.mapRendered) {
    renderSearchMapCanvas();
    renderTrailheadCanvas();
  }
  // Update lightweight Night Ops darkness tint & moving searcher light pools
  renderNightLightingOverlay();
  // Update Phase 4.7 Patient Extraction routes & medical cross marker overlay
  renderExtractionOverlay();
  // Size the external centered Trailhead quadrant to match 1 grid tile width
  const thWrap = document.getElementById('trailhead-quad-wrapper');
  if (thWrap) {
    thWrap.style.width = `${100 / state.missionState.gridSize}%`;
  }
  // Show volunteers staged at or en route to the Trailhead (green/sky = at TH, yellow = en route)
  const thBadge = document.getElementById('trailhead-vol-badge');
  if (thBadge) {
    const atThCrew = state.commanderState.roster.filter(
      (v) => (v.status === 'ready' || v.status === 'standby' || v.status === 'th_duty') && v.location === 'TH'
    );
    const goingToTh = state.commanderState.roster.filter(
      (v) => (v.status === 'assigned' && v.assignedTileId === 'TH') || v.status === 'returning_th'
    );
    if (atThCrew.length > 0) {
      thBadge.textContent = atThCrew.map((v) => v.name.split(' ')[0].slice(0, 3)).join(',');
      const anyReadyTh = atThCrew.some((v) => v.status === 'ready');
      const anyDutyTh = atThCrew.some((v) => v.status === 'th_duty');
      thBadge.className = anyReadyTh
        ? 'text-[8px] font-mono-tac font-bold bg-emerald-500 text-slate-950 px-1 rounded leading-tight'
        : anyDutyTh
          ? 'text-[8px] font-mono-tac font-bold bg-amber-400 text-slate-950 px-1 rounded leading-tight'
          : 'text-[8px] font-mono-tac font-bold bg-slate-700 text-sky-200 border border-sky-400/70 px-1 rounded leading-tight';
    } else if (goingToTh.length > 0) {
      thBadge.textContent = goingToTh.map((v) => v.name.split(' ')[0].slice(0, 3)).join(',');
      thBadge.className = 'text-[8px] font-mono-tac font-bold bg-yellow-400 text-slate-950 px-1 rounded leading-tight';
    } else {
      thBadge.className = 'hidden text-[8px] font-mono-tac font-bold bg-emerald-500 text-slate-950 px-1 rounded leading-tight';
    }
  }
  // Update 16-bit HQ Staging Area canvas (reflects volunteers at HQ vs in field)
  renderStagingCanvas();

  // Timer styling (HH:MM countdown — switches cleanly between SEARCH and EXTRACT)
  const hrsEl = document.getElementById('search-hours-left');
  const boxEl = document.getElementById('search-timer-box');
  const lblEl = document.getElementById('search-timer-label');
  hrsEl.textContent = formatClockHHMM(displayRemaining);
  const isExtractMode = timerMode === 'EXTRACT';
  const critFloor = isExtractMode ? 60 : 240;
  const isCritical = displayRemaining <= critFloor || displayRemaining / Math.max(1, displayTotal) <= 0.25;
  hrsEl.className = `text-sm font-mono-tac font-extrabold leading-tight ${
    isCritical ? 'text-rose-400 timer-critical' : isExtractMode ? 'text-cyan-300' : 'text-amber-400'
  }`;
  boxEl.className = `bg-[#0f141a] rounded-lg px-2 py-1 text-center min-w-[74px] border ${
    isCritical ? 'border-rose-500/70' : isExtractMode ? 'extract-timer-box border-cyan-400/80' : 'border-amber-500/50'
  }`;
  if (lblEl) {
    lblEl.textContent = isExtractMode ? 'EXTRACT' : 'SEARCH';
    lblEl.className = `text-[9px] font-mono-tac uppercase font-bold leading-none ${
      isCritical ? 'text-rose-300' : isExtractMode ? 'text-emerald-300' : 'text-slate-400'
    }`;
  }

  // Collect directional 5-"x" trail points per intermediate traversed tile
  // (2 from entry side, 1 dead center, 2 toward exit side — handles straight runs & 90° turns)
  const tileById = new Map(state.missionState.tiles.map((t) => [t.id, t]));
  const ARM_POINTS = {
    n: [[50, 10], [50, 30]],
    s: [[50, 90], [50, 70]],
    w: [[10, 50], [30, 50]],
    e: [[90, 50], [70, 50]]
  };
  const getNeighborDir = (currTile, otherId) => {
    if (!currTile || !otherId) return null;
    if (otherId === 'TH' || otherId === 'HQ') return 's';
    const otherTile = tileById.get(otherId);
    if (!otherTile) return null;
    if (otherTile.row < currTile.row) return 'n';
    if (otherTile.row > currTile.row) return 's';
    if (otherTile.col < currTile.col) return 'w';
    if (otherTile.col > currTile.col) return 'e';
    return null;
  };

  const pathPointsByTile = new Map();
  const recordRouteTrail = (wps, startIdx, excludeId = null) => {
    const minLen = startIdx === 0 ? 2 : 3;
    if (!Array.isArray(wps) || wps.length < minLen) return;
    for (let i = startIdx; i < wps.length - 1; i++) {
      const currId = wps[i];
      if (!currId || currId === 'TH' || currId === 'HQ' || currId === excludeId) continue;
      const currTile = tileById.get(currId);
      if (!currTile) continue;

      const fromDir = i > 0 ? getNeighborDir(currTile, wps[i - 1]) : null;
      const toDir = getNeighborDir(currTile, wps[i + 1]);
      if (!pathPointsByTile.has(currId)) {
        pathPointsByTile.set(currId, new Map());
      }
      const ptMap = pathPointsByTile.get(currId);
      const pts = [
        ...(fromDir ? ARM_POINTS[fromDir] : []),
        [50, 50],
        ...(toDir ? ARM_POINTS[toDir] : [])
      ];
      pts.forEach(([x, y]) => ptMap.set(`${x},${y}`, [x, y]));
    }
  };

  if (state.pendingAssignment && Array.isArray(state.pendingAssignment.waypoints)) {
    const startIdx = state.pendingAssignment.isReturnToTh ? 0 : 1;
    recordRouteTrail(state.pendingAssignment.waypoints, startIdx, state.pendingAssignment.tileId);
  }
  state.commanderState.roster.forEach((v) => {
    if (v.status === 'assigned' && v.transitRemaining > 0 && v.assignedTileId && v.assignedTileId !== 'TH') {
      const wps = Array.isArray(v.routeWaypoints) ? v.routeWaypoints : [];
      if (wps.length > 2) {
        const curIdx = wps.indexOf(v.location);
        const startIdx = curIdx > 0 ? curIdx : 1;
        recordRouteTrail(wps, startIdx, v.assignedTileId);
      }
    } else if (v.status === 'returning_th' && v.transitRemaining > 0) {
      const wps = Array.isArray(v.routeWaypoints) ? v.routeWaypoints : [];
      if (wps.length >= 2) {
        const curIdx = wps.indexOf(v.location);
        const startIdx = curIdx >= 0 ? curIdx : 0;
        recordRouteTrail(wps, startIdx, 'TH');
      }
    } else if (v.status === 'assisting_extract' && v.transitRemaining > 0 && v.assignedTileId) {
      const wps = Array.isArray(v.routeWaypoints) ? v.routeWaypoints : [];
      if (wps.length >= 2) {
        const curIdx = wps.indexOf(v.location);
        const startIdx = curIdx >= 0 ? curIdx : 0;
        recordRouteTrail(wps, startIdx, v.assignedTileId);
      }
    }
  });

  const intelValNow = Number(state.missionState.intel) || 0;
  const assumedPatientsByTile = new Map();
  if (intelValNow > 0) {
    patients.forEach((p, idx) => {
      if (!p || p.status !== 'missing') return;
      const aId = p.assumedTileId || (!isMulti ? state.missionState.assumedTileId : null);
      if (!aId) return;
      if (!assumedPatientsByTile.has(aId)) assumedPatientsByTile.set(aId, []);
      const cIdx = Number.isInteger(p.colorIndex) ? p.colorIndex % PATIENT_INTEL_COLORS.length : idx % PATIENT_INTEL_COLORS.length;
      assumedPatientsByTile.get(aId).push({
        patient: p,
        color: PATIENT_INTEL_COLORS[cIdx] || PATIENT_INTEL_COLORS[0]
      });
    });
  }

  // Grid rendering
  const gridEl = document.getElementById('search-grid');
  gridEl.classList.toggle('grid-night-ops', Boolean(state.missionState.isNight));
  gridEl.style.gridTemplateColumns = `repeat(${state.missionState.gridSize}, minmax(0, 1fr))`;
  gridEl.style.gridTemplateRows = `repeat(${state.missionState.gridSize}, minmax(0, 1fr))`;
  gridEl.innerHTML = '';

  state.missionState.tiles.forEach((tile) => {
    const assignedVol = state.commanderState.roster.find((v) => v.assignedTileId === tile.id);
    const carrierVol = state.commanderState.roster.find((v) => v.status === 'extracting' && v.location === tile.id);
    const readyVol = state.commanderState.roster.find((v) => v.status === 'ready' && v.location === tile.id);
    const standbyVol = state.commanderState.roster.find((v) => v.status === 'standby' && v.location === tile.id);
    const patOnTile = patients.find(
      (p) => (p.status === 'located' || p.status === 'extracting') && (p.currentTileId || p.tileId) === tile.id
    );
    const isPreviewTarget = state.pendingAssignment && state.pendingAssignment.tileId === tile.id;
    const isTravelingDest = Boolean(assignedVol && assignedVol.transitRemaining > 0);
    const isInspectedTile = state.inspectedTileId === tile.id;
    const tilePathPoints = !isPreviewTarget ? pathPointsByTile.get(tile.id) : null;
    const assumedMatches = !tile.cleared && !tile.found ? (assumedPatientsByTile.get(tile.id) || []) : [];
    const isAssumedQuad = assumedMatches.length > 0;

    const div = document.createElement('div');
    let cls = 'quad-tile';
    if (patOnTile) cls += patOnTile.status === 'extracting' ? ' tile-patient-extracting' : ' tile-patient-located';
    else if (tile.found) cls += ' tile-found';
    else if (tile.cleared) cls += ' tile-cleared';
    else if (isPreviewTarget) cls += ' tile-preview-target';
    else if (isTravelingDest) cls += ' tile-assigned tile-travel-dest';
    else if (assignedVol) cls += ' tile-assigned';
    if (isAssumedQuad && !isPreviewTarget && !assignedVol) cls += ' tile-assumed';
    if (isInspectedTile && !isPreviewTarget) cls += ' tile-inspected';
    div.className = cls;

    const riskColor = tile.risk >= 4 ? 'text-rose-400' : tile.risk === 3 ? 'text-amber-300' : 'text-emerald-400';

    // Searcher tag colors: yellow = en route, orange = arrived & searching, green = ready for dispatch
    const assignedTagClass = assignedVol && assignedVol.transitRemaining > 0
      ? 'bg-yellow-400 text-slate-950'
      : 'bg-orange-500 text-white';

    // Compact layout for 4x4 vs 5x5 vs 6x6 with high-contrast pill backdrops over 16-bit map
    const isSix = state.missionState.gridSize >= 6;
    const isFive = state.missionState.gridSize >= 5;
    const labelSize = isSix ? 'text-[7px]' : isFive ? 'text-[8px]' : 'text-[9px]';
    const assumedLabelSize = isSix ? 'text-[10px]' : isFive ? 'text-[11px]' : 'text-xs';
    const tagSlice = isSix ? 3 : 4;
    const formatTileCrewTag = (v) => {
      if (!v) return '';
      const short = v.name.split(' ')[0].slice(0, isBuddyPaired(v) ? Math.max(2, tagSlice - 1) : tagSlice);
      return isBuddyPaired(v)
        ? `${short}<span class="ml-0.5 px-0.5 rounded bg-cyan-950/90 text-cyan-200 border border-cyan-400/70">2P</span>`
        : short;
    };
    if (isSix) div.style.padding = '2px';

    let coordBadgeHtml = `<span class="${labelSize} font-mono-tac font-bold text-slate-100 bg-slate-950/75 px-0.5 rounded leading-tight">${tile.id}</span>`;
    if (isAssumedQuad) {
      const leadCol = assumedMatches[0].color;
      const tipNames = assumedMatches.map((m) => m.patient.name).join(', ');
      const overlapDotsHtml = assumedMatches.length > 1
        ? `<span class="inline-flex items-center gap-0.5 ml-0.5">${assumedMatches
            .map((m) => `<span class="w-1.5 h-1.5 rounded-full ${m.color.dotClass} border border-slate-950"></span>`)
            .join('')}</span>`
        : '';
      coordBadgeHtml = `<span title="Assumed Sector: ${tipNames} (Intel ${intelValNow}/10)" class="inline-flex items-center ${assumedLabelSize} font-mono-tac font-extrabold ${leadCol.badgeClass} border px-1 py-0.5 rounded leading-none shadow-[0_0_8px_rgba(2,6,23,0.9)]">${tile.id}${overlapDotsHtml}</span>`;
    }

    let pathXHtml = '';
    if (tilePathPoints && tilePathPoints.size > 0) {
      const r = 4.2;
      const linesSvg = Array.from(tilePathPoints.values())
        .map(([cx, cy]) =>
          `<line x1="${cx - r}" y1="${cy - r}" x2="${cx + r}" y2="${cy + r}"></line>` +
          `<line x1="${cx + r}" y1="${cy - r}" x2="${cx - r}" y2="${cy + r}"></line>`
        )
        .join('');
      pathXHtml = `<span class="tile-path-x" aria-hidden="true">
           <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round">
             ${linesSvg}
           </svg>
         </span>`;
    }

    div.innerHTML = `
      ${pathXHtml}
      <div class="flex items-center justify-between w-full gap-0.5 relative z-10">
        ${coordBadgeHtml}
        ${patOnTile
          ? `<span class="${labelSize} font-mono-tac font-extrabold bg-cyan-400 text-slate-950 px-0.5 rounded leading-tight">${patOnTile.status === 'extracting' ? `EXT ${patOnTile.carrierIds?.length || 1}/3` : 'HOLD'}</span>`
          : carrierVol
            ? `<span class="${labelSize} font-mono-tac font-bold bg-cyan-400 text-slate-950 px-0.5 rounded leading-tight">${formatTileCrewTag(carrierVol)}</span>`
            : tile.found
              ? `<span class="${labelSize} font-bold text-emerald-300 bg-slate-950/85 px-0.5 rounded">${isSix ? 'SAVED' : 'FOUND'}</span>`
              : tile.cleared
                ? (readyVol
                    ? `<span class="${labelSize} font-mono-tac font-bold bg-emerald-500 text-slate-950 px-0.5 rounded leading-tight">${formatTileCrewTag(readyVol)}</span>`
                    : standbyVol
                      ? `<span title="${standbyVol.name} (Standby)" class="${labelSize} font-mono-tac font-bold bg-slate-700/95 text-sky-200 border border-sky-400/70 px-0.5 rounded leading-tight">${formatTileCrewTag(standbyVol)}</span>`
                      : '<span class="text-[9px] text-emerald-400 font-bold bg-slate-950/75 px-0.5 rounded leading-tight">&#10003;</span>')
                : assignedVol
                  ? `<span class="${labelSize} font-mono-tac font-bold ${assignedTagClass} px-0.5 rounded leading-tight">${formatTileCrewTag(assignedVol)}</span>`
                  : readyVol
                    ? `<span class="${labelSize} font-mono-tac font-bold bg-emerald-500 text-slate-950 px-0.5 rounded leading-tight">${formatTileCrewTag(readyVol)}</span>`
                    : standbyVol
                      ? `<span title="${standbyVol.name} (Standby)" class="${labelSize} font-mono-tac font-bold bg-slate-700/95 text-sky-200 border border-sky-400/70 px-0.5 rounded leading-tight">${formatTileCrewTag(standbyVol)}</span>`
                      : ''
        }
      </div>

      ${!tile.cleared
        ? `<div class="flex items-center justify-between w-full ${labelSize} font-mono-tac mt-auto relative z-10">
             <span class="text-slate-100 bg-slate-950/75 px-0.5 rounded leading-tight">D:${tile.difficulty}</span>
             <span class="${riskColor} font-bold bg-slate-950/75 px-0.5 rounded leading-tight">R:${tile.risk}</span>
           </div>`
        : `<div class="${labelSize} font-mono-tac text-slate-300 bg-slate-950/70 px-0.5 rounded text-center mx-auto my-auto relative z-10">${isSix ? 'OK' : 'CLEAR'}</div>`
      }

      ${tile.progress > 0 && !tile.cleared
        ? `<div class="w-full h-1 bg-slate-950/80 rounded-full overflow-hidden mt-0.5 relative z-10">
             <div class="h-full bg-amber-400" style="width:${Math.min(100, Math.round(tile.progress))}%"></div>
           </div>`
        : ''
      }
    `;

    div.dataset.tileId = tile.id;
    gridEl.appendChild(div);
  });

  // Field Radio Log (compact 2-line preview: newest on top, previous below)
  document.getElementById('search-turn-counter').textContent = `ELAPSED ${formatDuration(state.missionState.minutesElapsed)}`;
  const logEl = document.getElementById('radio-log-lines');
  const recentLines = [...(state.missionState.radioLog || [])].reverse();
  logEl.innerHTML = recentLines.map((line) => `<div class="truncate">${line}</div>`).join('');

  // Selectable Quadrant / Sector Info Inspector (UI-Driven & Phase 5 Hex-Ready)
  const sectorCard = document.getElementById('sector-info-card');
  const inspectedTile = state.inspectedTileId
    ? state.missionState.tiles.find((t) => t.id === state.inspectedTileId)
    : null;
  if (sectorCard) {
    if (inspectedTile) {
      const isPairedWithPreview = Boolean(
        state.pendingAssignment && state.pendingAssignment.tileId === inspectedTile.id
      );
      sectorCard.className = isPairedWithPreview
        ? 'bg-[#0f1620] border border-sky-500/45 rounded-xl px-2.5 py-2 space-y-1 shadow-md'
        : 'bg-[#0f1620] border border-amber-500/60 rounded-xl p-2.5 space-y-1.5 shadow-lg';

      const terrainTitle = TERRAIN_META[inspectedTile.terrain]?.title || 'Backcountry Sector';
      document.getElementById('sector-info-title').textContent = `${inspectedTile.id} — ${terrainTitle}`;

      const inspectedAssumed = !inspectedTile.cleared && !inspectedTile.found
        ? (assumedPatientsByTile.get(inspectedTile.id) || [])
        : [];
      const assumedBadge = document.getElementById('sector-info-assumed');
      if (assumedBadge) {
        if (inspectedAssumed.length > 0) {
          assumedBadge.classList.remove('hidden');
          assumedBadge.innerHTML = inspectedAssumed.map((m) => {
            const labelTxt = isMulti ? `ASSUMED — ${m.patient.name.split(' ')[0]}` : 'ASSUMED SECTOR';
            return `<span class="inline-flex items-center gap-1 text-[8px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded border ${m.color.pillClass}"><span class="w-1.5 h-1.5 rounded-full ${m.color.dotClass}"></span>${labelTxt}</span>`;
          }).join('');
        } else {
          assumedBadge.classList.add('hidden');
          assumedBadge.innerHTML = '';
        }
      }

      const statusBadge = document.getElementById('sector-info-status');
      if (statusBadge) {
        if (inspectedTile.found) {
          statusBadge.textContent = 'Patient Found ✓';
          statusBadge.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border bg-emerald-950/90 border-emerald-500/70 text-emerald-300';
        } else if (inspectedTile.cleared) {
          statusBadge.textContent = 'Cleared ✓';
          statusBadge.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border bg-emerald-950/75 border-emerald-700/60 text-emerald-300';
        } else if (inspectedTile.progress > 0) {
          statusBadge.textContent = `Searching ${Math.round(inspectedTile.progress)}%`;
          statusBadge.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border bg-amber-950/80 border-amber-500/70 text-amber-300';
        } else {
          statusBadge.textContent = 'Uncleared';
          statusBadge.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border bg-slate-800 border-slate-700 text-slate-300';
        }
      }

      const diffLabel = getSectorRatingLabel(inspectedTile.difficulty);
      const riskLabel = getSectorRatingLabel(inspectedTile.risk);
      const diffCls = inspectedTile.difficulty >= 4 ? 'text-amber-300' : 'text-slate-100';
      const riskCls = inspectedTile.risk >= 4 ? 'text-rose-400' : inspectedTile.risk === 3 ? 'text-amber-300' : 'text-emerald-400';
      const hlLvl = getGearLevel('headlamps');
      const nightDiffNote = state.missionState.isNight
        ? (hlLvl >= 2
            ? ` <span class="text-emerald-300">(Night Lv.${hlLvl})</span>`
            : ' <span class="text-indigo-300">(+1 Night)</span>')
        : '';
      document.getElementById('sector-info-metrics').innerHTML = `
        <span>Difficulty: <strong class="${diffCls}">${inspectedTile.difficulty}/5 ${diffLabel}</strong>${nightDiffNote}</span>
        <span class="text-slate-600">&bull;</span>
        <span>Crew Risk: <strong class="${riskCls}">${inspectedTile.risk}/5 ${riskLabel}</strong></span>
      `;

      const modsEl = document.getElementById('sector-info-modifiers');
      if (modsEl) {
        const mods = getSectorModifiers(inspectedTile);
        const toneMap = {
          emerald: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60',
          sky: 'bg-sky-950/80 text-sky-300 border-sky-700/60',
          amber: 'bg-amber-950/80 text-amber-300 border-amber-600/60',
          rose: 'bg-rose-950/80 text-rose-300 border-rose-600/60',
          indigo: 'bg-indigo-950/90 text-indigo-200 border-indigo-400/70'
        };
        if (mods.length > 0) {
          modsEl.innerHTML = mods
            .map((m) => `<span class="text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${toneMap[m.tone] || toneMap.emerald}">${m.label}</span>`)
            .join('');
        } else {
          modsEl.innerHTML = '<span class="text-[9px] font-mono-tac text-slate-500">Modifiers: Standard Conditions</span>';
        }
      }

      const sectorPatEl = document.getElementById('sector-info-patient');
      if (sectorPatEl) {
        const patHere = patients.find(
          (p) => (p.status === 'located' || p.status === 'extracting') && (p.currentTileId || p.tileId) === inspectedTile.id
        );
        if (patHere) {
          const tier = CARRY_TIERS[patHere.carryTier] || CARRY_TIERS.assisted;
          const teamSize = Array.isArray(patHere.carrierIds) ? patHere.carrierIds.length : 0;
          const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
          const inFlight = state.commanderState.roster.filter(
            (v) => v.status === 'assisting_extract' && v.assistingPatientId === patHere.id
          ).length;
          const tb = LITTER_TEAM_BONUSES[Math.max(1, Math.min(3, teamSize || 1))] || LITTER_TEAM_BONUSES[1];
          const selVol = state.commanderState.roster.find(
            (v) => v.id === state.selectedVolunteerId && (v.status === 'ready' || v.status === 'standby')
          );
          const readyOnTile = state.commanderState.roster.find(
            (v) => v.status === 'ready' && v.location === inspectedTile.id
          );
          const canAct = state.executionTimer === null;
          let actionBtnHtml = '';
          if (canAct && patHere.status === 'located' && (selVol || readyOnTile)) {
            const leadVol = selVol && selVol.location === inspectedTile.id ? selVol : readyOnTile || selVol;
            const actionType = leadVol.location === inspectedTile.id ? 'begin' : 'assist';
            actionBtnHtml = `<button type="button" data-extract-action="${actionType}" data-patient-id="${patHere.id}" data-vol-id="${leadVol.id}" class="btn-primary w-full py-1.5 px-2 rounded-lg text-[10px] font-mono-tac uppercase tracking-wide">${actionType === 'begin' ? 'Begin Extraction → TH' : `Send ${leadVol.name.split(' ')[0]} to Extract`}</button>`;
          } else if (canAct && patHere.status === 'extracting') {
            const btns = [];
            if (selVol && !patHere.carrierIds.includes(selVol.id) && teamSize + inFlight < maxTeam) {
              btns.push(`<button type="button" data-extract-action="assist" data-patient-id="${patHere.id}" data-vol-id="${selVol.id}" class="py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase bg-cyan-950/90 border border-cyan-400/70 text-cyan-200 active:scale-95">Assist Extract (${selVol.name.split(' ')[0]})</button>`);
            }
            btns.push(`<button type="button" data-extract-action="hold_team" data-patient-id="${patHere.id}" class="btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac uppercase text-slate-200">Stabilize &amp; Hold</button>`);
            actionBtnHtml = `<div class="grid ${btns.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5">${btns.join('')}</div>`;
          }

          sectorPatEl.classList.remove('hidden');
          sectorPatEl.innerHTML = `
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-[11px] font-extrabold text-white truncate">${patHere.name} <span class="text-[9px] font-mono-tac text-amber-300 font-semibold">(${patHere.severity})</span></div>
                <div class="flex items-center gap-1.5 mt-0.5 flex-wrap">
                  <span class="text-[8px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded border ${tier.badgeClass}">${tier.label}</span>
                  <span class="text-[9px] font-mono-tac text-cyan-200 font-bold">Litter Team: ${teamSize}/${maxTeam}${inFlight > 0 ? ` (+${inFlight} en route)` : ''}</span>
                </div>
              </div>
              <div class="text-right shrink-0">
                <div class="text-xs font-mono-tac font-extrabold text-cyan-300">${formatClockHHMM(patHere.extractionMinutesRemaining || 0)}</div>
                <div class="text-[8px] font-mono-tac uppercase text-emerald-300">EXTRACT</div>
              </div>
            </div>
            ${patHere.status === 'extracting' ? `<div class="text-[9px] font-mono-tac text-emerald-200">${tb.label} • ETA TH: ~${formatDuration(patHere.extractionEtaMinutes || 0)}</div>` : '<div class="text-[9px] font-mono-tac text-amber-200">Stabilized on sector — timer ticking</div>'}
            ${actionBtnHtml}
          `;
        } else {
          sectorPatEl.classList.add('hidden');
          sectorPatEl.innerHTML = '';
        }
      }

      const crewEl = document.getElementById('sector-info-crew');
      if (crewEl) {
        const sectorCrew = state.commanderState.roster.filter(
          (v) => v.status !== 'injured' && (v.location === inspectedTile.id || v.assignedTileId === inspectedTile.id)
        );
        const selSoloVol = state.commanderState.roster.find(
          (v) => v.id === state.selectedVolunteerId && (v.status === 'ready' || v.status === 'standby') && !isBuddyPaired(v)
        );
        if (sectorCrew.length > 0) {
          crewEl.innerHTML = '<span class="text-slate-500 uppercase font-bold text-[9px]">Crew:</span> ' + sectorCrew.map((v) => {
            let roleText = 'Ready';
            let pillCls = 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60';
            let unassignHtml = '';
            let buddyBtnHtml = '';
            if (v.status === 'extracting') {
              roleText = `Carrying → TH (${formatDuration(v.transitRemaining || 0)})`;
              pillCls = 'bg-cyan-950/85 text-cyan-200 border-cyan-400/70';
            } else if (v.status === 'assisting_extract') {
              roleText = `Assisting → ${v.assignedTileId} (${formatDuration(v.transitRemaining || 0)})`;
              pillCls = 'bg-emerald-950/85 text-emerald-200 border-emerald-400/70';
            } else if (v.status === 'standby') {
              roleText = 'Standby';
              pillCls = 'bg-slate-800/90 text-sky-200 border-sky-500/60';
            } else if (v.status === 'resting') {
              roleText = `Resting ${formatDuration(v.restMinutesRemaining || 0)}`;
              pillCls = 'bg-sky-950/80 text-sky-300 border-sky-700/60';
            } else if (v.status === 'assigned' && v.assignedTileId === inspectedTile.id) {
              roleText = v.transitRemaining > 0
                ? `${v.moveOnly ? 'Moving' : 'En Route'} (${formatDuration(v.transitRemaining)})`
                : `Searching ${Math.round(inspectedTile.progress)}%`;
              pillCls = v.transitRemaining > 0
                ? 'bg-amber-950/80 text-amber-300 border-amber-600/60'
                : 'bg-orange-950/80 text-orange-300 border-orange-600/60';
              if (state.executionTimer === null) {
                unassignHtml = ` <button type="button" data-unassign-vol="${v.id}" class="ml-1 px-1 py-0.2 rounded bg-slate-900 border border-slate-600 text-[8px] text-slate-200 hover:text-white active:scale-95">Unassign</button>`;
              }
            }
            if (
              state.executionTimer === null &&
              selSoloVol &&
              selSoloVol.id !== v.id &&
              !isBuddyPaired(v) &&
              (v.status === 'ready' || v.status === 'standby') &&
              v.location === inspectedTile.id
            ) {
              const sameLoc = (selSoloVol.location || 'TH') === inspectedTile.id;
              const act = sameLoc ? 'team-up' : 'move-team-up';
              const lbl = sameLoc ? `Team Up w/ ${v.name.split(' ')[0]}` : `Move & Team Up w/ ${v.name.split(' ')[0]}`;
              buddyBtnHtml = ` <button type="button" data-action="${act}" data-vol-id="${selSoloVol.id}" data-partner-id="${v.id}" class="ml-1 px-1.5 py-0.5 rounded bg-cyan-950/90 border border-cyan-400/70 text-[8px] font-bold text-cyan-200 hover:bg-cyan-900 active:scale-95">${lbl}</button>`;
            }
            const pairedTag = isBuddyPaired(v)
              ? ' <span class="ml-0.5 px-1 rounded bg-cyan-950/90 text-cyan-200 border border-cyan-500/60 text-[8px] font-bold">2P</span>'
              : '';
            return `<span class="inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-mono-tac ${pillCls}">${v.name}${pairedTag}: ${roleText}${unassignHtml}${buddyBtnHtml}</span>`;
          }).join('');
        } else {
          crewEl.innerHTML = '<span class="text-slate-500 text-[9px] font-mono-tac">Crew on Sector: None</span>';
        }
      }
    } else {
      sectorCard.classList.add('hidden');
    }
  }

  // Assignment Preview Panel (supports Sector Dispatch, Return to Trailhead, and Extraction / Litter Assist)
  const previewEl = document.getElementById('assignment-preview');
  if (previewEl) {
    if (state.pendingAssignment) {
      previewEl.classList.remove('hidden');
      const isReturnTh = Boolean(state.pendingAssignment.isReturnToTh);
      const isExtractOrder = Boolean(state.pendingAssignment.isExtractionOrder);
      const isMoveOnly = Boolean(state.pendingAssignment.moveOnly);
      document.getElementById('preview-title').textContent = isExtractOrder
        ? `${state.pendingAssignment.volunteerName} → ${state.pendingAssignment.patientName} (${state.pendingAssignment.tileId})`
        : isMoveOnly
          ? `${state.pendingAssignment.volunteerName} → Stage @ ${state.pendingAssignment.tileId}`
          : `${state.pendingAssignment.volunteerName} → ${state.pendingAssignment.tileId}`;
      document.getElementById('preview-route').textContent = isExtractOrder && state.pendingAssignment.extractRouteWaypoints
        ? state.pendingAssignment.extractRouteWaypoints.join(' → ')
        : state.pendingAssignment.waypoints.join(' → ');
      const tStr = formatDuration(state.pendingAssignment.travelMinutes);
      const sStr = formatDuration(state.pendingAssignment.searchMinutes);
      const stmCostStr = Number.isFinite(Number(state.pendingAssignment.staminaCost))
        ? `-${Number(state.pendingAssignment.staminaCost).toFixed(1)} STM`
        : '-0.2 STM';
      document.getElementById('preview-metrics').innerHTML = isExtractOrder
        ? `
          ${state.pendingAssignment.travelMinutes > 0 ? `<span>Intercept: <strong class="text-sky-300">${tStr}</strong></span><span class="text-slate-500">&bull;</span>` : ''}
          <span>Carry ETA: <strong class="text-cyan-300">${formatDuration(state.pendingAssignment.carryMinutes || 0)}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Team: <strong class="text-emerald-300">${state.pendingAssignment.projectedTeamSize}/3</strong></span>
        `
        : isReturnTh
        ? `
          <span>Return Travel: <strong class="text-sky-300">${tStr}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>On Arrival: <strong class="text-amber-300">${state.pendingAssignment.intelEligible ? '30m TH Duty' : 'Ready @ TH'}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Risk: <strong class="text-emerald-400">Safe</strong></span>
        `
        : isMoveOnly
        ? `
          <span>Travel: <strong class="text-sky-300">${tStr}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Stamina: <strong class="text-amber-300">${stmCostStr}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Risk: <strong class="${state.pendingAssignment.riskColor}">${state.pendingAssignment.riskLabel}</strong></span>
        `
        : `
          <span>Travel: <strong class="text-sky-300">${tStr}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Search: <strong class="text-amber-300">${sStr}</strong></span>
          <span class="text-slate-500">&bull;</span>
          <span>Risk: <strong class="${state.pendingAssignment.riskColor}">${state.pendingAssignment.riskLabel}</strong></span>
        `;

      const confirmBtn = document.getElementById('btn-preview-confirm');
      if (confirmBtn) {
        confirmBtn.textContent = isExtractOrder
          ? (state.pendingAssignment.extractAction === 'begin' ? 'Begin Extraction → TH' : 'Confirm Assist Extract')
          : isReturnTh
            ? 'Confirm Return to TH'
            : isMoveOnly
              ? `Move to ${state.pendingAssignment.tileId}`
              : 'Confirm Dispatch';
      }

      const bonusEl = document.getElementById('preview-bonuses');
      if (bonusEl) {
        const bonuses = state.pendingAssignment.activeBonuses || [];
        if (bonuses.length > 0) {
          bonusEl.classList.remove('hidden');
          bonusEl.innerHTML = bonuses
            .map((b) => {
              const isBuddyPill = String(b).startsWith('Buddy Team');
              const cls = isBuddyPill
                ? 'bg-cyan-950/90 text-cyan-200 border-cyan-400/75'
                : 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60';
              return `<span class="text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border ${cls}">${b}</span>`;
            })
            .join('');
        } else {
          bonusEl.classList.add('hidden');
          bonusEl.innerHTML = '';
        }
      }

      // Optional Move & Team Up buttons when a solo searcher previews a tile/TH holding solo Ready/Standby teammate(s)
      const linkupEl = document.getElementById('preview-buddy-linkup');
      if (linkupEl) {
        const previewVol = state.commanderState.roster.find((v) => v.id === state.pendingAssignment.volunteerId);
        const targetId = state.pendingAssignment.tileId;
        const canOfferMoveTeamUp = Boolean(
          previewVol &&
          !isExtractOrder &&
          !isBuddyPaired(previewVol) &&
          (previewVol.status === 'ready' || previewVol.status === 'standby') &&
          (previewVol.location || 'TH') !== targetId
        );
        const soloTargetsHere = canOfferMoveTeamUp
          ? state.commanderState.roster.filter(
              (v) =>
                v.id !== previewVol.id &&
                !isBuddyPaired(v) &&
                (v.status === 'ready' || v.status === 'standby') &&
                (v.location || 'TH') === targetId
            ).slice(0, 3)
          : [];
        if (soloTargetsHere.length > 0) {
          linkupEl.classList.remove('hidden');
          linkupEl.innerHTML = soloTargetsHere
            .map((p) => `<button type="button" data-action="move-team-up" data-vol-id="${previewVol.id}" data-partner-id="${p.id}" class="flex-1 min-w-[120px] py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide bg-cyan-950/85 border border-cyan-400/70 text-cyan-200 hover:bg-cyan-900/80 active:scale-95 transition truncate">Move &amp; Team Up w/ ${p.name.split(' ')[0]}</button>`)
            .join('');
        } else {
          linkupEl.classList.add('hidden');
          linkupEl.innerHTML = '';
        }
      }
    } else {
      previewEl.classList.add('hidden');
    }
  }

  // Ready / Standby Crew Tactical Action Bar (Row 1: Recovery | Row 2: Return/TH + Standby | Row 3: Buddy Controls)
  const idleRestBar = document.getElementById('idle-rest-bar');
  if (idleRestBar) {
    const selectedVol = state.commanderState.roster.find(
      (v) => v.id === state.selectedVolunteerId && (v.status === 'ready' || v.status === 'standby')
    );
    const pairMembers = selectedVol ? getBuddyPairMembers(selectedVol) : [];
    const isPairedSel = pairMembers.length > 1;
    const selLead = pairMembers[0] || selectedVol;
    const selMaxStm = selLead ? (selLead.maxStamina || 4) : 4;
    const selCurStm = selLead && Number.isFinite(Number(selLead.currentStamina))
      ? Number(selLead.currentStamina)
      : selMaxStm;
    const canShowReadyBar = Boolean(
      selLead &&
      !state.pendingAssignment &&
      !state.inspectedTileId &&
      state.executionTimer === null
    );
    if (canShowReadyBar) {
      idleRestBar.classList.remove('hidden');
      const locStr = selLead.location || 'TH';
      const isAtTh = locStr === 'TH';
      const isOnStandby = selLead.status === 'standby';
      const displayUnit = isPairedSel
        ? `${pairMembers[0].name.split(' ')[0]} & ${pairMembers[1].name.split(' ')[0]}`
        : selLead.name;
      document.getElementById('idle-rest-label').textContent = isOnStandby
        ? `${isPairedSel ? 'Buddy Team (Standby)' : 'Standby'} — ${displayUnit} (${locStr})`
        : `${isPairedSel ? 'Buddy Team' : 'Orders'} — ${displayUnit} (${locStr})`;
      const stmLabel = document.getElementById('idle-rest-stm');
      if (isPairedSel) {
        const s0 = Number.isFinite(Number(pairMembers[0].currentStamina)) ? Number(pairMembers[0].currentStamina) : (pairMembers[0].maxStamina || 4);
        const s1 = Number.isFinite(Number(pairMembers[1].currentStamina)) ? Number(pairMembers[1].currentStamina) : (pairMembers[1].maxStamina || 4);
        const minStm = Math.min(s0, s1);
        stmLabel.textContent = `STM ${s0.toFixed(1)}/${pairMembers[0].maxStamina || 4} • ${s1.toFixed(1)}/${pairMembers[1].maxStamina || 4}`;
        stmLabel.className = `text-[10px] font-mono-tac font-bold shrink-0 ${
          minStm <= 0 ? 'text-rose-400' : minStm <= 1.5 ? 'text-amber-300' : 'text-cyan-300'
        }`;
      } else {
        stmLabel.textContent = `STM ${selCurStm.toFixed(1)}/${selMaxStm}`;
        stmLabel.className = `text-[10px] font-mono-tac font-bold shrink-0 ${
          selCurStm <= 0 ? 'text-rose-400' : selCurStm <= 1.5 ? 'text-amber-300' : 'text-emerald-300'
        }`;
      }

      const isFullStm = pairMembers.every((m) => {
        const ms = m.maxStamina || 4;
        const cs = Number.isFinite(Number(m.currentStamina)) ? Number(m.currentStamina) : ms;
        return cs >= ms - 0.01;
      });
      const btnQuick = document.getElementById('btn-idle-rest-quick');
      const btnFull = document.getElementById('btn-idle-rest-full');
      if (btnQuick) {
        btnQuick.disabled = isFullStm;
        btnQuick.textContent = isFullStm ? 'Rest 20m (Full STM)' : 'Rest 20m (+1 STM)';
      }
      if (btnFull) {
        btnFull.disabled = isFullStm;
        btnFull.textContent = isFullStm ? 'Full Rest (Max)' : 'Full Rest 1h 30m';
      }

      const ordersRow = document.getElementById('idle-orders-row');
      const btnReturnTh = document.getElementById('btn-idle-return-th');
      const btnStandby = document.getElementById('btn-idle-standby');

      const maxAttempts = CONFIG.TH_DUTY_MAX_ATTEMPTS ?? 2;
      const rosterAll = state.commanderState.roster || [];
      const pairIds = new Set(pairMembers.map((m) => m.id));
      const inFlightDuty = rosterAll.filter(
        (v) => !pairIds.has(v.id) && isBuddyLead(v) && (v.status === 'th_duty' || (v.status === 'returning_th' && v.returningForThDuty))
      ).length;
      const canThDuty = Boolean(
        pairMembers.some((m) => !m.didThIntelDuty) &&
        ((state.missionState.thDutyAttempts || 0) + inFlightDuty) < maxAttempts &&
        (state.missionState.intel || 0) < 10
      );

      // If already at TH and TH Duty is unavailable, hide TH Duty so only Standby / Cancel Standby shows cleanly
      const showReturnOrDutyBtn = !isAtTh || canThDuty;
      if (ordersRow) {
        ordersRow.className = showReturnOrDutyBtn ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-1 gap-1.5';
      }
      if (btnReturnTh) {
        btnReturnTh.classList.toggle('hidden', !showReturnOrDutyBtn);
        if (showReturnOrDutyBtn) {
          btnReturnTh.textContent = isAtTh ? 'TH Duty' : 'Return to TH';
          btnReturnTh.className = (isAtTh || canThDuty)
            ? 'btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide text-amber-200 border-amber-500/60 bg-amber-950/35'
            : 'btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide text-slate-200 border-slate-600/70';
        }
      }
      if (btnStandby) {
        if (isOnStandby) {
          btnStandby.textContent = 'Cancel Standby';
          btnStandby.className = 'btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide text-emerald-200 border-emerald-500/60 bg-emerald-950/35';
        } else {
          btnStandby.textContent = 'Standby';
          btnStandby.className = 'btn-secondary py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide text-sky-200 border-sky-500/55 bg-slate-800/80';
        }
      }

      // Row 3: Buddy Team Controls (Split Team if paired; compact Team Up w/ chips if solo at same location)
      const buddyRow = document.getElementById('idle-buddy-row');
      if (buddyRow) {
        if (isPairedSel) {
          buddyRow.classList.remove('hidden');
          buddyRow.innerHTML = `<button type="button" data-action="split-team" data-vol-id="${selLead.id}" class="btn-secondary w-full py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide text-cyan-200 border-cyan-500/60 bg-cyan-950/35 hover:bg-cyan-900/45 active:scale-95 transition">Split Team (${pairMembers[0].name.split(' ')[0]} &amp; ${pairMembers[1].name.split(' ')[0]})</button>`;
        } else {
          const sameLocSolos = rosterAll.filter(
            (v) =>
              v.id !== selLead.id &&
              !isBuddyPaired(v) &&
              (v.status === 'ready' || v.status === 'standby') &&
              (v.location || 'TH') === locStr
          ).slice(0, 3);
          if (sameLocSolos.length > 0) {
            buddyRow.classList.remove('hidden');
            buddyRow.innerHTML = sameLocSolos
              .map((p) => `<button type="button" data-action="team-up" data-vol-id="${selLead.id}" data-partner-id="${p.id}" class="flex-1 min-w-[110px] py-1.5 px-2 rounded-lg text-[10px] font-mono-tac font-bold uppercase tracking-wide bg-cyan-950/80 border border-cyan-400/70 text-cyan-200 hover:bg-cyan-900/75 active:scale-95 transition truncate">Team Up w/ ${p.name.split(' ')[0]}</button>`)
              .join('');
          } else {
            buddyRow.classList.add('hidden');
            buddyRow.innerHTML = '';
          }
        }
      }

      const assistBtn = document.getElementById('btn-idle-assist-extract');
      if (assistBtn) {
        const maxTeam = CONFIG.MAX_LITTER_TEAM_SIZE || 3;
        const needAssistPat = patients.find((p) => {
          if (p.status !== 'located' && p.status !== 'extracting') return false;
          if ((p.carrierIds || []).includes(selLead.id)) return false;
          const activeCnt = (p.carrierIds || []).length;
          const inFlightCnt = rosterAll.filter(
            (v) => !pairIds.has(v.id) && v.status === 'assisting_extract' && v.assistingPatientId === p.id
          ).length;
          return p.status === 'located' || (activeCnt + inFlightCnt) < maxTeam;
        });
        if (needAssistPat) {
          const isBegin = needAssistPat.status === 'located' && locStr === (needAssistPat.currentTileId || needAssistPat.tileId);
          assistBtn.classList.remove('hidden');
          assistBtn.dataset.patientId = needAssistPat.id;
          assistBtn.dataset.extractAction = isBegin ? 'begin' : 'assist';
          assistBtn.textContent = isBegin
            ? `Begin Extraction (${needAssistPat.name.split(' ')[0]}) → TH`
            : `Assist Extract (${needAssistPat.name.split(' ')[0]} @ ${needAssistPat.currentTileId || needAssistPat.tileId})`;
        } else {
          assistBtn.classList.add('hidden');
          assistBtn.dataset.patientId = '';
        }
      }
    } else {
      idleRestBar.classList.add('hidden');
    }
  }

  // Volunteer Bar (deduplicated: each solo searcher = 1 card, each paired Buddy Team = 1 condensed Team Pill)
  const volBar = document.getElementById('search-volunteer-bar');
  volBar.innerHTML = '';

  const fmtStatVal = (v) => {
    const n = Math.round((Number(v) || 0) * 10) / 10;
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  };

  const displayEntries = [];
  const placedIds = new Set();
  (state.commanderState.roster || []).forEach((vol) => {
    if (!vol || placedIds.has(vol.id)) return;
    const partner = getBuddyPartner(vol);
    if (partner && !placedIds.has(partner.id)) {
      const pair = getBuddyPairMembers(vol);
      const lead = pair[0];
      const mate = pair[1];
      placedIds.add(lead.id);
      placedIds.add(mate.id);
      const teamStats = getBuddyTeamEffectiveStats(lead, mate);
      displayEntries.push({
        kind: 'team',
        lead,
        partner: mate,
        teamStats,
        rtb: 0,
        rating: teamStats.combinedRating,
        sortName: lead.name || ''
      });
    } else {
      placedIds.add(vol.id);
      displayEntries.push({
        kind: 'solo',
        vol,
        rtb: vol.status === 'injured' ? 1 : 0,
        rating: getCrewCombinedRating(vol),
        sortName: vol.name || ''
      });
    }
  });

  displayEntries.sort((a, b) => {
    if (a.rtb !== b.rtb) return a.rtb - b.rtb;
    const diff = b.rating - a.rating;
    if (diff !== 0) return diff;
    return a.sortName.localeCompare(b.sortName);
  });

  const buildCrewStatusInfo = (vol) => {
    const isPulledOutRtb = vol.status === 'injured' && vol.rtbReason === 'pulled_out';
    const statusStyles = {
      ready: 'text-emerald-400',
      assigned: 'text-amber-400',
      resting: 'text-sky-300',
      returning_th: 'text-amber-300',
      th_duty: 'text-amber-300',
      standby: 'text-sky-300',
      extracting: 'text-cyan-300',
      assisting_extract: 'text-emerald-300',
      injured: isPulledOutRtb ? 'text-amber-400' : 'text-rose-400'
    };
    const locLabel = vol.location || 'HQ';
    const assignedTile = vol.assignedTileId && vol.assignedTileId !== 'TH'
      ? state.missionState.tiles.find((t) => t.id === vol.assignedTileId)
      : null;
    const carryingPat = vol.status === 'extracting' && vol.extractingPatientId
      ? patients.find((p) => p.id === vol.extractingPatientId)
      : null;
    const statusLabel =
      vol.status === 'ready' ? `Ready @ ${locLabel}`
      : vol.status === 'standby' ? `Standby @ ${locLabel}`
      : vol.status === 'extracting' ? `Carrying → TH (${formatDuration(carryingPat?.extractionEtaMinutes || vol.transitRemaining || 0)})`
      : vol.status === 'assisting_extract' ? `Assisting → ${vol.assignedTileId || '?'} (${formatDuration(vol.transitRemaining || 0)})`
      : vol.status === 'th_duty' ? `TH Duty ${formatDuration(vol.thDutyRemaining || 0)}`
      : vol.status === 'returning_th' ? `RTB → TH (${formatDuration(vol.transitRemaining || 0)})`
      : vol.status === 'resting'
        ? `Resting ${formatDuration(vol.restMinutesRemaining || 0)}`
      : vol.status === 'assigned'
        ? (vol.assignedTileId === 'TH'
            ? `HQ → TH (${formatDuration(vol.transitRemaining)})`
            : vol.transitRemaining > 0
              ? `${vol.moveOnly ? 'Moving' : 'Transit'} → ${vol.assignedTileId} (${formatDuration(vol.transitRemaining)})`
              : `Searching ${vol.assignedTileId} (${assignedTile ? Math.round(assignedTile.progress) : 0}%)`)
      : isPulledOutRtb ? 'Pulled Out - RTB' : 'Injured - RTB';

    return {
      isPulledOutRtb,
      statusClass: statusStyles[vol.status] || 'text-slate-300',
      statusLabel,
      carryingPat
    };
  };

  displayEntries.forEach((entry) => {
    if (entry.kind === 'team') {
      const { lead, partner, teamStats } = entry;
      const isSelected =
        (state.selectedVolunteerId === lead.id || state.selectedVolunteerId === partner.id) &&
        (lead.status === 'ready' || lead.status === 'standby');
      const { statusClass, statusLabel, carryingPat } = buildCrewStatusInfo(lead);

      const baseAvgTrv = ((lead.stats?.travelSpeed ?? 1) + (partner.stats?.travelSpeed ?? 1)) / 2;
      const baseAvgSrc = ((lead.stats?.searchSpeed ?? 1) + (partner.stats?.searchSpeed ?? 1)) / 2;
      const baseAvgCap = ((lead.stats?.capability ?? 1) + (partner.stats?.capability ?? 1)) / 2;
      const trvCls = teamStats.travelSpeed < baseAvgTrv ? 'text-rose-400' : 'text-slate-100';
      const srcCls = teamStats.searchSpeed < baseAvgSrc ? 'text-rose-400' : 'text-slate-100';
      const capCls = teamStats.capability < baseAvgCap ? 'text-rose-400' : 'text-slate-100';

      const stmPct = Math.max(0, Math.min(100, Math.round((teamStats.currentStamina / Math.max(1, teamStats.maxStamina)) * 100)));
      const fatigueThreshold = CONFIG.STAMINA_FATIGUED_THRESHOLD ?? 1.0;
      const stmBarClass = teamStats.hasExhaustedMember
        ? 'bg-rose-500'
        : teamStats.minCurrentStamina <= fatigueThreshold
          ? 'bg-amber-400'
          : 'bg-emerald-400';
      const stmTextClass = teamStats.hasExhaustedMember
        ? 'text-rose-400'
        : teamStats.minCurrentStamina <= fatigueThreshold
          ? 'text-amber-300'
          : 'text-emerald-300';

      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.volId = lead.id;
      card.dataset.partnerVolId = partner.id;
      card.className = `text-left p-2.5 rounded-xl border transition active:scale-[0.98] ${
        isSelected
          ? 'bg-cyan-950/50 border-cyan-400/95 ring-1 ring-cyan-400/50'
          : lead.status === 'extracting'
            ? 'bg-cyan-950/40 border-cyan-400/80'
            : lead.status === 'assisting_extract'
              ? 'bg-emerald-950/35 border-emerald-400/65'
              : teamStats.hasExhaustedMember || teamStats.hasInjuredMember
                ? 'bg-cyan-950/25 border-rose-500/70'
                : 'bg-cyan-950/20 border-cyan-500/65'
      }`;
      card.innerHTML = `
        <div class="flex items-center justify-between gap-1">
          <div class="flex items-center gap-1 shrink-0">
            <span class="text-[8px] font-mono-tac font-extrabold uppercase px-1.5 py-0.2 rounded bg-cyan-950/95 text-cyan-200 border border-cyan-400/75">TEAM</span>
            ${carryingPat ? `<span class="text-[8px] font-mono-tac font-bold uppercase px-1 rounded bg-cyan-950/90 text-cyan-200 border border-cyan-400/70">EXT ${carryingPat.carrierIds?.length || 2}/3</span>` : ''}
            ${teamStats.hasInjuredMember ? '<span class="text-[7px] font-mono-tac font-extrabold uppercase px-1 py-0.2 rounded bg-rose-950/90 text-rose-300 border border-rose-500/70">INJ</span>' : ''}
          </div>
          <div class="flex items-center gap-1 min-w-0">
            <span class="text-[9px] font-mono-tac ${statusClass} font-semibold truncate">${statusLabel}</span>
            ${isSelected ? '<span class="w-2 h-2 rounded-full bg-cyan-400 shrink-0"></span>' : ''}
          </div>
        </div>
        <div class="mt-1 space-y-0.2">
          <div class="text-xs font-bold text-white leading-tight truncate">${lead.name}</div>
          <div class="text-xs font-bold text-cyan-100/95 leading-tight truncate">${partner.name}</div>
        </div>
        <div class="mt-1 space-y-0.5">
          <div class="flex items-center justify-between gap-1 text-[8px] font-mono-tac">
            <div class="flex items-center gap-1">
              <span class="text-slate-500 font-bold">STM</span>
              ${teamStats.hasExhaustedMember
                ? '<span class="text-[7px] font-mono-tac font-bold uppercase px-1 rounded bg-rose-600 text-white">EXHAUSTED</span>'
                : teamStats.hasFatiguedMember
                  ? '<span class="text-[7px] font-mono-tac font-bold uppercase px-1 rounded bg-rose-950/90 text-rose-300 border border-rose-500/70">LOW STM</span>'
                  : ''
              }
            </div>
            <span class="${stmTextClass} font-bold">${teamStats.currentStamina.toFixed(1)}/${fmtStatVal(teamStats.maxStamina)}</span>
          </div>
          <div class="w-full h-1 bg-slate-900 rounded-full overflow-hidden">
            <div class="h-full ${stmBarClass} rounded-full transition-all" style="width:${stmPct}%"></div>
          </div>
        </div>
        <div class="flex items-center gap-1.5 mt-1 pt-1 border-t border-cyan-900/60 text-[9px] font-mono-tac text-slate-400">
          <span title="Averaged Travel Speed (+15% Buddy speed)">TRV:<strong class="${trvCls}">${fmtStatVal(teamStats.travelSpeed)}</strong></span>
          <span class="text-slate-600">&bull;</span>
          <span title="Averaged Search Speed (+30% Buddy speed)">SRC:<strong class="${srcCls}">${fmtStatVal(teamStats.searchSpeed)}</strong></span>
          <span class="text-slate-600">&bull;</span>
          <span title="Averaged Capability (R1-R5 Risk Cap 5%-20%)">CAP:<strong class="${capCls}">${fmtStatVal(teamStats.capability)}</strong></span>
        </div>
      `;
      volBar.appendChild(card);
      return;
    }

    const vol = entry.vol;
    const isSelected = vol.id === state.selectedVolunteerId && (vol.status === 'ready' || vol.status === 'standby');
    const { isPulledOutRtb, statusClass, statusLabel, carryingPat } = buildCrewStatusInfo(vol);

    const effStats = getEffectiveVolunteerStats(vol);
    const baseTrv = vol.stats?.travelSpeed ?? 1;
    const baseSrc = vol.stats?.searchSpeed ?? 1;
    const baseCap = vol.stats?.capability ?? 1;
    const trvCls = effStats.travelSpeed < baseTrv ? 'text-rose-400' : 'text-slate-200';
    const srcCls = effStats.searchSpeed < baseSrc ? 'text-rose-400' : 'text-slate-200';
    const capCls = effStats.capability < baseCap ? 'text-rose-400' : 'text-slate-200';

    const maxStm = vol.maxStamina || 4;
    const curStm = Number.isFinite(Number(vol.currentStamina)) ? Number(vol.currentStamina) : maxStm;
    const stmPct = Math.max(0, Math.min(100, Math.round((curStm / Math.max(1, maxStm)) * 100)));
    const isExhausted = curStm <= 0 && vol.status !== 'injured';
    const isLowStm = curStm > 0 && curStm <= (CONFIG.STAMINA_LOW_THRESHOLD ?? 1.5);
    const stmBarClass = curStm <= 0 ? 'bg-rose-500' : isLowStm ? 'bg-amber-400' : 'bg-emerald-400';
    const stmTextClass = curStm <= 0 ? 'text-rose-400' : isLowStm ? 'text-amber-300' : 'text-emerald-300';

    const card = document.createElement('button');
    card.type = 'button';
    card.dataset.volId = vol.id;
    card.className = `text-left p-2.5 rounded-xl border transition active:scale-[0.98] ${
      isSelected
        ? 'bg-emerald-950/50 border-emerald-500/80'
        : isPulledOutRtb
          ? 'bg-amber-950/20 border-amber-700/55 opacity-75'
          : vol.status === 'injured'
            ? 'bg-rose-950/20 border-rose-900/50 opacity-70'
            : vol.status === 'extracting'
              ? 'bg-cyan-950/35 border-cyan-400/75'
              : vol.status === 'assisting_extract'
                ? 'bg-emerald-950/35 border-emerald-400/65'
                : vol.status === 'standby'
                  ? 'bg-sky-950/25 border-sky-600/55'
              : vol.status === 'th_duty' || vol.status === 'returning_th'
                ? 'bg-amber-950/30 border-amber-500/60'
                : vol.status === 'resting'
                  ? 'bg-sky-950/35 border-sky-500/60'
                  : isExhausted || vol.injuredInField
                    ? 'bg-amber-950/25 border-rose-600/65'
                    : 'bg-[#11161c] border-slate-700/80'
    }`;
    card.innerHTML = `
      <div class="flex items-center justify-between gap-1">
        <span class="text-xs font-bold text-white truncate">${vol.name}</span>
        <div class="flex items-center gap-1 shrink-0">
          ${carryingPat ? `<span class="text-[8px] font-mono-tac font-bold uppercase px-1 rounded bg-cyan-950/90 text-cyan-200 border border-cyan-400/70">TEAM ${carryingPat.carrierIds?.length || 1}/3</span>` : ''}
          ${vol.type === 'employee' ? '<span class="text-[8px] font-mono-tac font-bold uppercase px-1 rounded bg-sky-950/90 text-sky-300 border border-sky-700/70">PRO</span>' : ''}
          ${isSelected ? '<span class="w-2 h-2 rounded-full bg-emerald-400"></span>' : ''}
        </div>
      </div>
      <div class="flex items-center justify-between gap-1 mt-0.5">
        <span class="text-[10px] font-mono-tac ${statusClass} font-semibold truncate">
          ${statusLabel}
        </span>
        <div class="flex items-center gap-1 shrink-0">
          ${isExhausted
            ? '<span class="text-[7px] font-mono-tac font-bold uppercase px-1 py-0.5 rounded bg-rose-600 text-white shrink-0">EXHAUSTED</span>'
            : ''
          }
          ${vol.injuredInField && vol.status !== 'injured'
            ? '<span class="text-[7px] font-mono-tac font-bold uppercase px-1 py-0.5 rounded bg-rose-950/90 text-rose-300 border border-rose-600/60 shrink-0 whitespace-nowrap">Injured (In Field)</span>'
            : ''
          }
        </div>
      </div>
      <div class="mt-1 space-y-0.5">
        <div class="flex items-center justify-between text-[8px] font-mono-tac">
          <span class="text-slate-500 font-bold">STM</span>
          <span class="${stmTextClass} font-bold">${curStm.toFixed(1)}/${maxStm}</span>
        </div>
        <div class="w-full h-1 bg-slate-900 rounded-full overflow-hidden">
          <div class="h-full ${stmBarClass} rounded-full transition-all" style="width:${stmPct}%"></div>
        </div>
      </div>
      <div class="flex items-center gap-1.5 mt-1 pt-1 border-t border-slate-800/80 text-[9px] font-mono-tac text-slate-400">
        <span title="Travel Speed (1-5): Reduces transit time">TRV:<strong class="${trvCls}">${effStats.travelSpeed}</strong></span>
        <span title="Search Speed (1-5): Reduces time to clear a quadrant">SRC:<strong class="${srcCls}">${effStats.searchSpeed}</strong></span>
        <span title="Capability (1-5): Reduces injury chance in high-risk terrain">CAP:<strong class="${capCls}">${effStats.capability}</strong></span>
      </div>
    `;
    volBar.appendChild(card);
  });

  // Standing Orders toggle state
  const standingMode = state.commanderState.standingOrders === 'autosearch' ? 'autosearch' : 'checkin';
  const btnCheckIn = document.getElementById('btn-standing-checkin');
  const btnAutoSearch = document.getElementById('btn-standing-autosearch');
  if (btnCheckIn && btnAutoSearch) {
    btnCheckIn.className = standingMode === 'checkin'
      ? 'px-2 py-1 rounded-md text-[9px] font-mono-tac font-bold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'px-2 py-1 rounded-md text-[9px] font-mono-tac font-bold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnAutoSearch.className = standingMode === 'autosearch'
      ? 'px-2 py-1 rounded-md text-[9px] font-mono-tac font-bold uppercase tracking-wide bg-emerald-400 text-slate-950 transition'
      : 'px-2 py-1 rounded-md text-[9px] font-mono-tac font-bold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }

  // Execute / Split (Assign Idle Crew + Run Anyway) Button State
  const btnExec = document.getElementById('btn-execute-turn');
  const btnRunAnyway = document.getElementById('btn-execute-run-anyway');
  if (btnExec) {
    const isRunning = state.executionTimer !== null;
    const roster = state.commanderState.roster || [];
    const anyActive = roster.some(
      (v) =>
        (v.status === 'assigned' && v.assignedTileId) ||
        v.status === 'resting' ||
        v.status === 'returning_th' ||
        v.status === 'th_duty' ||
        v.status === 'extracting' ||
        v.status === 'assisting_extract'
    );
    const healthyCrew = roster.filter((v) => v.status !== 'injured');
    const allOnStandby = !isRunning && !anyActive && healthyCrew.length > 0 && healthyCrew.every((v) => v.status === 'standby');
    const idleCount = roster.filter((v) => v.status === 'ready' && isBuddyLead(v)).length;
    const blockingIdleCount = !isRunning && hasPendingCrewTasks() ? idleCount : 0;
    const idleLabel = state.missionState.hasTrailheadArrival ? 'Execute' : 'To Trailhead';

    // Keep clickable when blocking idle crew exist OR all active crew are on Standby (so toast explains)
    const nextDisabled = !isRunning && blockingIdleCount === 0 && !anyActive && !allOnStandby;
    const nextStateKey = isRunning
      ? 'running'
      : blockingIdleCount > 0
        ? `idle-split:${blockingIdleCount}:${anyActive ? 1 : 0}`
        : allOnStandby
          ? 'all-standby'
          : `idle:${idleLabel}`;

    if (btnExec.disabled !== nextDisabled) {
      btnExec.disabled = nextDisabled;
    }
    if (btnRunAnyway) {
      btnRunAnyway.disabled = !anyActive;
    }
    if (btnExec.dataset.execState !== nextStateKey) {
      btnExec.dataset.execState = nextStateKey;
      if (isRunning) {
        btnExec.className = 'btn-secondary w-full py-3 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5';
        if (btnRunAnyway) btnRunAnyway.className = 'hidden';
      } else if (blockingIdleCount > 0) {
        btnExec.className = 'flex-[68] min-w-0 py-3 px-2 rounded-xl text-xs font-mono-tac font-extrabold uppercase tracking-wide flex items-center justify-center gap-1.5 bg-amber-950/60 border border-amber-500/65 text-amber-200 active:scale-[0.98] transition truncate';
        if (btnRunAnyway) {
          btnRunAnyway.className = 'flex-[32] min-w-0 py-3 px-2 rounded-xl text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-slate-800/95 hover:bg-slate-700 border border-amber-500/55 text-amber-300 active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap text-center';
        }
      } else if (allOnStandby) {
        btnExec.className = 'w-full py-3 rounded-xl text-xs font-mono-tac font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 bg-slate-800/90 border border-sky-500/50 text-sky-200 active:scale-[0.98] transition';
        if (btnRunAnyway) btnRunAnyway.className = 'hidden';
      } else {
        btnExec.className = 'btn-primary w-full py-3 rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5';
        if (btnRunAnyway) btnRunAnyway.className = 'hidden';
      }
      const dotEl = document.getElementById('exec-btn-dot');
      const lblEl = document.getElementById('exec-btn-label');
      if (dotEl) dotEl.classList.toggle('hidden', !isRunning);
      if (lblEl) {
        lblEl.textContent = isRunning
          ? 'Running... (Tap to Pause)'
          : blockingIdleCount > 0
            ? `Assign Idle Crew (${blockingIdleCount})`
            : allOnStandby
              ? 'All Crew on Standby'
              : idleLabel;
      }
    }
  }
}

/**
 * Briefly scrolls to and pulses an idle searcher's crew card in #search-volunteer-bar
 * so the player immediately sees who needs orders before starting mission time.
 */
export function pulseIdleCrewCard(volId) {
  if (!volId) return;
  const volBar = document.getElementById('search-volunteer-bar');
  if (!volBar) return;
  const vol = state.commanderState?.roster?.find((v) => v.id === volId);
  const leadId = vol ? (getBuddyPairMembers(vol)[0]?.id || volId) : volId;
  const card =
    volBar.querySelector(`button[data-vol-id="${leadId}"]`) ||
    volBar.querySelector(`button[data-partner-vol-id="${volId}"]`);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  card.classList.add('ring-2', 'ring-amber-400', 'animate-pulse');
  clearTimeout(card._pulseTimer);
  card._pulseTimer = setTimeout(() => {
    card.classList.remove('ring-2', 'ring-amber-400', 'animate-pulse');
  }, 1400);
}

/**
 * Populates the Field Radio & Intel Modal with current Intel, Assumed Quadrant,
 * Current/Forecasted Weather, and the full mission Radio Transcript.
 */
export function renderRadioModal() {
  if (!state.missionState) return;

  const intel = Math.max(0, Math.min(10, Number(state.missionState.intel) || 0));
  document.getElementById('radio-modal-intel-val').textContent = `${intel} / 10`;
  const barEl = document.getElementById('radio-modal-intel-bar');
  barEl.style.width = `${intel * 10}%`;
  barEl.className = `h-full rounded-full transition-all ${
    intel >= 8 ? 'bg-emerald-400' : intel >= 4 ? 'bg-amber-400' : 'bg-slate-500'
  }`;

  let intelDesc = 'No confirmed location leads yet.';
  if (intel >= 10) intelDesc = 'Exact patient quadrant confirmed.';
  else if (intel >= 8) intelDesc = 'High accuracy: within 1 quadrant of subject.';
  else if (intel >= 6) intelDesc = 'Good lead: within 2 quadrants of subject.';
  else if (intel >= 4) intelDesc = 'Moderate lead: within 3 quadrants of subject.';
  else if (intel >= 1) intelDesc = 'Rough lead: general search area only.';
  document.getElementById('radio-modal-intel-desc').textContent = intelDesc;

  const patients = state.missionState.patients || [];
  const isMulti = patients.length > 1;
  const assumedEl = document.getElementById('radio-modal-assumed-quad');
  assumedEl.textContent = intel > 0 && state.missionState.assumedTileId ? state.missionState.assumedTileId : '?';

  const assumedListEl = document.getElementById('radio-modal-assumed-list');
  if (assumedListEl) {
    if (isMulti) {
      assumedListEl.classList.remove('hidden');
      assumedListEl.innerHTML = `
        <div class="text-[9px] font-mono-tac uppercase tracking-wider text-slate-400 font-bold">Per-Patient Sector Leads</div>
        <div class="space-y-1">
          ${patients.map((p, idx) => {
            const cIdx = Number.isInteger(p.colorIndex) ? p.colorIndex % PATIENT_INTEL_COLORS.length : idx % PATIENT_INTEL_COLORS.length;
            const col = PATIENT_INTEL_COLORS[cIdx] || PATIENT_INTEL_COLORS[0];
            let rightTxt = '?';
            let rightCls = 'text-slate-400';
            if (p.status === 'rescued') {
              rightTxt = 'RESCUED ✓';
              rightCls = 'text-emerald-400';
            } else if (p.status === 'lost') {
              rightTxt = 'LOST';
              rightCls = 'text-rose-400';
            } else if (p.status === 'located' || p.status === 'extracting') {
              rightTxt = `LOCATED @ ${p.currentTileId || p.tileId}`;
              rightCls = 'text-cyan-300';
            } else if (intel > 0 && p.assumedTileId) {
              rightTxt = p.assumedTileId;
              rightCls = col.textClass;
            }
            return `
              <div class="flex items-center justify-between gap-2 text-[11px] font-mono-tac bg-[#0d1217] border border-slate-800/80 rounded-lg px-2 py-1">
                <span class="inline-flex items-center gap-1.5 min-w-0">
                  <span class="w-2 h-2 rounded-full ${col.dotClass} shrink-0"></span>
                  <span class="text-slate-200 font-semibold truncate">${p.name}</span>
                </span>
                <span class="font-extrabold shrink-0 ${rightCls}">${rightTxt}</span>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else {
      assumedListEl.classList.add('hidden');
      assumedListEl.innerHTML = '';
    }
  }

  const curWx = state.missionState.currentWeather || WEATHER_TYPES[0];
  const fcWx = state.missionState.forecastWeather || null;
  document.getElementById('radio-modal-wx-current-name').textContent = `${curWx.icon} ${curWx.name}`;
  document.getElementById('radio-modal-wx-current-fx').textContent = curWx.effectText;

  const fcNameEl = document.getElementById('radio-modal-wx-forecast-name');
  const fcFxEl = document.getElementById('radio-modal-wx-forecast-fx');
  const etaEl = document.getElementById('radio-modal-wx-eta');
  if (fcWx) {
    fcNameEl.textContent = `${fcWx.icon} ${fcWx.name}`;
    fcFxEl.textContent = fcWx.effectText;
    etaEl.textContent = 'Expected Later';
    etaEl.className = 'text-[9px] font-mono-tac text-amber-300 font-semibold';
  } else {
    fcNameEl.textContent = 'Holding Steady';
    fcFxEl.textContent = 'No further weather shifts forecast';
    etaEl.textContent = 'Steady';
    etaEl.className = 'text-[9px] font-mono-tac text-emerald-400 font-bold';
  }

  const logs = Array.isArray(state.missionState.fullRadioLog) && state.missionState.fullRadioLog.length > 0
    ? state.missionState.fullRadioLog
    : (state.missionState.radioLog || []);
  document.getElementById('radio-modal-log-count').textContent = `${logs.length} ${logs.length === 1 ? 'entry' : 'entries'}`;

  // Display newest transmission at the top without mutating chronological fullRadioLog
  const displayLogs = [...logs].reverse();
  const transcriptEl = document.getElementById('radio-modal-transcript');
  transcriptEl.innerHTML = displayLogs
    .map((line, i) => {
      const raw = String(line ?? '');
      const m = raw.match(/^(\[\d{2,}:\d{2}\])\s+(.*)$/);
      const formatted = m
        ? `<span class="text-emerald-400/90 font-bold mr-1">${m[1]}</span><span>${m[2]}</span>`
        : raw;
      return `<div class="pb-1.5 ${i < displayLogs.length - 1 ? 'border-b border-slate-800/70' : ''}">${formatted}</div>`;
    })
    .join('');
  transcriptEl.scrollTop = 0;

  const radioCopyBtn = document.getElementById('btn-radio-copy-report');
  if (radioCopyBtn) {
    clearTimeout(radioCopyBtn._copyTimer);
    radioCopyBtn.textContent = 'Copy Playtest Log';
    radioCopyBtn.className = 'btn-secondary w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wider text-sky-200 border-sky-500/50 hover:bg-slate-800';
  }
}

/**
 * Copies the formatted Playtest Report (Debrief or Mid-Mission Live Snapshot),
 * briefly flips the tapped button to "Copied ✓" for 2s, and shows an emerald toast.
 */
export async function handleCopyPlaytestReport(btnEl, mode = 'auto') {
  const defaultLabel = mode === 'live' ? 'Copy Playtest Log' : 'Copy';
  const defaultCls = mode === 'live'
    ? 'btn-secondary w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wider text-sky-200 border-sky-500/50 hover:bg-slate-800'
    : 'btn-secondary py-2 px-2 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wide text-sky-200 border-sky-500/50 hover:bg-slate-800';

  const res = await copyPlaytestReport(mode);
  if (res.ok) {
    if (btnEl) {
      clearTimeout(btnEl._copyTimer);
      btnEl.textContent = 'Copied ✓';
      btnEl.className = mode === 'live'
        ? 'w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac font-extrabold uppercase tracking-wider bg-emerald-950/90 border border-emerald-400/80 text-emerald-200 transition'
        : 'py-2 px-2 rounded-xl text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-emerald-950/90 border border-emerald-400/80 text-emerald-200 transition';
      btnEl._copyTimer = setTimeout(() => {
        btnEl.textContent = defaultLabel;
        btnEl.className = defaultCls;
      }, 2000);
    }
    showToast('Playtest report copied — paste into text or Discord!', 'emerald');
  } else {
    showToast('Could not copy automatically — try .txt instead.', 'amber');
  }
}

/**
 * Triggers 1-tap native mobile Web Share API (attaching .txt File or plain text),
 * silently ignoring user cancellation (AbortError), and falling back cleanly to
 * .txt download + clipboard copy on desktop browsers.
 */
export async function handleSharePlaytestReport(btnEl, mode = 'auto') {
  const defaultCls = 'py-2 px-2 rounded-xl text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-sky-500/90 hover:bg-sky-400 text-slate-950 border border-sky-300/70 active:scale-95 transition';
  const res = await sharePlaytestReport(mode);
  if (res.aborted) return;

  if (res.ok) {
    if (btnEl) {
      clearTimeout(btnEl._shareTimer);
      btnEl.textContent = 'Shared ✓';
      btnEl.className = 'py-2 px-2 rounded-xl text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-emerald-500/90 text-slate-950 border border-emerald-300/80 transition';
      btnEl._shareTimer = setTimeout(() => {
        btnEl.textContent = 'Share';
        btnEl.className = defaultCls;
      }, 2000);
    }
    if (res.method === 'download_and_copy') {
      showToast('Report downloaded (.txt) & copied to clipboard.', 'emerald');
    } else {
      showToast('Playtest report shared!', 'emerald');
    }
  } else {
    showToast('Could not share report — try Copy or .txt.', 'amber');
  }
}

/**
 * Triggers a clean .txt download of the formatted Playtest Report and shows a toast.
 */
export function handleDownloadPlaytestReport(mode = 'auto') {
  const res = downloadPlaytestReport(mode);
  if (res.ok) {
    showToast(`Downloaded ${res.filename}`, 'emerald');
  } else {
    showToast('Could not download .txt report.', 'rose');
  }
}

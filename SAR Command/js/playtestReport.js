import {
  CONFIG,
  PLAYTEST_VERSION,
  CARRY_TIERS,
  formatOwnedEquipmentNames,
  formatClockHHMM,
  formatDuration,
  formatMoney
} from './config.js';
import { state } from './state.js';

/* =======================================================
   PLAYTEST REPORT GENERATOR, MOBILE CLIPBOARD & .TXT EXPORT
   (Always active even when DEV_MODE = false)
   ======================================================= */

function formatSignedDelta(delta) {
  if (delta === null || delta === undefined || Number.isNaN(Number(delta))) return 'N/A';
  const n = Math.round(Number(delta));
  return n > 0 ? `+${n}` : String(n);
}

function formatSearchLimitHours(totalMinutes) {
  const hrs = (Number(totalMinutes) || 0) / 60;
  const formatted = Number.isInteger(hrs) ? String(hrs) : hrs.toFixed(1);
  return `${formatted}h`;
}

/**
 * Formats a real-world elapsed duration (milliseconds) into a clean human-readable string:
 * e.g., 45s, 4m 18s, 1h 06m 12s.
 */
export function formatRealDuration(ms) {
  const totalSec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad2 = (n) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}h ${pad2(mins)}m ${pad2(secs)}s`;
  if (mins > 0) return `${mins}m ${pad2(secs)}s`;
  return `${secs}s`;
}

function formatPatientLine(pat) {
  const tierLabel = (CARRY_TIERS[pat.carryTier] || CARRY_TIERS.assisted).label;
  let statusText = 'In Progress';
  if (pat.status === 'rescued') {
    statusText = 'Rescued';
  } else if (pat.status === 'lost') {
    statusText = pat.lossStage === 'extraction' ? 'Lost (Extraction)' : 'Lost (Search)';
  } else if (pat.status === 'located') {
    statusText = `In Progress (Located @ ${pat.currentTileId || pat.tileId || '?'})`;
  } else if (pat.status === 'extracting') {
    statusText = `In Progress (Extracting @ ${pat.currentTileId || pat.tileId || '?'})`;
  } else if (pat.status === 'missing') {
    statusText = 'In Progress (Missing)';
  }

  const searchLeft = formatClockHHMM(pat.minutesRemaining ?? 0);
  const extractLeft =
    pat.extractionMinutesRemaining !== null && pat.extractionMinutesRemaining !== undefined
      ? formatClockHHMM(pat.extractionMinutesRemaining)
      : 'N/A';

  return `  - ${pat.name} (${pat.severity}, ${tierLabel}): ${statusText} | Search Left: ${searchLeft} | Extract Left: ${extractLeft}`;
}

function formatRadioReportLine(entry, fallbackMinutes = 0) {
  if (entry && typeof entry === 'object') {
    const mins = entry.elapsedMinutes ?? entry.time ?? fallbackMinutes;
    const body = String(entry.text ?? entry.message ?? '').trim();
    if (!body) return '';
    if (/^\[\d{2,}:\d{2}\]\s/.test(body)) return body;
    return `[${formatClockHHMM(mins)}] ${body}`;
  }
  const text = String(entry ?? '').trim();
  if (!text) return '';
  if (/^\[\d{2,}:\d{2}\]\s/.test(text)) return text;
  return `[${formatClockHHMM(fallbackMinutes)}] ${text}`;
}

/**
 * Resolves either the completed mission snapshot (Debrief / Game Over / Victory)
 * or a live mid-mission snapshot (Field Radio modal).
 */
function resolveReportData(mode = 'auto') {
  const useLive = mode === 'live' || (!state.lastDebrief?.missionSnapshot && Boolean(state.missionState));

  if (!useLive && state.lastDebrief?.missionSnapshot) {
    return { isLive: false, snap: state.lastDebrief.missionSnapshot };
  }

  const ms = state.missionState;
  const cmd = state.commanderState;
  if (!ms || !cmd) return null;

  const rep = ms.report || {};
  const tel = ms.telemetry || {};
  const roster = Array.isArray(cmd.roster) ? cmd.roster : [];
  const paidCount = roster.filter((v) => v.type === 'employee').length;
  const volCount = roster.length - paidCount;
  const ownedGear = formatOwnedEquipmentNames(cmd);
  const nowMs = Date.now();
  const realStartMs = Number.isFinite(Number(tel.realStartMs)) ? Number(tel.realStartMs) : nowMs;
  const isFrozen = tel.realEndMs !== null && tel.realEndMs !== undefined;
  const liveTotalMs = isFrozen ? Math.max(0, Number(tel.realTotalMs) || 0) : Math.max(0, nowMs - realStartMs);
  const rawPausedMs = isFrozen
    ? (Number(tel.realPausedMs) || 0)
    : (Number(tel.realPausedMs) || 0) + (Number.isFinite(Number(tel.realPauseStartedAtMs)) ? Math.max(0, nowMs - Number(tel.realPauseStartedAtMs)) : 0);
  const livePausedMs = Math.max(0, Math.min(rawPausedMs, liveTotalMs));
  const liveActiveMs = Math.max(0, liveTotalMs - livePausedMs);

  return {
    isLive: true,
    snap: {
      commander: {
        commanderName: cmd.commanderName || 'Commander',
        townName: cmd.townName || 'Unknown',
        difficulty: cmd.difficulty === 'hard' ? 'Hard' : 'Easy',
        hqLevel: Number.isFinite(Number(cmd.station?.level)) ? Number(cmd.station.level) : 0,
        agencyStanding: cmd.agencyStanding ?? (CONFIG.AGENCY_STANDING_START ?? 3),
        standingMax: CONFIG.AGENCY_STANDING_MAX ?? 15,
        standingDelta: null,
        strikes: cmd.consecutiveFailures || 0,
        maxStrikes: CONFIG.MAX_CONSECUTIVE_FAILURES || 4,
        money: cmd.money || 0,
        influence: cmd.influence || 0,
        ownedEquipmentNames: ownedGear
      },
      report: {
        type: rep.type || 'Unknown Incident',
        gridSize: ms.gridSize || rep.gridSize || 4,
        isNight: Boolean(ms.isNight || rep.isNight),
        isChainedMission: Boolean(ms.isChainedMission || rep.isBackToBackCallout),
        location: rep.location || 'Backcountry',
        maxMinutes: rep.maxMinutes ?? Math.round((rep.maxHours ?? 12) * 60)
      },
      telemetry: {
        intelStart: tel.intelStart ?? (rep.intel || 0),
        weatherStart: tel.weatherStart || ms.currentWeather?.name || 'Clear Skies',
        weatherEnd: tel.weatherEnd || ms.currentWeather?.name || 'Clear Skies',
        weatherHistory: Array.isArray(tel.weatherHistory) && tel.weatherHistory.length > 0
          ? [...tel.weatherHistory]
          : [tel.weatherStart || ms.currentWeather?.name || 'Clear Skies'],
        restsTaken: tel.restsTaken || 0,
        pullOutsFunny: tel.pullOutsFunny || 0,
        injuries: tel.injuries || 0,
        transitSetbacks: tel.transitSetbacks || 0,
        influenceOverrides: tel.influenceOverrides || 0,
        thDutyRolls: Array.isArray(tel.thDutyRolls) ? [...tel.thDutyRolls] : [],
        litterAssists: tel.litterAssists || 0,
        buddyTeamsFormed: tel.buddyTeamsFormed || 0,
        agenciesCalled: Array.isArray(tel.agenciesCalled) && tel.agenciesCalled.length > 0
          ? [...tel.agenciesCalled]
          : (ms.agencySupportUsed
              ? [`${ms.agencySupportUsed.agencyName} — ${ms.agencySupportUsed.tierName} (-${ms.agencySupportUsed.influenceCost} Inf)`]
              : []),
        idleOverridesUsed: tel.idleOverridesUsed || 0,
        severeWeatherStayBonus: Number(ms.severeWeatherStayBonus) || 0,
        realStartMs,
        realEndMs: isFrozen ? Number(tel.realEndMs) : null,
        realTotalMs: liveTotalMs,
        realPausedMs: livePausedMs,
        realActiveMs: liveActiveMs
      },
      intelEnd: ms.intel || 0,
      minutesElapsed: ms.minutesElapsed || 0,
      outcomeLabel: 'In Progress (Mid-Mission Snapshot)',
      patients: (ms.patients || []).map((p) => ({
        name: p.name,
        severity: p.severity,
        carryTier: p.carryTier || 'assisted',
        status: p.status,
        lossStage: p.lossStage || null,
        tileId: p.tileId,
        currentTileId: p.currentTileId || p.tileId,
        minutesRemaining: p.minutesRemaining ?? 0,
        extractionMinutesRemaining: p.extractionMinutesRemaining ?? null
      })),
      crewCounts: { total: roster.length, paid: paidCount, vol: volCount },
      fullRadioLog: Array.isArray(ms.fullRadioLog) ? [...ms.fullRadioLog] : []
    }
  };
}

/**
 * Builds the structured plain-text SAR Command Playtest Report for sharing via
 * clipboard (text / Discord / email) or .txt download.
 */
export function buildPlaytestReport(mode = 'auto') {
  const resolved = resolveReportData(mode);
  if (!resolved) {
    return `=== SAR COMMAND PLAYTEST REPORT (${PLAYTEST_VERSION}) ===\nNo active or completed mission data available.`;
  }

  const { snap } = resolved;
  const c = snap.commander;
  const r = snap.report;
  const t = snap.telemetry;
  const standMax = c.standingMax || (CONFIG.AGENCY_STANDING_MAX ?? 15);
  const deltaStr = formatSignedDelta(c.standingDelta);
  const dayNight = r.isNight ? 'Night' : 'Day';
  const backToBackText = r.isChainedMission ? 'Yes' : 'No';
  const gearList = Array.isArray(c.ownedEquipmentNames) && c.ownedEquipmentNames.length > 0
    ? c.ownedEquipmentNames.join(', ')
    : 'None';
  const agencyList = Array.isArray(t.agenciesCalled) && t.agenciesCalled.length > 0
    ? t.agenciesCalled.join(', ')
    : 'None';
  const thRolls = Array.isArray(t.thDutyRolls) && t.thDutyRolls.length > 0
    ? t.thDutyRolls.join(', ')
    : 'None';
  const idleOverrideSuffix = t.idleOverridesUsed > 0 ? ` | Run Anyway: ${t.idleOverridesUsed}` : '';

  const patientLines = (snap.patients || []).length > 0
    ? snap.patients.map(formatPatientLine)
    : ['  - None recorded'];

  const radioLines = Array.isArray(snap.fullRadioLog) && snap.fullRadioLog.length > 0
    ? snap.fullRadioLog
        .map((entry) => formatRadioReportLine(entry, snap.minutesElapsed || 0))
        .filter(Boolean)
    : ['(No radio entries logged)'];

  const icNotes = !resolved.isLive
    ? String(document.getElementById('debrief-ic-notes')?.value ?? '').trim()
    : '';

  const wxHist = Array.isArray(t.weatherHistory) && t.weatherHistory.length > 0
    ? t.weatherHistory
    : (t.weatherStart && t.weatherEnd && t.weatherStart !== t.weatherEnd
        ? [t.weatherStart, t.weatherEnd]
        : [t.weatherStart || 'Clear Skies']);
  const weatherSummaryLine = wxHist.length <= 1
    ? `${wxHist[0]} (Steady)`
    : wxHist.join(' → ');

  const stormBonusPct = Math.round((Number(t.severeWeatherStayBonus) || 0) * 100);
  const stormBonusSuffix = stormBonusPct > 0 ? ` | Storm Bonus: +${stormBonusPct}%` : '';
  const realTotalMs = Number(t.realTotalMs) || 0;
  const realPausedMs = Math.min(Number(t.realPausedMs) || 0, realTotalMs);
  const realActiveMs = Number.isFinite(Number(t.realActiveMs))
    ? Math.max(0, Number(t.realActiveMs))
    : Math.max(0, realTotalMs - realPausedMs);

  const lines = [
    `=== SAR COMMAND PLAYTEST REPORT (${PLAYTEST_VERSION}) ===`,
    `Commander: ${c.commanderName} | Town: ${c.townName} | Difficulty: ${c.difficulty} | HQ Lvl: ${c.hqLevel}`,
    `Standing: ${c.agencyStanding}/${standMax} (Delta: ${deltaStr}) | Strikes: ${c.strikes}/${c.maxStrikes} | Funds: ${formatMoney(c.money)} | Inf: ${c.influence}`,
    `Mission: ${r.type} (${r.gridSize}x${r.gridSize}, ${dayNight}) | Location: ${r.location}`,
    `Back-to-Back Callout: ${backToBackText}`,
    `Weather: ${weatherSummaryLine} | Intel Start→End: ${t.intelStart}/10 → ${snap.intelEnd}/10`,
    `Outcome: ${snap.outcomeLabel}${stormBonusSuffix} | Elapsed: ${formatDuration(snap.minutesElapsed)} | Search Limit: ${formatSearchLimitHours(r.maxMinutes)}`,
    `Real-Life Time: ${formatRealDuration(realTotalMs)} (Active: ${formatRealDuration(realActiveMs)} | Paused/Planning: ${formatRealDuration(realPausedMs)})`,
    'Patients:',
    ...patientLines,
    `Crew Used: ${snap.crewCounts.total} (${snap.crewCounts.paid} Paid, ${snap.crewCounts.vol} Vol) | Rests: ${t.restsTaken} | Litter Assists: ${t.litterAssists} | Buddy Teams: ${t.buddyTeamsFormed || 0}`,
    `Setbacks: ${t.injuries} Injuries, ${t.pullOutsFunny} Funny Pull-Outs (${t.transitSetbacks} During Transit, ${t.influenceOverrides} Kept w/ Inf)`,
    `Gear & Vehicles: ${gearList} | Agencies Called: ${agencyList}`,
    `TH Duty Rolls: ${thRolls}${idleOverrideSuffix}`,
    ...(icNotes ? ['', '--- IC COMMANDER NOTES ---', icNotes] : []),
    '',
    '--- FULL RADIO LOG ---',
    ...radioLines
  ];

  return lines.join('\n');
}

/**
 * Copies text to clipboard using Clipboard API first, with automatic iOS Safari /
 * Android Chrome hidden-textarea execCommand('copy') fallback.
 */
async function copyTextWithFallback(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_err) {
      // Fall through to mobile/non-HTTPS textarea fallback
    }
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(copied);
  } catch (_err) {
    return false;
  }
}

/**
 * Copies the formatted Playtest Report to clipboard.
 */
export async function copyPlaytestReport(mode = 'auto') {
  const reportText = buildPlaytestReport(mode);
  const ok = await copyTextWithFallback(reportText);
  return { ok, text: reportText };
}

function buildPlaytestFilename(resolved) {
  const rawEvent = resolved?.snap?.report?.type || 'mission';
  const sanitizedEvent = rawEvent
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'mission';

  const now = new Date();
  const pad2 = (n) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-` +
    `${pad2(now.getHours())}${pad2(now.getMinutes())}`;
  return `sar-playtest-${sanitizedEvent}-${stamp}.txt`;
}

/**
 * Downloads the formatted Playtest Report as sar-playtest-[event]-[YYYYMMDD-HHMM].txt.
 */
export function downloadPlaytestReport(mode = 'auto') {
  const resolved = resolveReportData(mode);
  const reportText = buildPlaytestReport(mode);
  const filename = buildPlaytestFilename(resolved);

  try {
    const blob = new Blob([reportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, filename };
  } catch (_err) {
    return { ok: false, filename };
  }
}

/**
 * 1-tap mobile Web Share API exporter (prefers sharing a clean .txt File, falling back
 * to plain-text navigator.share, silently ignoring AbortError cancellations, and falling
 * back cleanly to .txt download + clipboard copy on desktop browsers).
 */
export async function sharePlaytestReport(mode = 'auto') {
  const resolved = resolveReportData(mode);
  const reportText = buildPlaytestReport(mode);
  const filename = buildPlaytestFilename(resolved);

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      if (typeof File === 'function' && typeof navigator.canShare === 'function') {
        const txtFile = new File([reportText], filename, { type: 'text/plain;charset=utf-8' });
        if (navigator.canShare({ files: [txtFile] })) {
          await navigator.share({
            title: 'SAR Command Playtest Report',
            text: 'SAR Command After-Action Playtest Report',
            files: [txtFile]
          });
          return { ok: true, method: 'share_file', filename };
        }
      }
      await navigator.share({
        title: 'SAR Command Playtest Report',
        text: reportText
      });
      return { ok: true, method: 'share_text', filename };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, aborted: true, method: 'share_aborted', filename };
      }
      // Fall through cleanly to download + copy fallback on unexpected share errors
    }
  }

  const dl = downloadPlaytestReport(mode);
  const copied = await copyTextWithFallback(reportText);
  return {
    ok: Boolean(dl.ok || copied),
    method: 'download_and_copy',
    downloaded: Boolean(dl.ok),
    copied: Boolean(copied),
    filename: dl.filename || filename
  };
}

import {
  CONFIG,
  HQ_TIERS,
  SEVERE_WEATHER_POLICY,
  SEVERE_WEATHER_ADMIN_PROMPTS,
  TUTORIAL_TIPS,
  getCommanderRank,
  getMissionDifficultyTier,
  pick,
  formatDuration,
  formatClockHHMM,
  formatReportHours,
  formatMoney
} from '../config.js';
import {
  state,
  saveGame,
  createDefaultSettings,
  createDefaultTutorialState,
  getMissionPace,
  getWeatherAlertsEnabled,
  getDefaultOperationMode,
  getMatureContentEnabled,
  isTutorialEnabled,
  hasSeenTutorialTip,
  markTutorialTipSeen,
  setTutorialEnabled
} from '../state.js';
import {
  formatRealDuration
} from '../playtestReport.js';
import {
  showToast
} from './shared.js';

/* =======================================================
   DEBRIEF, VICTORY, GAME OVER, RADIO ALERT & SETTINGS UI
   ======================================================= */
/**
 * Renders the After-Action Debrief screen including the Cause-Aware Agency Administrator
 * Review card, escalating failure strike breakdown, and Termination CTA on Strike 4.
 */
export function renderDebriefScreen(summary, options = {}) {
  const { preserveNotes = false } = options || {};
  const {
    outcome,
    reason,
    isNight = false,
    isChainedMission = false,
    weatherStandDown = false,
    stormBonusPct = 0,
    stormPayBonus = 0,
    pay,
    standingPayBonus = 0,
    fineAmount = 0,
    netPay = pay + standingPayBonus + stormPayBonus - fineAmount,
    infDelta = 0,
    strikes = 0,
    maxStrikes = CONFIG.MAX_CONSECUTIVE_FAILURES || 4,
    brokeStreak = false,
    agencyStanding = state.commanderState?.agencyStanding ?? 3,
    standingDelta = 0,
    standingAtMax = false,
    victoryJustAchieved = false,
    adminBadge = 'COMMENDATION',
    adminTone = 'emerald',
    adminQuote = '',
    penaltyNotes = [],
    departedCrew = null,
    terminated = false,
    crewSummary = [],
    injuredRtbCount = 0,
    pulledOutRtbCount = 0,
    extractionLosses = 0
  } = summary;

  const banner = document.getElementById('debrief-banner');
  const badge = document.getElementById('debrief-badge');
  const title = document.getElementById('debrief-title');
  const narrative = document.getElementById('debrief-narrative');
  const rep = state.missionState.report;
  const patients = state.missionState.patients || [];
  const totalPatients = Math.max(1, patients.length);
  const rescued = patients.filter((p) => p.status === 'rescued');
  const elapsedStr = formatDuration(state.missionState.minutesElapsed);
  const windowStr = formatReportHours(rep.maxMinutes);

  if (weatherStandDown || outcome === 'stand_down') {
    banner.className = 'rounded-2xl p-5 text-center border bg-amber-950/45 border-amber-500/65';
    badge.className = 'inline-block text-[11px] font-mono-tac uppercase tracking-widest px-3 py-1 rounded-full mb-2 font-bold bg-sky-500/20 text-sky-200 border border-sky-400/50';
    badge.textContent = 'WEATHER STAND-DOWN';
    title.textContent = 'Crew Pulled for Severe Storm';
    narrative.textContent = `You stood your squad down at ${rep.location} after ${elapsedStr} due to Heavy Storm conditions. Relief units assumed the mission with zero failure strikes logged.`;
  } else if (outcome === 'full') {
    banner.className = 'rounded-2xl p-5 text-center border bg-emerald-950/40 border-emerald-600/60';
    badge.className = 'inline-block text-[11px] font-mono-tac uppercase tracking-widest px-3 py-1 rounded-full mb-2 font-bold bg-emerald-500/20 text-emerald-300';
    badge.textContent = rep.isRegional ? 'REGIONAL SUCCESS' : 'MISSION SUCCESS';
    title.textContent = totalPatients > 1
      ? `All ${totalPatients} Patients Rescued!`
      : `${rep.victimName} Rescued!`;
    narrative.textContent = totalPatients > 1
      ? `Your crews extracted all ${totalPatients} casualties at ${rep.location} in ${elapsedStr}, earning the full Regional Director payout and Influence bonus.`
      : `Your crew located the subject at ${rep.location} in ${elapsedStr} and brought them out safely.`;
  } else if (outcome === 'partial') {
    banner.className = 'rounded-2xl p-5 text-center border bg-amber-950/40 border-amber-500/60';
    badge.className = 'inline-block text-[11px] font-mono-tac uppercase tracking-widest px-3 py-1 rounded-full mb-2 font-bold bg-amber-500/20 text-amber-300';
    badge.textContent = 'PARTIAL SUCCESS';
    title.textContent = `${rescued.length} of ${totalPatients} Patients Rescued`;
    const savedNames = rescued.map((p) => p.name).join(', ');
    narrative.textContent = reason === 'injured_partial'
      ? (injuredRtbCount === 0 && pulledOutRtbCount > 0
          ? `Your crew rescued ${savedNames} before early pull-outs ended the field search. Proportional salary and Influence awarded.`
          : `Your crew rescued ${savedNames} before crew sidelining forced a field withdrawal. Proportional salary and Influence awarded.`)
      : reason === 'aborted_partial'
        ? `Operation aborted after extracting ${savedNames}. Proportional salary and Influence awarded.`
        : `Your crew saved ${savedNames} at ${rep.location}, though remaining survival windows closed. Proportional salary and Influence awarded.`;
  } else {
    banner.className = 'rounded-2xl p-5 text-center border bg-rose-950/40 border-rose-700/60';
    badge.className = 'inline-block text-[11px] font-mono-tac uppercase tracking-widest px-3 py-1 rounded-full mb-2 font-bold bg-rose-500/20 text-rose-300';
    badge.textContent = 'MISSION FAILED';
    const allPulledOut = reason === 'injured' && injuredRtbCount === 0 && pulledOutRtbCount > 0;
    const mixedRtb = reason === 'injured' && injuredRtbCount > 0 && pulledOutRtbCount > 0;
    title.textContent = allPulledOut
      ? 'Team Pulled Out of Field'
      : mixedRtb
        ? 'Team Sidelined (Injuries & Pull-Outs)'
        : reason === 'injured'
          ? 'Team Sidelined by Injuries'
          : reason === 'aborted'
            ? 'Operation Aborted'
            : extractionLosses > 0
              ? 'Extraction Window Closed'
              : 'Search Window Closed';
    narrative.textContent = allPulledOut
      ? `All crew members pulled out of the ${rep.type} search before the subject could be rescued.`
      : mixedRtb
        ? `Field injuries and early pull-outs sidelined your entire crew during the ${rep.type} operation.`
        : reason === 'injured'
          ? `All crew members were injured during the ${rep.type} operation and had to be pulled from the field.`
          : reason === 'aborted'
            ? `You called off the operation at ${rep.location} before delivering any patients to Trailhead EMS.`
            : extractionLosses > 0
              ? `Your crew located the subject at ${rep.location}, but the Extraction Window closed before reaching Trailhead EMS.`
              : `The ${windowStr} survival window at ${rep.location} expired before anyone could be rescued.`;
  }

  const nightBannerEl = document.getElementById('debrief-night-banner');
  if (nightBannerEl) {
    if (isNight) {
      nightBannerEl.classList.remove('hidden');
      if (weatherStandDown || outcome === 'stand_down') {
    banner.className = 'rounded-2xl p-5 text-center border bg-amber-950/45 border-amber-500/65';
    badge.className = 'inline-block text-[11px] font-mono-tac uppercase tracking-widest px-3 py-1 rounded-full mb-2 font-bold bg-sky-500/20 text-sky-200 border border-sky-400/50';
    badge.textContent = 'WEATHER STAND-DOWN';
    title.textContent = 'Crew Pulled for Severe Storm';
    narrative.textContent = `You stood your squad down at ${rep.location} after ${elapsedStr} due to Heavy Storm conditions. Relief units assumed the mission with zero failure strikes logged.`;
  } else if (outcome === 'full') {
        nightBannerEl.className = 'mt-3 text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-xl border bg-indigo-950/85 border-indigo-400/70 text-indigo-200 leading-snug';
        nightBannerEl.textContent = '🌙 NIGHT OPS HAZARD PAY — +40% Pay • +1 Bonus Influence • +2 SAR Agency Standing';
      } else if (outcome === 'partial') {
        nightBannerEl.className = 'mt-3 text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-xl border bg-indigo-950/85 border-indigo-400/60 text-indigo-200 leading-snug';
        nightBannerEl.textContent = '🌙 NIGHT OPS PARTIAL EXTRACTION — Proportional Night Hazard Pay Awarded';
      } else {
        nightBannerEl.className = 'mt-3 text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-xl border bg-rose-950/75 border-indigo-400/60 text-rose-200 leading-snug';
        nightBannerEl.textContent = '🌙 NIGHT OPS FAILURE STAKES — -50% Fail Stipend • -2 Standing • -1 Extra Inf • +50% Strike Fines';
      }
    } else {
      nightBannerEl.classList.add('hidden');
      nightBannerEl.textContent = '';
    }
  }

  const chainBannerEl = document.getElementById('debrief-chain-banner');
  if (chainBannerEl) {
    if (isChainedMission) {
      chainBannerEl.classList.remove('hidden');
      if (weatherStandDown || outcome === 'stand_down') {
    banner.className = 'rounded-2xl p-5 text-center border bg-amber-950/45 border-amber-500/65';
    badge.className = 'inline-block text-[11px] font-mono-tac uppercase tracking-widest px-3 py-1 rounded-full mb-2 font-bold bg-sky-500/20 text-sky-200 border border-sky-400/50';
    badge.textContent = 'WEATHER STAND-DOWN';
    title.textContent = 'Crew Pulled for Severe Storm';
    narrative.textContent = `You stood your squad down at ${rep.location} after ${elapsedStr} due to Heavy Storm conditions. Relief units assumed the mission with zero failure strikes logged.`;
  } else if (outcome === 'full') {
        chainBannerEl.className = 'mt-2 text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-xl border bg-amber-950/85 border-amber-400/70 text-amber-200 leading-snug';
        chainBannerEl.textContent = '⚡ BACK-TO-BACK PRIORITY BONUS — +50% Pay • +1 Bonus Influence • +1 Bonus Agency Standing';
      } else if (outcome === 'partial') {
        chainBannerEl.className = 'mt-2 text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-xl border bg-amber-950/80 border-amber-400/60 text-amber-200 leading-snug';
        chainBannerEl.textContent = '⚡ BACK-TO-BACK PARTIAL EXTRACTION — Proportional Priority Pay Awarded';
      } else {
        chainBannerEl.className = 'mt-2 text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-xl border bg-rose-950/80 border-amber-400/60 text-rose-200 leading-snug';
        chainBannerEl.textContent = '⚡ BACK-TO-BACK FAILURE STAKES — -50% Fail Stipend • -1 Extra Standing • +50% Strike Fines';
      }
    } else {
      chainBannerEl.classList.add('hidden');
      chainBannerEl.textContent = '';
    }
  }

  // Agency Administrator Review Card
  const adminToneStyles = {
    emerald: {
      card: 'bg-[#131e1b] border border-emerald-700/60 rounded-2xl p-4 space-y-2.5 shadow-lg',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-emerald-950/80 border-emerald-500/50 text-emerald-300',
      quote: 'text-xs text-slate-200 leading-relaxed italic border-l-2 border-emerald-500/70 pl-3'
    },
    amber: {
      card: 'bg-[#1d1912] border border-amber-600/60 rounded-2xl p-4 space-y-2.5 shadow-lg',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-amber-950/80 border-amber-500/50 text-amber-300',
      quote: 'text-xs text-slate-200 leading-relaxed italic border-l-2 border-amber-500/70 pl-3'
    },
    rose: {
      card: 'bg-[#1f1317] border border-rose-600/70 rounded-2xl p-4 space-y-2.5 shadow-lg',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-rose-950/85 border-rose-500/60 text-rose-200',
      quote: 'text-xs text-slate-200 leading-relaxed italic border-l-2 border-rose-500/70 pl-3'
    }
  };
  const tStyle = adminToneStyles[adminTone] || adminToneStyles.amber;

  document.getElementById('debrief-admin-card').className = tStyle.card;
  document.getElementById('debrief-admin-sub').textContent = `${state.commanderState.townName} SAR Oversight`;

  const adminBadgeEl = document.getElementById('debrief-admin-badge');
  adminBadgeEl.className = tStyle.badge;
  adminBadgeEl.textContent = adminBadge;

  const strikePillEl = document.getElementById('debrief-strike-pill');
  if (brokeStreak) {
    strikePillEl.className = 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-600/60 text-emerald-300';
    strikePillEl.textContent = 'STREAK CLEARED';
  } else if (strikes > 0) {
    strikePillEl.className = strikes >= 3
      ? 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-rose-950/80 border border-rose-500/60 text-rose-200'
      : 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-amber-950/80 border border-amber-500/60 text-amber-300';
    strikePillEl.textContent = `STRIKE ${strikes}/${maxStrikes}`;
  } else {
    strikePillEl.className = 'hidden';
  }

  const quoteEl = document.getElementById('debrief-admin-quote');
  quoteEl.className = tStyle.quote;
  quoteEl.textContent = `"${adminQuote}"`;

  // SAR Agency Standing (0-15) Sliding Scale inside Agency Administrator Review Card
  const maxStand = CONFIG.AGENCY_STANDING_MAX ?? 15;
  const clampedStand = Math.max(0, Math.min(maxStand, Math.round(Number(agencyStanding) || 0)));
  const standPct = (clampedStand / maxStand) * 100;
  const standValEl = document.getElementById('debrief-standing-val');
  const standDeltaEl = document.getElementById('debrief-standing-delta');
  const standFillEl = document.getElementById('debrief-standing-fill');
  const standMarkerEl = document.getElementById('debrief-standing-marker');
  const scaleZeroEl = document.getElementById('debrief-scale-zero');
  const scaleEightEl = document.getElementById('debrief-scale-eight');
  const scaleTenEl = document.getElementById('debrief-scale-ten');
  const scaleFifteenEl = document.getElementById('debrief-scale-fifteen');

  if (standValEl) {
    standValEl.textContent = `${clampedStand} / ${maxStand}`;
    standValEl.className = clampedStand <= 1
      ? 'text-xs font-mono-tac font-extrabold text-rose-400'
      : clampedStand >= maxStand
        ? 'text-xs font-mono-tac font-extrabold text-yellow-300'
        : clampedStand >= 10
          ? 'text-xs font-mono-tac font-extrabold text-amber-300'
          : clampedStand >= 8
            ? 'text-xs font-mono-tac font-extrabold text-emerald-300'
            : 'text-xs font-mono-tac font-extrabold text-white';
  }
  if (standDeltaEl) {
    if (standingDelta > 0) {
      standDeltaEl.textContent = `+${standingDelta}`;
      standDeltaEl.className = 'text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-emerald-950/85 border-emerald-500/70 text-emerald-300';
    } else if (standingDelta < 0) {
      standDeltaEl.textContent = `${standingDelta}`;
      standDeltaEl.className = 'text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-rose-950/85 border-rose-500/70 text-rose-300';
    } else if (standingAtMax) {
      standDeltaEl.textContent = `MAX ${maxStand}`;
      standDeltaEl.className = 'text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-yellow-950/85 border-yellow-400/75 text-yellow-200';
    } else {
      standDeltaEl.textContent = '0';
      standDeltaEl.className = 'text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-slate-800 border-slate-700 text-slate-300';
    }
  }
  if (standFillEl) {
    standFillEl.style.width = `${standPct.toFixed(1)}%`;
    standFillEl.className = clampedStand <= 1
      ? 'h-full rounded-full bg-rose-500/60 transition-all'
      : clampedStand >= maxStand
        ? 'h-full rounded-full bg-yellow-300/80 transition-all'
        : clampedStand >= 10
          ? 'h-full rounded-full bg-amber-400/70 transition-all'
          : clampedStand >= 8
            ? 'h-full rounded-full bg-emerald-400/60 transition-all'
            : 'h-full rounded-full bg-sky-400/45 transition-all';
  }
  if (standMarkerEl) {
    standMarkerEl.style.left = `${standPct.toFixed(1)}%`;
    standMarkerEl.className = clampedStand <= 0
      ? 'standing-marker bg-rose-500'
      : clampedStand >= maxStand
        ? 'standing-marker bg-yellow-300'
        : clampedStand >= 10
          ? 'standing-marker bg-amber-400'
          : clampedStand >= 8
            ? 'standing-marker bg-emerald-400'
            : 'standing-marker bg-white';
  }
  if (scaleZeroEl) {
    scaleZeroEl.className = clampedStand <= 0
      ? 'text-rose-300 font-extrabold underline'
      : 'text-rose-400/80 font-bold';
  }
  if (scaleEightEl) {
    scaleEightEl.className = clampedStand >= 8
      ? 'text-emerald-300 font-extrabold'
      : 'text-slate-400';
  }
  if (scaleTenEl) {
    scaleTenEl.className = clampedStand >= 10
      ? 'text-amber-300 font-extrabold'
      : 'text-slate-400';
  }
  if (scaleFifteenEl) {
    scaleFifteenEl.className = clampedStand >= maxStand
      ? 'text-yellow-200 font-extrabold underline'
      : 'text-slate-400';
  }

  const penaltyBoxEl = document.getElementById('debrief-penalty-box');
  if (Array.isArray(penaltyNotes) && penaltyNotes.length > 0) {
    penaltyBoxEl.classList.remove('hidden');
    penaltyBoxEl.innerHTML = penaltyNotes
      .map((note) => `<div class="flex items-start gap-1.5"><span class="text-rose-400 shrink-0">&bull;</span><span>${note}</span></div>`)
      .join('');
  } else {
    penaltyBoxEl.classList.add('hidden');
    penaltyBoxEl.innerHTML = '';
  }

  // HQ Level 4 Back-to-Back Priority Callout Box (Pending Alert OR Refusal Penalty Summary)
  const b2bBoxEl = document.getElementById('debrief-back-to-back-box');
  const b2b = state.pendingBackToBack || summary.backToBack || null;
  const isB2bPending = Boolean(b2b && b2b.status === 'pending');
  const isB2bDenied = Boolean(b2b && b2b.status === 'denied');
  if (b2bBoxEl) {
    if (isB2bPending) {
      b2bBoxEl.className = 'rounded-xl p-3 space-y-2.5 bg-amber-950/55 border border-amber-400/75 shadow-inner';
      b2bBoxEl.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0"></span>
            <span class="text-[10px] font-mono-tac font-extrabold uppercase tracking-wider text-amber-300 truncate">INCOMING PRIORITY CALL</span>
          </div>
          <span class="text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-200 shrink-0">HQ LVL 4</span>
        </div>
        <p class="text-xs text-slate-100 leading-relaxed">&ldquo;${b2b.adminPrompt}&rdquo;</p>
        <p class="text-[10px] font-mono-tac text-amber-200/90 leading-snug">
          Crew stamina, field injuries &amp; sidelined RTB statuses carry over immediately.
        </p>
        <button id="btn-debrief-view-call" type="button" class="btn-primary w-full py-2.5 px-3 rounded-xl text-xs font-mono-tac font-extrabold uppercase tracking-wider">
          View Call
        </button>
      `;
    } else if (isB2bDenied && b2b.refusalOutcome) {
      const ref = b2b.refusalOutcome;
      const fineTag = ref.fineAmount > 0
        ? `<span class="text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-500/70 text-rose-200">${formatMoney(-ref.fineAmount)} Refusal Fine</span>`
        : `<span class="text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">No Fine Issued</span>`;
      b2bBoxEl.className = 'rounded-xl p-3 space-y-2 bg-rose-950/50 border border-rose-500/65';
      b2bBoxEl.innerHTML = `
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="text-[10px] font-mono-tac font-extrabold uppercase tracking-wider text-rose-300">CALLOUT DENIED</span>
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-mono-tac font-bold px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-500/70 text-rose-200">${ref.standingDelta} SAR Agency Standing</span>
            ${fineTag}
          </div>
        </div>
        <p class="text-xs text-slate-200 leading-relaxed italic">&ldquo;${ref.adminLine}&rdquo;</p>
      `;
    } else {
      b2bBoxEl.className = 'hidden rounded-xl p-3 space-y-2.5';
      b2bBoxEl.innerHTML = '';
    }
  }

  // Field Crew Summary (Injured - RTB vs. Pulled Out - RTB vs. Injured (In Field) vs. Active)
  const debriefCrewList = document.getElementById('debrief-crew-list');
  const debriefCrewCard = document.getElementById('debrief-crew-card');
  if (debriefCrewList && debriefCrewCard) {
    if (Array.isArray(crewSummary) && crewSummary.length > 0) {
      debriefCrewCard.classList.remove('hidden');
      debriefCrewList.innerHTML = crewSummary.map((member) => {
        let badgeText = 'Cleared / Active';
        let badgeCls = 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60';
        if (member.finalStatus === 'injured_rtb') {
          badgeText = 'Injured - RTB';
          badgeCls = 'bg-rose-950/85 text-rose-300 border-rose-600/70';
        } else if (member.finalStatus === 'pulled_out_rtb') {
          badgeText = 'Pulled Out - RTB';
          badgeCls = 'bg-amber-950/85 text-amber-300 border-amber-600/70';
        } else if (member.finalStatus === 'injured_in_field') {
          badgeText = 'Injured (In Field)';
          badgeCls = 'bg-rose-950/75 text-rose-200 border-rose-500/60';
        }
        return `
          <div class="flex items-center justify-between gap-2 bg-[#0f141a] border border-slate-800/80 rounded-xl px-2.5 py-1.5">
            <div class="min-w-0">
              <span class="text-xs font-bold text-white truncate block">${member.name}</span>
              <span class="text-[9px] font-mono-tac text-slate-400">${member.role}</span>
            </div>
            <span class="text-[10px] font-mono-tac font-bold px-2 py-0.5 rounded-md border shrink-0 ${badgeCls}">${badgeText}</span>
          </div>
        `;
      }).join('');
    } else {
      debriefCrewCard.classList.add('hidden');
      debriefCrewList.innerHTML = '';
    }
  }

  // Stats Grid (Net Funds with itemized Standing 10 bonus & fine if applicable, plus Influence delta)
  const payEl = document.getElementById('debrief-pay');
  const payBonusEl = document.getElementById('debrief-pay-bonus');
  const paySubEl = document.getElementById('debrief-pay-sub');
  if (netPay >= 0) {
    payEl.textContent = `+${formatMoney(netPay)}`;
    payEl.className = 'text-xl font-mono-tac font-extrabold text-emerald-400 mt-0.5';
  } else {
    payEl.textContent = formatMoney(netPay);
    payEl.className = 'text-xl font-mono-tac font-extrabold text-rose-400 mt-0.5';
  }
  if (payBonusEl) {
    const bonusLines = [];
    if (standingPayBonus > 0) {
      bonusLines.push(`Standing 10+ Bonus (+10%): +${formatMoney(standingPayBonus)}`);
    }
    if (stormPayBonus > 0 && stormBonusPct > 0) {
      bonusLines.push(`Severe Weather Bonus (+${Math.round(stormBonusPct * 100)}%): +${formatMoney(stormPayBonus)}`);
    }
    if (bonusLines.length > 0) {
      payBonusEl.textContent = bonusLines.join(' • ');
      payBonusEl.classList.remove('hidden');
    } else {
      payBonusEl.textContent = '';
      payBonusEl.classList.add('hidden');
    }
  }
  if (fineAmount > 0) {
    paySubEl.textContent = `Stipend +${formatMoney(pay)} • Fine ${formatMoney(-fineAmount)}`;
    paySubEl.classList.remove('hidden');
  } else {
    paySubEl.textContent = '';
    paySubEl.classList.add('hidden');
  }

  const infEl = document.getElementById('debrief-inf');
  if (infDelta > 0) {
    infEl.textContent = `+${infDelta}`;
    infEl.className = 'text-xl font-mono-tac font-extrabold text-amber-400 mt-0.5';
  } else if (infDelta < 0) {
    infEl.textContent = `${infDelta}`;
    infEl.className = 'text-xl font-mono-tac font-extrabold text-rose-400 mt-0.5';
  } else {
    infEl.textContent = '0';
    infEl.className = 'text-xl font-mono-tac font-extrabold text-slate-400 mt-0.5';
  }

  document.getElementById('debrief-hours').textContent = elapsedStr;
  document.getElementById('debrief-cleared').textContent = `${state.missionState.clearedCount} / ${state.missionState.tiles.length}`;

  // Reset Debrief Playtest Share/Copy button states, Real-Life Time readout & IC Commander Notes cleanly
  const realTimeEl = document.getElementById('debrief-real-time');
  if (realTimeEl) {
    const snapTel = summary?.missionSnapshot?.telemetry || state.missionState?.telemetry || {};
    const realTotalMs = Number(snapTel.realTotalMs) || 0;
    realTimeEl.textContent = `Mission Real Time: ${formatRealDuration(realTotalMs)}`;
  }
  const notesEl = document.getElementById('debrief-ic-notes');
  if (notesEl && !preserveNotes) notesEl.value = '';
  const debriefShareBtn = document.getElementById('btn-debrief-share-report');
  if (debriefShareBtn) {
    clearTimeout(debriefShareBtn._shareTimer);
    debriefShareBtn.textContent = 'Share';
    debriefShareBtn.className = 'py-2 px-2 rounded-xl text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-sky-500/90 hover:bg-sky-400 text-slate-950 border border-sky-300/70 active:scale-95 transition';
  }
  const debriefCopyBtn = document.getElementById('btn-debrief-copy-report');
  if (debriefCopyBtn) {
    clearTimeout(debriefCopyBtn._copyTimer);
    debriefCopyBtn.textContent = 'Copy';
    debriefCopyBtn.className = 'btn-secondary py-2 px-2 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wide text-sky-200 border-sky-500/50 hover:bg-slate-800';
  }

  // Footer Note & Primary CTA Button (Anti-Dodge Guard while Back-to-Back callout is pending)
  const footerNoteEl = document.getElementById('debrief-footer-note');
  const btnReturn = document.getElementById('btn-return-dispatch');
  if (isB2bPending) {
    footerNoteEl.textContent = 'Respond to the incoming priority callout before standing down to HQ.';
    footerNoteEl.className = 'text-center text-[11px] font-mono-tac text-amber-300 font-semibold';
    btnReturn.textContent = 'View Call (Decision Required)';
    btnReturn.className = 'btn-primary w-full py-3.5 rounded-xl text-sm uppercase tracking-wide';
  } else if (terminated) {
    footerNoteEl.textContent = 'Command commission revoked by County SAR Oversight.';
    footerNoteEl.className = 'text-center text-[11px] font-mono-tac text-rose-300 font-semibold';
    btnReturn.textContent = 'View Termination Notice';
    btnReturn.className = 'w-full py-3.5 rounded-xl text-base uppercase tracking-wide font-extrabold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-950/50 active:scale-[0.98] transition';
  } else if (victoryJustAchieved) {
    footerNoteEl.textContent = '15/15 SAR Agency Standing Achieved! Campaign Victory Unlocked.';
    footerNoteEl.className = 'text-center text-[11px] font-mono-tac text-yellow-200 font-bold';
    btnReturn.textContent = 'Claim Victory — View Commendation →';
    btnReturn.className = 'w-full py-3.5 rounded-xl text-sm uppercase tracking-wide font-extrabold bg-gradient-to-b from-yellow-300 to-amber-500 text-slate-950 shadow-lg shadow-amber-500/35 active:scale-[0.98] transition';
  } else {
    footerNoteEl.textContent = departedCrew
      ? `${departedCrew.name} left the roster. Remaining crew rested & progress auto-saved.`
      : 'Volunteers rested & cleared for next dispatch. Progress auto-saved.';
    footerNoteEl.className = 'text-center text-[11px] font-mono-tac text-slate-400';
    btnReturn.textContent = 'Return to Operations HQ';
    btnReturn.className = 'btn-primary w-full py-3.5 rounded-xl text-base uppercase tracking-wide';
  }
}

/**
 * Renders the Priority Back-to-Back Callout full mission specs modal (#modal-back-to-back),
 * including Boosted Stakes and exact carried-over Squad Stamina & Injury status.
 */
export function renderBackToBackModal() {
  const b2b = state.pendingBackToBack;
  const bodyEl = document.getElementById('back-to-back-body');
  if (!b2b || !b2b.report || !bodyEl) return;

  const rep = b2b.report;
  const patients = Array.isArray(rep.patients) ? rep.patients : [];
  const carryover = Array.isArray(b2b.crewCarryover) ? b2b.crewCarryover : [];
  const activeCrewCount = carryover.filter((c) => !c.isUnavailable).length;
  const wxCur = rep.currentWeather || { icon: '☀️', name: 'Clear Skies' };
  const wxFc = rep.forecastWeather || { icon: '☀️', name: 'Clear Skies' };
  const diffRange = Array.isArray(rep.diffRange) ? `${rep.diffRange[0]}–${rep.diffRange[1]}` : '2–4';
  const riskRange = Array.isArray(rep.riskRange) ? `${rep.riskRange[0]}–${rep.riskRange[1]}` : '2–4';
  const transitMins = rep.hqToTrailheadMinutes ?? Math.round((rep.hqToTrailheadHours ?? 1) * 60);
  const searchLimitStr = rep.isRegional && rep.longestMinutes && rep.longestMinutes > rep.maxMinutes
    ? `${formatReportHours(rep.maxMinutes)}–${formatReportHours(rep.longestMinutes)}`
    : formatReportHours(rep.maxMinutes);

  const patientHtml = patients.length > 0
    ? patients.map((p) => `
        <div class="flex items-center justify-between gap-2 text-[11px] bg-[#0f141a] border border-slate-800 rounded-lg px-2.5 py-1.5">
          <span class="font-bold text-white truncate">${p.name}</span>
          <span class="text-[10px] font-mono-tac text-amber-300 shrink-0">${p.severity}</span>
        </div>
      `).join('')
    : `<div class="text-[11px] text-slate-300">${rep.victimName} &mdash; ${rep.severity}</div>`;

  const squadHtml = carryover.map((c) => {
    const stmPct = Math.max(0, Math.min(100, Math.round((c.currentStamina / Math.max(1, c.maxStamina)) * 100)));
    const stmText = `STM ${Number(c.currentStamina).toFixed(1)}/${c.maxStamina}`;
    if (c.isUnavailable) {
      const rtbLabel = c.rtbReason === 'pulled_out' ? 'Unavailable (Pulled Out - RTB)' : 'Unavailable (Injured - RTB)';
      return `
        <div class="flex items-center justify-between gap-2 bg-[#0c1116] border border-slate-800/80 rounded-lg px-2.5 py-1.5 opacity-55">
          <div class="min-w-0">
            <div class="text-[11px] font-bold text-slate-400 truncate">${c.name}</div>
            <div class="text-[9px] font-mono-tac text-slate-500">${c.role}</div>
          </div>
          <span class="text-[9px] font-mono-tac font-bold px-1.5 py-0.5 rounded border bg-rose-950/75 border-rose-800/70 text-rose-300 shrink-0">${rtbLabel}</span>
        </div>
      `;
    }
    const stmCls = c.currentStamina <= 0
      ? 'text-rose-400'
      : c.currentStamina <= (CONFIG.STAMINA_LOW_THRESHOLD ?? 1.5)
        ? 'text-amber-300'
        : 'text-emerald-300';
    const barCls = c.currentStamina <= 0
      ? 'bg-rose-500'
      : c.currentStamina <= (CONFIG.STAMINA_LOW_THRESHOLD ?? 1.5)
        ? 'bg-amber-400'
        : 'bg-emerald-400';
    return `
      <div class="flex items-center justify-between gap-2 bg-[#0f141a] border border-slate-800 rounded-lg px-2.5 py-1.5">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[11px] font-bold text-white truncate">${c.name}</span>
            ${c.injuredInField ? '<span class="text-[8px] font-mono-tac font-bold uppercase px-1 py-0.2 rounded bg-rose-950/90 border border-rose-500/70 text-rose-200">Injured (In Field)</span>' : ''}
          </div>
          <div class="text-[9px] font-mono-tac text-slate-400">${c.role}</div>
        </div>
        <div class="text-right shrink-0 w-20">
          <div class="text-[10px] font-mono-tac font-bold ${stmCls}">${stmText}</div>
          <div class="h-1 w-full bg-slate-800 rounded-full overflow-hidden mt-0.5">
            <div class="h-full ${barCls} rounded-full" style="width:${stmPct}%"></div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  bodyEl.innerHTML = `
    <!-- Mission Header & Tags -->
    <div class="bg-[#10161d] border border-slate-800 rounded-xl p-3 space-y-2">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[9px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded bg-amber-950/90 border border-amber-400/70 text-amber-200">BACK-TO-BACK</span>
            ${rep.isRegional ? '<span class="text-[9px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded bg-purple-950/90 border border-purple-400/70 text-purple-200">REGIONAL MULTI-CASUALTY</span>' : ''}
            ${rep.isNight ? '<span class="text-[9px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded bg-indigo-950/90 border border-indigo-400/70 text-indigo-200">&#127769; NIGHT OPS</span>' : ''}
          </div>
          <h4 class="text-sm font-extrabold text-white mt-1 leading-tight">${rep.type}</h4>
          <p class="text-[11px] font-mono-tac text-slate-400 mt-0.5">${rep.location}</p>
        </div>
      </div>

      <!-- Patient(s) -->
      <div class="space-y-1">
        <div class="text-[9px] font-mono-tac uppercase tracking-wider text-slate-500 font-bold">Subject${patients.length > 1 ? `s (${patients.length})` : ''}</div>
        ${patientHtml}
      </div>

      <!-- Core Specs Grid -->
      <div class="grid grid-cols-2 gap-1.5 text-[10px] font-mono-tac pt-1">
        <div class="bg-[#0b1015] border border-slate-800/90 rounded-lg px-2 py-1.5">
          <div class="text-slate-500 uppercase text-[8px]">Search Limit</div>
          <div class="text-amber-300 font-bold mt-0.5">${searchLimitStr}</div>
        </div>
        <div class="bg-[#0b1015] border border-slate-800/90 rounded-lg px-2 py-1.5">
          <div class="text-slate-500 uppercase text-[8px]">HQ &rarr; Trailhead</div>
          <div class="text-sky-300 font-bold mt-0.5">${formatDuration(transitMins)}</div>
        </div>
        <div class="bg-[#0b1015] border border-slate-800/90 rounded-lg px-2 py-1.5">
          <div class="text-slate-500 uppercase text-[8px]">Grid / Intel</div>
          <div class="text-white font-bold mt-0.5">${rep.gridSize}x${rep.gridSize} &bull; Intel ${rep.intel}/10</div>
        </div>
        <div class="bg-[#0b1015] border border-slate-800/90 rounded-lg px-2 py-1.5">
          <div class="text-slate-500 uppercase text-[8px]">Diff / Risk</div>
          <div class="text-slate-200 font-bold mt-0.5">D ${diffRange} &bull; R ${riskRange}</div>
        </div>
      </div>

      <div class="bg-[#0b1015] border border-slate-800/90 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] font-mono-tac">
        <span class="text-slate-400">Weather: <strong class="text-slate-100">${wxCur.icon} ${wxCur.name}</strong></span>
        <span class="text-slate-500">&rarr; <strong class="text-sky-300">${wxFc.icon} ${wxFc.name}</strong></span>
      </div>
    </div>

    <!-- Boosted Stakes Box -->
    <div class="bg-[#111922] border border-amber-500/50 rounded-xl p-3 space-y-2">
      <div class="text-[10px] font-mono-tac uppercase tracking-wider text-amber-300 font-extrabold">Boosted Priority Stakes</div>
      <div class="grid grid-cols-2 gap-2 text-[10px] font-mono-tac">
        <div class="bg-emerald-950/45 border border-emerald-700/50 rounded-lg p-2 space-y-0.5">
          <div class="text-emerald-300 font-extrabold uppercase text-[9px]">Success</div>
          <div class="text-white font-bold">${formatMoney(rep.successPay)} <span class="text-emerald-300">(+50%)</span></div>
          <div class="text-emerald-200">+1 Bonus Influence</div>
          <div class="text-emerald-200">+1 Bonus Standing</div>
        </div>
        <div class="bg-rose-950/45 border border-rose-700/50 rounded-lg p-2 space-y-0.5">
          <div class="text-rose-300 font-extrabold uppercase text-[9px]">Failure</div>
          <div class="text-white font-bold">${formatMoney(rep.failPay)} <span class="text-rose-300">(-50%)</span></div>
          <div class="text-rose-200">-1 Extra Standing</div>
          <div class="text-rose-200">+50% Strike Fines</div>
        </div>
      </div>
      <div class="text-[9px] font-mono-tac text-sky-300">
        Includes 1 fresh County Services support callout for this deployment.
      </div>
    </div>

    <!-- Squad Carry-Over Status Strip -->
    <div class="bg-[#10161d] border border-slate-800 rounded-xl p-3 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[10px] font-mono-tac uppercase tracking-wider text-slate-300 font-bold">Squad Carry-Over Status</span>
        <span class="text-[10px] font-mono-tac font-bold text-emerald-300">${activeCrewCount}/${carryover.length} Deployable</span>
      </div>
      <div class="space-y-1.5">
        ${squadHtml}
      </div>
    </div>
  `;
}

/**
 * Renders the Campaign Victory — County SAR Commendation screen when Standing reaches 15/15.
 */
export function renderVictoryScreen() {
  const cmd = state.commanderState;
  const debrief = state.lastDebrief;
  if (!cmd) return;

  const maxStand = CONFIG.AGENCY_STANDING_MAX ?? 15;
  const isHard = cmd.difficulty === 'hard';
  const commendation = debrief?.victoryCommendation
    || `Commander ${cmd.commanderName}, you took a leaking shack with zero funding and built ${cmd.townName} into the premier Search & Rescue command in the region.`;

  document.getElementById('victory-standing').textContent = `${cmd.agencyStanding ?? maxStand} / ${maxStand} STANDING`;
  document.getElementById('victory-commendation-text').textContent = `"${commendation}"`;
  document.getElementById('victory-signature').textContent = `— Agency Administrator, ${cmd.townName} County SAR Oversight`;
  document.getElementById('victory-commander').textContent = cmd.commanderName;
  document.getElementById('victory-town').textContent = cmd.townName;
  document.getElementById('victory-rank').textContent = getCommanderRank(cmd.station?.level ?? 0).title;

  const diffEl = document.getElementById('victory-difficulty');
  if (diffEl) {
    diffEl.textContent = isHard ? 'HARD' : 'EASY';
    diffEl.className = isHard
      ? 'text-[9px] font-mono-tac font-extrabold uppercase px-2 py-0.5 rounded bg-rose-950/85 text-rose-200 border border-rose-500/70'
      : 'text-[9px] font-mono-tac font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-600/60';
  }

  const vicLvl = Number.isFinite(Number(cmd.station?.level)) ? Number(cmd.station.level) : 0;
  document.getElementById('victory-hq-tier').textContent = `Level ${vicLvl} — ${cmd.station?.name || 'Canvas Command Tent'}`;
  document.getElementById('victory-missions').textContent = String(cmd.missionsCompleted || 0);
  document.getElementById('victory-patients').textContent = String(cmd.patientsRescued || 0);
  const moneyEl = document.getElementById('victory-money');
  moneyEl.textContent = formatMoney(cmd.money || 0);
  moneyEl.className = `font-mono-tac font-bold mt-0.5 ${(cmd.money || 0) < 0 ? 'text-rose-400' : 'text-emerald-400'}`;
  document.getElementById('victory-influence').textContent = String(cmd.influence || 0);

  const tryHardBtn = document.getElementById('btn-victory-hard');
  if (tryHardBtn) {
    tryHardBtn.classList.toggle('hidden', isHard);
  }
}

/**
 * Renders the Game Over — Command Termination Notice screen with career service record.
 */
export function renderGameOverScreen() {
  const cmd = state.commanderState;
  const debrief = state.lastDebrief;
  if (!cmd) return;

  const maxStand = CONFIG.AGENCY_STANDING_MAX ?? 15;
  const termReason = debrief?.terminationReason || 'consecutive_failures';
  const reasonBadgeText = termReason === 'both'
    ? `0/${maxStand} STANDING • 4/4 STRIKES`
    : termReason === 'standing_zero'
      ? `0/${maxStand} STANDING`
      : '4/4 STRIKES';
  const causeText = termReason === 'both'
    ? `0/${maxStand} SAR Agency Standing & 4 Consecutive Failures`
    : termReason === 'standing_zero'
      ? `SAR Agency Standing Reached 0/${maxStand}`
      : '4 Consecutive Mission Failures';

  const noticeText = debrief?.terminationNotice
    || `Effective immediately, the County SAR Oversight Board has revoked the commission of Incident Commander ${cmd.commanderName} for ${cmd.townName}.`;

  const badgeEl = document.getElementById('gameover-reason-badge');
  if (badgeEl) badgeEl.textContent = reasonBadgeText;
  document.getElementById('gameover-notice-text').textContent = noticeText;
  document.getElementById('gameover-signature').textContent = `— Agency Administrator, ${cmd.townName} County SAR Oversight`;
  document.getElementById('gameover-commander').textContent = cmd.commanderName;
  document.getElementById('gameover-town').textContent = cmd.townName;
  document.getElementById('gameover-rank').textContent = getCommanderRank(cmd.station?.level ?? 0).title;

  const isHard = cmd.difficulty === 'hard';
  const diffEl = document.getElementById('gameover-difficulty');
  if (diffEl) {
    diffEl.textContent = isHard ? 'Hard (Veteran)' : 'Easy (Standard)';
    diffEl.className = `font-mono-tac font-bold mt-0.5 ${isHard ? 'text-rose-300' : 'text-emerald-300'}`;
  }
  const finalStanding = Number.isFinite(Number(cmd.agencyStanding))
    ? Math.max(0, Math.min(maxStand, Math.round(Number(cmd.agencyStanding))))
    : 0;
  const standEl = document.getElementById('gameover-standing');
  if (standEl) {
    standEl.textContent = `${finalStanding} / ${maxStand}`;
    standEl.className = `font-mono-tac font-bold mt-0.5 ${finalStanding <= 0 ? 'text-rose-400' : 'text-amber-300'}`;
  }
  const causeEl = document.getElementById('gameover-cause');
  if (causeEl) causeEl.textContent = causeText;

  const goLvl = Number.isFinite(Number(cmd.station?.level)) ? Number(cmd.station.level) : 0;
  document.getElementById('gameover-hq-tier').textContent = `Level ${goLvl} — ${cmd.station?.name || 'Canvas Command Tent'}`;
  document.getElementById('gameover-missions').textContent = `${cmd.missionsCompleted || 0} Won / ${cmd.missionsFailed || 0} Failed`;
  document.getElementById('gameover-patients').textContent = String(cmd.patientsRescued || 0);
  const goMoneyEl = document.getElementById('gameover-money');
  goMoneyEl.textContent = formatMoney(cmd.money || 0);
  goMoneyEl.className = `font-mono-tac font-bold mt-0.5 ${(cmd.money || 0) < 0 ? 'text-rose-400' : 'text-emerald-400'}`;
  document.getElementById('gameover-influence').textContent = String(cmd.influence || 0);
}

/**
 * Updates the queued transmission badge on the active radio alert modal.
 */
export function updateRadioAlertQueuePill() {
  const pill = document.getElementById('radio-alert-queue-pill');
  if (!pill) return;
  if (state.radioAlertQueue.length > 0) {
    pill.textContent = `+${state.radioAlertQueue.length} QUEUED`;
    pill.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
  }
}


/**
 * Hides the incoming VHF / NOAA radio alert modal.
 */
export function hideRadioAlertModal() {
  const modal = document.getElementById('modal-radio-alert');
  if (modal) modal.classList.add('hidden');
}

/**
 * Renders the given radio alert payload inside #modal-radio-alert and displays it.
 */
export function renderActiveRadioAlert(alert) {
  const modal = document.getElementById('modal-radio-alert');
  if (!modal || !alert) return;

  const toneStyles = {
    rose: {
      led: 'w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0 shadow-[0_0_8px_rgba(244,63,94,0.85)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-slate-200 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-rose-950/70 border-rose-500/50 text-rose-300',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-rose-900/70 text-rose-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-rose-950/55 border-rose-500/40 text-rose-200 leading-snug'
    },
    amber: {
      led: 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse shrink-0 shadow-[0_0_8px_rgba(251,191,36,0.85)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-amber-200 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-amber-950/70 border-amber-500/50 text-amber-300',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-amber-900/70 text-amber-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-amber-950/55 border-amber-500/45 text-amber-200 leading-snug'
    },
    emerald: {
      led: 'w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0 shadow-[0_0_8px_rgba(52,211,153,0.85)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-slate-200 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-emerald-950/70 border-emerald-500/50 text-emerald-300',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-emerald-900/70 text-emerald-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-emerald-950/55 border-emerald-500/40 text-emerald-200 leading-snug'
    },
    sky: {
      led: 'w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse shrink-0 shadow-[0_0_8px_rgba(56,189,248,0.85)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-sky-300 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-sky-950/75 border-sky-500/50 text-sky-300',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-sky-900/70 text-sky-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-sky-950/60 border-sky-500/45 text-sky-200 leading-snug'
    },
    slate: {
      led: 'w-2.5 h-2.5 rounded-full bg-slate-400 animate-pulse shrink-0 shadow-[0_0_8px_rgba(148,163,184,0.75)]',
      headerText: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-slate-200 truncate',
      badge: 'text-[10px] font-mono-tac font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border bg-slate-800/90 border-slate-500/60 text-slate-200',
      meta: 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300',
      wxBanner: 'text-[11px] font-mono-tac font-bold px-2.5 py-1.5 rounded-lg border bg-slate-800/70 border-slate-600/60 text-slate-200 leading-snug'
    }
  };
  const style = toneStyles[alert.statusTone] || toneStyles.amber;

  document.getElementById('radio-alert-led').className = style.led;

  const headerTextEl = document.getElementById('radio-alert-header-text');
  headerTextEl.className = alert.headerText
    ? style.headerText
    : 'text-[10px] font-mono-tac font-bold uppercase tracking-wider text-slate-200 truncate';
  headerTextEl.textContent = alert.headerText || 'VHF CH 16 // INCOMING TRANSMISSION';

  document.getElementById('radio-alert-caller-label').textContent = alert.callerLabel || 'Unit Callsign';
  document.getElementById('radio-alert-caller').textContent = alert.callerDisplay
    ? alert.callerDisplay
    : `${alert.callerName} — ${alert.quadrant}`;

  const statusBadgeEl = document.getElementById('radio-alert-status-badge');
  statusBadgeEl.className = style.badge;
  statusBadgeEl.textContent = alert.statusLabel;

  const metaBadgeEl = document.getElementById('radio-alert-meta-badge');
  if (alert.metaLabel) {
    const metaStyle = alert.metaTone && toneStyles[alert.metaTone] ? toneStyles[alert.metaTone] : style;
    metaBadgeEl.className = metaStyle.meta;
    metaBadgeEl.textContent = alert.metaLabel;
  } else {
    metaBadgeEl.className = 'hidden';
  }

  const wxBannerEl = document.getElementById('radio-alert-wx-banner');
  if (alert.extractionBreakdown) {
    const eb = alert.extractionBreakdown;
    const mods = Array.isArray(eb.modifiers) ? eb.modifiers : [];
    const modsHtml = mods.length > 0
      ? mods.map((m) => {
          const delta = Number(m.deltaMinutes) || 0;
          const sign = delta >= 0 ? '+' : '-';
          const cls = delta >= 0 ? 'text-emerald-300' : 'text-rose-300';
          return `
            <div class="flex items-center justify-between gap-2 text-[10px]">
              <span class="text-slate-300 truncate">${m.label}</span>
              <span class="font-bold shrink-0 ${cls}">${sign}${Math.abs(delta)}m</span>
            </div>
          `;
        }).join('')
      : `
          <div class="flex items-center justify-between gap-2 text-[10px]">
            <span class="text-slate-400">Effects / Bonuses</span>
            <span class="text-slate-400 font-semibold shrink-0">None</span>
          </div>
        `;
    wxBannerEl.className = 'font-mono-tac px-2.5 py-2 rounded-lg border bg-emerald-950/55 border-emerald-500/45 text-emerald-100 space-y-1.5';
    wxBannerEl.innerHTML = `
      <div class="flex items-center justify-between gap-2 pb-1 border-b border-emerald-500/25">
        <span class="text-[11px] font-extrabold text-white truncate">${eb.patientName}</span>
        <span class="text-[9px] font-bold uppercase text-amber-300 shrink-0">${eb.severity}</span>
      </div>
      <div class="space-y-0.5">
        <div class="flex items-center justify-between gap-2 text-[10px]">
          <span class="text-slate-300">Base Extraction</span>
          <span class="font-bold text-slate-100 shrink-0">${formatClockHHMM(eb.baseMinutes)}</span>
        </div>
        ${modsHtml}
      </div>
      <div class="flex items-center justify-between gap-2 pt-1 border-t border-emerald-500/35">
        <span class="text-[10px] font-extrabold uppercase tracking-wide text-emerald-200">Total Extraction Window</span>
        <span class="text-xs font-extrabold text-cyan-300 shrink-0">${formatClockHHMM(eb.totalMinutes)}</span>
      </div>
    `;
  } else if (alert.severeWeatherStakes) {
    const sw = alert.severeWeatherStakes;
    wxBannerEl.className = 'font-mono-tac px-2.5 py-2 rounded-lg border bg-[#10161d] border-amber-500/50 space-y-1.5';
    wxBannerEl.innerHTML = `
      <div class="text-[10px] leading-snug">
        <span class="font-extrabold uppercase text-rose-300">Stand Down:</span>
        <span class="text-slate-200 ml-1">${sw.standDownText}</span>
      </div>
      <div class="text-[10px] leading-snug pt-1 border-t border-slate-800">
        <span class="font-extrabold uppercase text-emerald-300">Stay in Field:</span>
        <span class="text-amber-200 font-bold ml-1">${sw.stayText}</span>
      </div>
    `;
  } else if (alert.weatherBanner) {
    wxBannerEl.className = style.wxBanner;
    wxBannerEl.textContent = alert.weatherBanner;
  } else {
    wxBannerEl.className = 'hidden';
    wxBannerEl.textContent = '';
  }

  document.getElementById('radio-alert-body').textContent = alert.rawBody
    ? alert.message
    : `"${alert.message}"`;
  updateRadioAlertQueuePill();

  const actionsEl = document.getElementById('radio-alert-actions');
  const choices = Array.isArray(alert.choices) && alert.choices.length > 0
    ? alert.choices
    : [
        { id: 'copy', label: 'Copy', style: 'secondary' },
        { id: 'understood', label: 'Understood', style: 'secondary' },
        { id: 'roger_rtb', label: 'Roger, RTB', style: 'primary' }
      ];
  actionsEl.innerHTML = '';

  const overrideChoice = choices.find((c) => typeof c.influenceCost === 'number');
  if (alert.layout === 'patient_located') {
    actionsEl.className = 'space-y-2 pt-0.5';
    choices.forEach((choice) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.radioChoice = choice.id;
      const isPrimary = choice.style === 'primary';
      btn.className = isPrimary
        ? 'btn-primary w-full text-left px-3 py-2.5 rounded-xl'
        : 'btn-secondary w-full text-left px-3 py-2 rounded-xl';
      btn.innerHTML = `
        <div class="text-xs font-mono-tac font-extrabold uppercase tracking-wide ${isPrimary ? 'text-slate-950' : 'text-slate-100'}">${choice.label}</div>
        ${choice.subtext ? `<div class="text-[10px] font-mono-tac ${isPrimary ? 'text-slate-900/85' : 'text-slate-400'} mt-0.5 leading-snug">${choice.subtext}</div>` : ''}
      `;
      actionsEl.appendChild(btn);
    });
  } else if (alert.layout === 'arrival') {
    const startChoice = choices.find((c) => c.role === 'start_search') || choices[0];
    const restChoices = choices.filter((c) => c.role === 'rest');
    const holdChoice = choices.find((c) => c.role === 'hold');

    actionsEl.className = 'space-y-2 pt-0.5';

    // 1. Primary Action: Start Searching (bold yellow btn-primary)
    if (startChoice) {
      const startBtn = document.createElement('button');
      startBtn.type = 'button';
      startBtn.dataset.radioChoice = startChoice.id;
      startBtn.textContent = startChoice.label;
      startBtn.className = 'btn-primary w-full py-2.5 px-3 rounded-xl text-xs font-mono-tac uppercase tracking-wider';
      actionsEl.appendChild(startBtn);
    }

    // 2. Two Crisp Rest Options: Quick Rest (20m) & Full Rest (1h 30m)
    if (restChoices.length > 0) {
      const restRow = document.createElement('div');
      restRow.className = 'grid grid-cols-2 gap-2';
      restChoices.forEach((rc) => {
        const rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.dataset.radioChoice = rc.id;
        rBtn.disabled = Boolean(rc.disabled);
        rBtn.textContent = rc.disabled ? `${rc.label.split(' ')[0]} (Full STM)` : rc.label;
        rBtn.className = rc.disabled
          ? 'btn-secondary py-2 px-2 rounded-xl text-[10px] font-mono-tac uppercase tracking-wide opacity-45 cursor-not-allowed truncate'
          : 'btn-secondary py-2 px-2 rounded-xl text-[10px] font-mono-tac uppercase tracking-wide text-sky-200 border-sky-600/50 truncate';
        restRow.appendChild(rBtn);
      });
      actionsEl.appendChild(restRow);
    }

    // 3. Hold for Orders (keeps mission clock paused)
    if (holdChoice) {
      const holdBtn = document.createElement('button');
      holdBtn.type = 'button';
      holdBtn.dataset.radioChoice = holdChoice.id;
      holdBtn.textContent = holdChoice.label;
      holdBtn.className = 'btn-secondary w-full py-2 px-3 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide text-slate-300';
      actionsEl.appendChild(holdBtn);
    }
  } else if (overrideChoice) {
    const standardChoices = choices.filter((c) => c !== overrideChoice);
    const currentInf = state.commanderState?.influence || 0;
    const canAfford = currentInf >= overrideChoice.influenceCost;

    actionsEl.className = 'space-y-2 pt-0.5';

    // Prominent Influence Override Button with cost pill & stat penalty subtext
    const ovBtn = document.createElement('button');
    ovBtn.type = 'button';
    ovBtn.dataset.radioChoice = overrideChoice.id;
    ovBtn.disabled = !canAfford;
    ovBtn.className = canAfford
      ? 'w-full text-left px-3 py-2.5 rounded-xl border border-amber-400/70 bg-amber-950/60 hover:bg-amber-900/60 active:scale-[0.98] transition'
      : 'w-full text-left px-3 py-2.5 rounded-xl border border-slate-700/80 bg-slate-900/70 opacity-60 cursor-not-allowed';

    const titleText = canAfford
      ? overrideChoice.label
      : `Need ${overrideChoice.influenceCost} Inf`;
    const subText = canAfford
      ? (overrideChoice.subtext || `Current Influence: ${currentInf}`)
      : `${overrideChoice.subtext ? overrideChoice.subtext + ' • ' : ''}Have ${currentInf} Inf`;
    const pillClass = canAfford
      ? 'bg-amber-400 text-slate-950'
      : 'bg-slate-800 text-rose-300 border border-rose-800/70';

    ovBtn.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-mono-tac font-bold uppercase tracking-wide ${canAfford ? 'text-amber-200' : 'text-slate-400'} truncate">${titleText}</span>
        <span class="text-[10px] font-mono-tac font-extrabold uppercase px-1.5 py-0.5 rounded shrink-0 ${pillClass}">
          ${canAfford ? `-${overrideChoice.influenceCost} INF` : `NEED ${overrideChoice.influenceCost} INF`}
        </span>
      </div>
      <div class="text-[10px] font-mono-tac ${canAfford ? 'text-amber-200/80' : 'text-slate-500'} mt-0.5 leading-snug">
        ${subText}
      </div>
    `;
    actionsEl.appendChild(ovBtn);

    // Standard pull-out acknowledgement row (0 Influence cost)
    const row = document.createElement('div');
    row.className = `grid gap-2 ${standardChoices.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`;
    standardChoices.forEach((choice) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.radioChoice = choice.id;
      btn.textContent = choice.label;
      btn.className = choice.style === 'primary'
        ? 'btn-primary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide truncate'
        : choice.style === 'danger_secondary'
          ? 'btn-secondary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wide border-rose-500/65 text-rose-200 bg-rose-950/60 hover:bg-rose-900/70 truncate'
          : 'btn-secondary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide truncate';
      row.appendChild(btn);
    });
    actionsEl.appendChild(row);
  } else {
    actionsEl.className = `grid gap-2 pt-0.5 ${choices.length === 1 ? 'grid-cols-1' : choices.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`;
    choices.forEach((choice) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.radioChoice = choice.id;
      btn.textContent = choice.label;
      btn.className = choice.style === 'primary'
        ? 'btn-primary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide truncate'
        : choice.style === 'danger_secondary'
          ? 'btn-secondary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac font-bold uppercase tracking-wide border-rose-500/65 text-rose-200 bg-rose-950/60 hover:bg-rose-900/70 truncate'
          : 'btn-secondary py-2.5 px-2 rounded-xl text-[11px] font-mono-tac uppercase tracking-wide truncate';
      actionsEl.appendChild(btn);
    });
  }

  modal.classList.remove('hidden');
}

/**
 * Renders the Game Settings modal controls from commanderState.settings.
 */
export function renderGameSettingsModal() {
  const pace = getMissionPace();
  const badgeEl = document.getElementById('setting-pace-badge');
  const btn1x = document.getElementById('btn-setting-pace-1x');
  const btn2x = document.getElementById('btn-setting-pace-2x');
  const descEl = document.getElementById('setting-pace-desc');

  if (badgeEl) {
    badgeEl.textContent = pace === 2 ? '2x' : '1x';
  }
  if (btn1x && btn2x) {
    btn1x.className = pace === 1
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btn2x.className = pace === 2
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
  if (descEl) {
    descEl.textContent = pace === 2
      ? '2x: Original faster mission clock pace.'
      : '1x: Slower tactical pace for situational awareness.';
  }

  // Weather Alerts toggle
  const wxOn = getWeatherAlertsEnabled();
  const wxBadge = document.getElementById('setting-weather-badge');
  const btnWxOn = document.getElementById('btn-setting-weather-on');
  const btnWxOff = document.getElementById('btn-setting-weather-off');
  const wxDesc = document.getElementById('setting-weather-desc');
  if (wxBadge) {
    wxBadge.textContent = wxOn ? 'ON' : 'OFF';
    wxBadge.className = wxOn
      ? 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-emerald-950/80 text-emerald-300 border border-emerald-500/50 shrink-0'
      : 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-600/60 shrink-0';
  }
  if (btnWxOn && btnWxOff) {
    btnWxOn.className = wxOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-emerald-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnWxOff.className = !wxOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-slate-600 text-white transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
  if (wxDesc) {
    wxDesc.textContent = wxOn
      ? 'Show incoming radio pop-ups for weather warnings & shifts.'
      : 'Quiet shifts: weather applies & logs to radio without pausing.';
  }

  // Default Arrival Orders toggle
  const opMode = getDefaultOperationMode();
  const isAuto = opMode === 'auto_search';
  const opBadge = document.getElementById('setting-opmode-badge');
  const btnCheckIn = document.getElementById('btn-setting-opmode-checkin');
  const btnAuto = document.getElementById('btn-setting-opmode-autosearch');
  const opDesc = document.getElementById('setting-opmode-desc');
  if (opBadge) {
    opBadge.textContent = isAuto ? 'Auto Search' : 'Check In';
    opBadge.className = isAuto
      ? 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-emerald-950/80 text-emerald-300 border border-emerald-500/50 shrink-0'
      : 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-amber-950/80 text-amber-300 border border-amber-500/50 shrink-0';
  }
  if (btnCheckIn && btnAuto) {
    btnCheckIn.className = !isAuto
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnAuto.className = isAuto
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-emerald-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
  if (opDesc) {
    opDesc.textContent = isAuto
      ? 'New missions start in Auto Search (low stamina still checks in).'
      : 'Default standing order when launching a new mission.';
  }

  // Mature Content toggle
  const matureOn = getMatureContentEnabled();
  const matureBadge = document.getElementById('setting-mature-badge');
  const btnMatureOff = document.getElementById('btn-setting-mature-off');
  const btnMatureOn = document.getElementById('btn-setting-mature-on');
  const matureDesc = document.getElementById('setting-mature-desc');
  if (matureBadge) {
    matureBadge.textContent = matureOn ? 'ON' : 'OFF';
    matureBadge.className = matureOn
      ? 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-rose-950/85 text-rose-300 border border-rose-500/60 shrink-0'
      : 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-600/60 shrink-0';
  }
  if (btnMatureOff && btnMatureOn) {
    btnMatureOff.className = !matureOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-slate-600 text-white transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnMatureOn.className = matureOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-rose-500 text-white transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
  if (matureDesc) {
    matureDesc.textContent = 'Occasional stronger language in field radio alerts & IC pull-out replies.';
  }

  // Tutorial Tips toggle
  const tutOn = isTutorialEnabled();
  const tutBadge = document.getElementById('setting-tutorial-badge');
  const btnTutOn = document.getElementById('btn-setting-tutorial-on');
  const btnTutOff = document.getElementById('btn-setting-tutorial-off');
  const tutDesc = document.getElementById('setting-tutorial-desc');
  if (tutBadge) {
    tutBadge.textContent = tutOn ? 'ON' : 'OFF';
    tutBadge.className = tutOn
      ? 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-emerald-950/80 text-emerald-300 border border-emerald-500/50 shrink-0'
      : 'text-[10px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-600/60 shrink-0';
  }
  if (btnTutOn && btnTutOff) {
    btnTutOn.className = tutOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-emerald-400 text-slate-950 transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnTutOff.className = !tutOn
      ? 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide bg-slate-600 text-white transition'
      : 'py-2 px-2 rounded-lg text-[11px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
  if (tutDesc) {
    tutDesc.textContent = 'First-time Agency Administrator briefings when opening new stations or mission controls.';
  }
}

/**
 * Updates commanderState.settings.missionPace (1 or 2), refreshes the modal UI, and auto-saves.
 */
export function setMissionPaceSetting(pace) {
  if (!state.commanderState) return;
  if (!state.commanderState.settings || typeof state.commanderState.settings !== 'object') {
    state.commanderState.settings = createDefaultSettings();
  }
  state.commanderState.settings.missionPace = pace === 2 ? 2 : 1;
  saveGame(false);
  renderGameSettingsModal();
}

/**
 * Updates commanderState.settings.weatherAlerts (true/false), refreshes the modal UI, and auto-saves.
 */
export function setWeatherAlertsSetting(enabled) {
  if (!state.commanderState) return;
  if (!state.commanderState.settings || typeof state.commanderState.settings !== 'object') {
    state.commanderState.settings = createDefaultSettings();
  }
  state.commanderState.settings.weatherAlerts = Boolean(enabled);
  saveGame(false);
  renderGameSettingsModal();
}

/**
 * Updates commanderState.settings.defaultOperationMode ('check_in' | 'auto_search') and auto-saves.
 */
export function setDefaultOperationModeSetting(mode) {
  if (!state.commanderState) return;
  if (!state.commanderState.settings || typeof state.commanderState.settings !== 'object') {
    state.commanderState.settings = createDefaultSettings();
  }
  state.commanderState.settings.defaultOperationMode = mode === 'auto_search' ? 'auto_search' : 'check_in';
  saveGame(false);
  renderGameSettingsModal();
}

/**
 * Updates commanderState.settings.matureContent (true/false), refreshes the modal UI, and auto-saves.
 */
export function setMatureContentSetting(enabled) {
  if (!state.commanderState) return;
  if (!state.commanderState.settings || typeof state.commanderState.settings !== 'object') {
    state.commanderState.settings = createDefaultSettings();
  }
  state.commanderState.settings.matureContent = Boolean(enabled);
  saveGame(false);
  renderGameSettingsModal();
}

/**
 * Updates commanderState.tutorial.enabled (true/false), refreshes Game Settings UI, and auto-saves.
 */
export function setTutorialTipsSetting(enabled) {
  setTutorialEnabled(Boolean(enabled));
  renderGameSettingsModal();
}

/* =======================================================
   AGENCY ADMINISTRATOR // COMMAND BRIEFING (TUTORIAL MODAL)
   ======================================================= */
let pendingTutorialContinue = null;

function isHigherPriorityModalOpen() {
  const blockingIds = ['modal-radio-alert', 'modal-dispatch-storm', 'modal-abort', 'modal-back-to-back', 'modal-tutorial'];
  return blockingIds.some((id) => {
    const el = document.getElementById(id);
    return Boolean(el && !el.classList.contains('hidden'));
  });
}

/**
 * Syncs the inline Mission Pace & Weather Alerts segmented toggles inside the Welcome Brief modal.
 */
export function renderWelcomeSetupToggles() {
  const pace = getMissionPace();
  const wxOn = getWeatherAlertsEnabled();

  const paceBadge = document.getElementById('welcome-pace-badge');
  const btn1x = document.getElementById('btn-welcome-pace-1x');
  const btn2x = document.getElementById('btn-welcome-pace-2x');
  if (paceBadge) paceBadge.textContent = pace === 2 ? '2x' : '1x';
  if (btn1x && btn2x) {
    btn1x.className = pace === 1
      ? 'py-1.5 px-2 rounded-md text-[10px] font-mono-tac font-extrabold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'py-1.5 px-2 rounded-md text-[10px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btn2x.className = pace === 2
      ? 'py-1.5 px-2 rounded-md text-[10px] font-mono-tac font-extrabold uppercase tracking-wide bg-amber-400 text-slate-950 transition'
      : 'py-1.5 px-2 rounded-md text-[10px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }

  const wxBadge = document.getElementById('welcome-weather-badge');
  const btnWxOn = document.getElementById('btn-welcome-weather-on');
  const btnWxOff = document.getElementById('btn-welcome-weather-off');
  if (wxBadge) {
    wxBadge.textContent = wxOn ? 'ON' : 'OFF';
    wxBadge.className = wxOn
      ? 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-500/50'
      : 'text-[9px] font-mono-tac font-bold uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-600/60';
  }
  if (btnWxOn && btnWxOff) {
    btnWxOn.className = wxOn
      ? 'py-1.5 px-2 rounded-md text-[10px] font-mono-tac font-extrabold uppercase tracking-wide bg-emerald-400 text-slate-950 transition'
      : 'py-1.5 px-2 rounded-md text-[10px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
    btnWxOff.className = !wxOn
      ? 'py-1.5 px-2 rounded-md text-[10px] font-mono-tac font-extrabold uppercase tracking-wide bg-slate-600 text-white transition'
      : 'py-1.5 px-2 rounded-md text-[10px] font-mono-tac font-extrabold uppercase tracking-wide text-slate-400 hover:text-slate-200 transition';
  }
}

function renderTutorialDetailsCard(tip = null) {
  const bodyEl = document.getElementById('tutorial-modal-body');
  const lcdBox = bodyEl?.parentElement;
  const host = lcdBox?.parentElement;
  if (!host || !lcdBox) return;

  let detailsEl = host.querySelector('[data-tutorial-details]');
  const bullets = Array.isArray(tip?.bullets) ? tip.bullets : [];
  if (bullets.length === 0) {
    if (detailsEl) {
      detailsEl.classList.add('hidden');
      detailsEl.innerHTML = '';
    }
    return;
  }

  if (!detailsEl) {
    detailsEl = document.createElement('div');
    detailsEl.setAttribute('data-tutorial-details', 'true');
    lcdBox.insertAdjacentElement('afterend', detailsEl);
  }

  const toneMap = {
    sky: 'text-sky-300',
    emerald: 'text-emerald-300',
    amber: 'text-amber-300',
    rose: 'text-rose-300'
  };

  detailsEl.className = 'bg-[#0c1218]/95 border border-slate-700/80 rounded-xl p-2.5 space-y-1.5';
  detailsEl.innerHTML = `
    ${tip.detailsTitle ? `<div class="text-[9px] font-mono-tac font-extrabold uppercase tracking-wider text-amber-300/95 pb-1 border-b border-slate-800">${tip.detailsTitle}</div>` : ''}
    <ul class="space-y-1.5">
      ${bullets.map((b) => `
        <li class="flex items-start gap-1.5 text-[11px] font-mono-tac leading-snug text-slate-300">
          <span class="${toneMap[b.tone] || 'text-amber-300'} font-bold shrink-0">&bull;</span>
          <span><strong class="${toneMap[b.tone] || 'text-amber-300'} font-extrabold">${b.label}:</strong> ${b.text}</span>
        </li>
      `).join('')}
    </ul>
  `;
}

/**
 * Mode A: Opens the New Game Welcome & Initial Setup Brief modal once upon entering HQ.
 */
export function openWelcomeBriefModal() {
  const cmd = state.commanderState;
  const modal = document.getElementById('modal-tutorial');
  if (!cmd || !modal) return false;
  if (isHigherPriorityModalOpen()) return false;

  pendingTutorialContinue = null;
  document.getElementById('tutorial-modal-tag').textContent = 'INITIAL SETUP';
  document.getElementById('tutorial-modal-eyebrow').textContent = `${cmd.townName} SAR Oversight`;
  document.getElementById('tutorial-modal-title').textContent = `Welcome, Commander ${cmd.commanderName}`;
  document.getElementById('tutorial-modal-body').textContent =
    `Welcome to ${cmd.townName} Search & Rescue. Take live emergencies at Dispatch, guide crews to locate and extract subjects before time runs out, and grow your outfit through Headquarters, Crew Area, and County Services.`;
  renderTutorialDetailsCard(null);

  document.getElementById('tutorial-welcome-controls').classList.remove('hidden');
  document.getElementById('tutorial-welcome-footer').classList.remove('hidden');
  document.getElementById('tutorial-tip-footer').classList.add('hidden');

  renderWelcomeSetupToggles();
  modal.classList.remove('hidden');
  return true;
}

/**
 * Finalizes the Welcome Brief choice ("Skip Tutorial" vs. "Begin Command (Tutorial ON)").
 */
export function completeWelcomeBrief(enableTutorial) {
  const cmd = state.commanderState;
  if (cmd) {
    if (!cmd.tutorial || typeof cmd.tutorial !== 'object') {
      cmd.tutorial = createDefaultTutorialState();
    }
    cmd.tutorial.welcomeShown = true;
    cmd.tutorial.enabled = Boolean(enableTutorial);
    saveGame(false);
  }
  const modal = document.getElementById('modal-tutorial');
  if (modal) modal.classList.add('hidden');
  renderGameSettingsModal();
  showToast(
    enableTutorial
      ? 'Command active — first-time briefing tips enabled.'
      : 'Command active — tutorial tips skipped (re-enable anytime in Game Settings).'
  );
}

/**
 * Mode B: Opens a once-per-career contextual Agency Administrator briefing card.
 * Returns true if shown, false if skipped (disabled, already seen, or higher-priority modal open).
 */
export function openTutorialTipModal(tipId, onContinue = null) {
  const cmd = state.commanderState;
  const tip = TUTORIAL_TIPS[tipId];
  const modal = document.getElementById('modal-tutorial');
  if (!cmd || !tip || !modal) return false;
  if (!isTutorialEnabled(cmd) || hasSeenTutorialTip(cmd, tipId)) return false;
  if (isHigherPriorityModalOpen()) return false;

  // Mark seen immediately so the same briefing can never trigger twice
  markTutorialTipSeen(cmd, tipId);
  pendingTutorialContinue = typeof onContinue === 'function' ? onContinue : null;

  document.getElementById('tutorial-modal-tag').textContent = 'FIELD BRIEF';
  document.getElementById('tutorial-modal-eyebrow').textContent = `${cmd.townName} SAR Oversight`;
  document.getElementById('tutorial-modal-title').textContent = tip.title;
  document.getElementById('tutorial-modal-body').textContent = tip.body;
  renderTutorialDetailsCard(tip);

  document.getElementById('tutorial-welcome-controls').classList.add('hidden');
  document.getElementById('tutorial-welcome-footer').classList.add('hidden');
  document.getElementById('tutorial-tip-footer').classList.remove('hidden');

  const gotItBtn = document.getElementById('btn-tutorial-got-it');
  if (gotItBtn) {
    gotItBtn.textContent = pendingTutorialContinue ? 'Got It — Continue' : 'Got It';
  }

  modal.classList.remove('hidden');
  return true;
}

/**
 * Dismisses a contextual briefing card, optionally disabling future tutorial tips,
 * and immediately invokes any deferred follow-up action so the player's click is never lost.
 */
export function dismissTutorialTipModal(disableAll = false) {
  if (disableAll) {
    setTutorialEnabled(false);
    renderGameSettingsModal();
    showToast('Tutorial tips turned off (re-enable anytime in Game Settings).');
  }
  const modal = document.getElementById('modal-tutorial');
  if (modal) modal.classList.add('hidden');

  const cb = pendingTutorialContinue;
  pendingTutorialContinue = null;
  if (typeof cb === 'function') {
    cb();
  }
}

/* =======================================================
   PRE-MISSION DISPATCH SEVERE WEATHER ADVISORY MODAL
   ======================================================= */
/**
 * Opens the Agency Administrator pre-deployment Severe Weather Advisory when the
 * player accepts a Dispatch call that already has Heavy Storm active on scene.
 */
export function openDispatchStormModal(report) {
  const modal = document.getElementById('modal-dispatch-storm');
  if (!modal || !report) return false;

  const tier = getMissionDifficultyTier(report);
  const policy = SEVERE_WEATHER_POLICY[tier] || SEVERE_WEATHER_POLICY.medium;
  const bonusPct = Math.round(policy.stayRewardBonus * 100);
  const promptKey = tier === 'easy' ? 'lowRisk' : tier === 'hard' ? 'highRisk' : 'moderateRisk';
  const promptPool = SEVERE_WEATHER_ADMIN_PROMPTS[promptKey] || SEVERE_WEATHER_ADMIN_PROMPTS.moderateRisk;
  const promptFn = pick(promptPool);
  const promptText = typeof promptFn === 'function'
    ? promptFn({ location: report.location || 'the search area' })
    : `Commander, a Heavy Storm is active over ${report.location || 'the search area'}.`;

  const badgeStyles = {
    easy: 'bg-emerald-950/80 text-emerald-300 border-emerald-600/70',
    medium: 'bg-amber-950/80 text-amber-300 border-amber-600/70',
    hard: 'bg-rose-950/80 text-rose-300 border-rose-600/70'
  };

  state.pendingStormReportId = report.id;

  const titleEl = document.getElementById('dispatch-storm-title');
  const locEl = document.getElementById('dispatch-storm-location');
  const diffBadgeEl = document.getElementById('dispatch-storm-diff-badge');
  const bodyEl = document.getElementById('dispatch-storm-body');
  const bonusEl = document.getElementById('dispatch-storm-bonus-text');
  const deployBtn = document.getElementById('btn-dispatch-storm-deploy');

  if (titleEl) titleEl.textContent = report.type || 'Emergency Callout';
  if (locEl) locEl.textContent = report.location || 'Backcountry Sector';
  if (diffBadgeEl) {
    diffBadgeEl.textContent = policy.label;
    diffBadgeEl.className = `text-[9px] font-mono-tac font-bold uppercase px-2 py-0.5 rounded-lg border shrink-0 ${badgeStyles[tier] || badgeStyles.medium}`;
  }
  if (bodyEl) bodyEl.textContent = promptText;
  if (bonusEl) bonusEl.textContent = ` +${bonusPct}% Mission Rewards`;
  if (deployBtn) deployBtn.textContent = `Deploy Into Storm (+${bonusPct}%)`;

  modal.classList.remove('hidden');
  return true;
}

/**
 * Closes the pre-mission Dispatch Severe Weather Advisory modal and clears pending selection.
 */
export function closeDispatchStormModal() {
  state.pendingStormReportId = null;
  const modal = document.getElementById('modal-dispatch-storm');
  if (modal) modal.classList.add('hidden');
}

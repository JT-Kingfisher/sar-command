import {
  SCREENS
} from '../config.js';
import {
  startHqAnimation,
  stopHqAnimation
} from '../renderers/hqCanvas.js';
import {
  startWorldMapAnimation,
  stopWorldMapAnimation
} from '../renderers/worldMapCanvas.js';

/* =======================================================
   SHARED UI LEAF HELPERS (ZERO SIBLING IMPORTS)
   ======================================================= */
export function showScreen(screenId) {
  SCREENS.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== screenId);
  });
  if (screenId === 'screen-hq') {
    startHqAnimation();
  } else {
    stopHqAnimation();
  }
  if (screenId === 'screen-dispatch') {
    startWorldMapAnimation();
  } else {
    stopWorldMapAnimation();
  }
}

export function showToast(msg, tone = 'default') {
  const el = document.getElementById('toast');
  const toneClasses = {
    default: 'bg-slate-900/95 border border-amber-500/60 text-amber-300',
    emerald: 'bg-emerald-950/95 border border-emerald-400/75 text-emerald-200',
    slate:   'bg-slate-900/95 border border-slate-500/75 text-slate-200',
    amber:   'bg-amber-950/95 border border-amber-500/75 text-amber-200',
    rose:    'bg-rose-950/95 border border-rose-500/75 text-rose-200'
  };
  el.className = `${toneClasses[tone] || toneClasses.default} text-xs font-mono-tac px-3.5 py-2 rounded-xl shadow-lg`;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 2400);
}

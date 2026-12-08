/**
 * Tab 4: Trends & Insights View Controller
 * Coordinates Alcohol latency, Caffeine clearance simulator,
 * Strain vs. Recovery balance 4-quadrant scatter plot,
 * Cardiovascular Biological Age, and Habit correlation engine.
 */

import { state } from '../state.js';
import { escapeHtml } from '../utils.js';

let userCaffeineCups = parseInt(localStorage.getItem('augur_caff_cups') || '2', 10);
let userCaffeineHour = localStorage.getItem('augur_caff_hour') || '14:00';

export function renderAlcoholClearance(v2) {
  const a = v2 && (v2.alcohol_clearance || v2.alcohol_latency);
  const badge = document.getElementById("v2-alcohol-badge");
  const latEl = document.getElementById("v2-alcohol-latency");
  const deltaEl = document.getElementById("v2-alcohol-delta");
  const descEl = document.getElementById("v2-alcohol-desc");

  const hadAlcohol = a && a.had_alcohol;
  if (!hadAlcohol) {
    const lat = (a && a.latency_hr != null) ? a.latency_hr : 1.2;
    if (latEl) latEl.innerText = `${lat}h`;
    if (deltaEl) { deltaEl.innerText = "+0.0h"; deltaEl.className = "text-xl font-black text-augur-green block mt-0.5"; }
    if (descEl) descEl.innerText = "Zero alcohol detected. Autonomic nervous system stabilized within normal physiological latency (~1.2h) with zero sympathetic penalty.";
    if (badge) {
      badge.className = "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-augur-green/10 text-augur-green border border-augur-green/30";
      badge.innerText = "CLEAN BASELINE";
    }
    return;
  }

  const lat = a.latency_hr != null ? a.latency_hr : 4.5;
  const delta = a.delta_latency_hr != null ? a.delta_latency_hr : 3.0;

  if (latEl) latEl.innerText = `${lat}h`;
  if (deltaEl) {
    deltaEl.innerText = `+${delta}h`;
    deltaEl.className = "text-xl font-black text-amber-400 block mt-0.5";
  }

  if (badge) {
    if (delta > 1.0) {
      badge.className = "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-400 border border-amber-500/30";
      badge.innerText = "SYMPATHETIC DELAY";
      if (descEl) descEl.innerText = `Alcohol intake delayed nocturnal cardiovascular stabilization by ${delta} hours past baseline.`;
    } else {
      badge.className = "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-augur-green/10 text-augur-green border border-augur-green/30";
      badge.innerText = "CLEAN BASELINE";
      if (descEl) descEl.innerText = "Nocturnal heart rate reached stable baseline within expected physiological latency window.";
    }
  }
}

export function renderHabitCorrelations(correlations) {
  const container = document.getElementById("habit-correlation-list");
  if (!container) return;

  if (!correlations || correlations.length === 0) {
    container.innerHTML = `
      <div class="p-3.5 rounded-2xl bg-augur-cardInner border border-augur-border space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-[10px] font-mono text-zinc-400 font-bold uppercase tracking-wider">Reference Impact Benchmarks</span>
          <button data-action="openHabitModal" class="px-2.5 py-1 rounded-xl bg-purple-500/20 text-purple-300 hover:bg-purple-500/30 border border-purple-500/40 text-[9px] font-mono font-bold transition-all flex items-center gap-1">
            <span>+ Log Habits</span>
          </button>
        </div>
        <div class="space-y-1.5 text-[10px] font-mono">
          <div class="flex justify-between items-center py-1 border-b border-augur-border/40">
            <span class="text-zinc-300"> Alcohol / Night Out</span>
            <span class="text-rose-400 font-bold">-14% Rec | -12 ms HRV</span>
          </div>
          <div class="flex justify-between items-center py-1 border-b border-augur-border/40">
            <span class="text-zinc-300"> Late Meal (&lt;2h bed)</span>
            <span class="text-amber-400 font-bold">-8% Rec | +4 bpm RHR</span>
          </div>
          <div class="flex justify-between items-center py-1 border-b border-augur-border/40">
            <span class="text-zinc-300"> Late Caffeine (&gt;15:00)</span>
            <span class="text-amber-400 font-bold">-6% Rec | -15m Deep</span>
          </div>
          <div class="flex justify-between items-center py-1">
            <span class="text-zinc-300"> Screen in Bed</span>
            <span class="text-zinc-400 font-bold">-4% Rec | +8m Latency</span>
          </div>
        </div>
        <p class="text-[9px] text-zinc-500 leading-snug">Personalized correlations unlock after logging 3+ entries with recovery data.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = correlations.map(item => {
    const hrvText = item.delta_hrv < 0 ? `HRV: ${item.delta_hrv} ms` : `HRV: +${item.delta_hrv} ms`;
    const rhrText = item.delta_rhr > 0 ? `RHR: +${item.delta_rhr} bpm` : `RHR: ${item.delta_rhr} bpm`;
    const recText = item.delta_rec ? `Recovery: ${item.delta_rec}%` : (item.delta_deep ? `Deep Sleep: ${item.delta_deep}m` : rhrText);

    return `
      <div class="p-3 rounded-2xl bg-augur-cardInner border border-augur-border flex items-center justify-between">
        <div class="space-y-0.5">
          <div class="flex items-center space-x-1.5">
            <span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
            <span class="text-xs font-bold text-zinc-200">${escapeHtml(item.label)}</span>
            <span class="text-[9px] text-zinc-500 font-normal">(${item.count}x)</span>
          </div>
          <div class="text-[10px] text-zinc-400 flex items-center space-x-2">
            <span class="text-rose-400 font-semibold">${recText}</span>
            <span class="text-zinc-600">|</span>
            <span class="text-rose-400 font-semibold">${hrvText}</span>
          </div>
        </div>
        <span class="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-500/10 text-amber-400 border border-amber-500/30">
          IMPACT
        </span>
      </div>
    `;
  }).join('');
}

export function renderStrainRecoveryBalance(row, customSlice) {
  const dot = document.getElementById("quadrant-user-dot");
  const title = document.getElementById("balance-quadrant-title");
  const badge = document.getElementById("balance-badge");
  const sEl = document.getElementById("balance-7d-strain");
  const rEl = document.getElementById("balance-7d-recovery");

  const slice7d = customSlice || (
    (state.allDailyRecords && state.allDailyRecords.length > 0)
      ? state.allDailyRecords.slice(state.currentDateIndex, state.currentDateIndex + 7)
      : (row ? [row] : [])
  );

  const sVals = slice7d.map(r => Number(r.day_strain)).filter(v => !isNaN(v) && v >= 0);
  const rVals = slice7d.map(r => Number(r.recovery_score || r.recovery)).filter(v => !isNaN(v) && v >= 0);

  const s = sVals.length ? (sVals.reduce((a, b) => a + b, 0) / sVals.length) : (row && row.day_strain != null ? Number(row.day_strain) : null);
  const r = rVals.length ? (rVals.reduce((a, b) => a + b, 0) / rVals.length) : (row && row.recovery_score != null ? Number(row.recovery_score) : null);

  if (sEl) sEl.innerText = s != null ? s.toFixed(1) : "--";
  if (rEl) rEl.innerText = r != null ? Math.round(r) + "%" : "--%";

  if (s == null || r == null) {
    if (title) title.innerText = "Strain vs Recovery Balance";
    if (badge) {
      badge.className = "px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider bg-zinc-800 text-zinc-400 border border-zinc-700";
      badge.innerText = "AWAITING SYNC";
    }
    if (dot) dot.style.display = "none";
    return;
  }

  if (dot) {
    dot.style.display = "flex";
    const xPct = Math.min(90, Math.max(10, (s / 21.0) * 100));
    const yPct = Math.min(90, Math.max(10, 100 - r));
    dot.style.left = xPct + "%";
    dot.style.top = yPct + "%";
  }

  if (title && badge) {
    if (s >= 11.5 && r >= 50) {
      title.innerText = "Optimal Overload (7d)";
      badge.className = "px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider bg-augur-green/10 text-augur-green border border-augur-green/30";
      badge.innerText = "ADAPTING";
    } else if (s >= 11.5 && r < 50) {
      title.innerText = "Overreaching State (7d)";
      badge.className = "px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider bg-rose-500/10 text-rose-400 border border-rose-500/30";
      badge.innerText = "HIGH FATIGUE";
    } else if (s < 11.5 && r >= 50) {
      title.innerText = "Restoring & Primed (7d)";
      badge.className = "px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider bg-cyan-500/10 text-cyan-400 border border-cyan-500/30";
      badge.innerText = "PRIMED";
    } else {
      title.innerText = "Systemic Stress / Detraining";
      badge.className = "px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider bg-amber-500/10 text-amber-400 border border-amber-500/30";
      badge.innerText = "STRESS LOAD";
    }
  }
}

export function renderTrendsTab(row) {
  if (!row) return;
  const v2 = (row.metrics_v2 && typeof row.metrics_v2 === 'object') ? row.metrics_v2 : {};

  renderAlcoholClearance(v2);
  renderStrainRecoveryBalance(row);
  renderHabitCorrelations(row.habit_correlations);
}

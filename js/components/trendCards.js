/** HRV status (Sleep tab) and Fitness / Fatigue / Form (Insights tab) cards. */
import { hrvStatus, rhrStatus, projectRaceForm } from '../metrics.js';
import { state } from '../state.js';

const $ = (id) => document.getElementById(id);
const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
const BADGE = "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ";
const TONES = {
  green: "bg-augur-green/10 text-augur-green border-augur-green/30",
  amber: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  rose: "bg-rose-500/10 text-rose-400 border-rose-500/30",
  cyan: "bg-cyan-500/10 text-cyan-300 border-cyan-500/30",
  zinc: "bg-zinc-800 text-zinc-400 border-zinc-700",
};
function badge(id, text, tone) { const el = $(id); if (el) { el.textContent = text; el.className = BADGE + TONES[tone]; } }

function scale(values, lo, hi, height, pad = 4) {
  const span = hi - lo || 1;
  return values.map((v) => height - pad - ((v - lo) / span) * (height - 2 * pad));
}
function linePath(ys, width) {
  if (!ys.length) return "";
  const step = ys.length > 1 ? width / (ys.length - 1) : 0;
  return ys.map((y, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${y.toFixed(1)}`).join(" ");
}

export function renderHrvStatus(rowsNewestFirst) {
  const s = hrvStatus(rowsNewestFirst);
  const chart = $("hrv-status-chart");
  if (!s.available) {
    set("hrv-status-avg", "--"); set("hrv-status-range", "--"); set("hrv-status-cv", "--");
    set("hrv-status-text", `Building your baseline: ${s.days} of 21 days of HRV so far.`);
    badge("hrv-status-badge", "Building", "zinc");
    if (chart) chart.innerHTML = "";
    return;
  }
  set("hrv-status-avg", String(s.avg_ms));
  set("hrv-status-range", `${s.low_ms}-${s.high_ms} ms`);
  set("hrv-status-cv", `${s.cv}%`);
  const text = {
    within: "Your 7-day HRV is inside your normal range: your body is coping well with training and life.",
    below: "Your 7-day HRV is below your normal range: accumulated fatigue, illness, poor sleep or stress. Favour easier days until it returns.",
    above: "Your 7-day HRV is above your normal range: usually good adaptation or a recovery week. Fine to train hard if you feel good.",
  }[s.status];
  set("hrv-status-text", text + (s.cv > 6 ? " Day-to-day swings are large this week, which itself is a sign of strain." : ""));
  badge("hrv-status-badge", { within: "Normal", below: "Below normal", above: "Above normal" }[s.status],
    { within: "green", below: "amber", above: "cyan" }[s.status]);

  if (chart) {
    const vals = s.series.map((p) => p.ms);
    const lo = Math.min(s.low_ms, ...vals) * 0.97;
    const hi = Math.max(s.high_ms, ...vals) * 1.03;
    const [bandTop, bandBottom] = scale([s.high_ms, s.low_ms], lo, hi, 60);
    chart.innerHTML =
      `<rect x="0" y="${bandTop.toFixed(1)}" width="300" height="${(bandBottom - bandTop).toFixed(1)}" fill="rgba(0,229,153,0.10)"/>` +
      `<path d="${linePath(scale(vals, lo, hi, 60), 300)}" fill="none" stroke="#00E599" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  }
}

export function renderTrainingLoad(tl) {
  const chart = $("load-chart");
  if (!tl || !tl.available) {
    ["load-ctl", "load-atl", "load-tsb"].forEach((id) => set(id, "--"));
    set("load-text", "Needs Garmin training load from your workouts.");
    badge("load-zone-badge", "No data", "zinc");
    if (chart) chart.innerHTML = "";
    renderRaceBox(null);
    return;
  }
  set("load-ctl", String(Math.round(tl.ctl)));
  set("load-atl", String(Math.round(tl.atl)));
  set("load-tsb", (tl.tsb > 0 ? "+" : "") + Math.round(tl.tsb));
  const tone = { TRANSITION: "cyan", FRESH: "green", NEUTRAL: "zinc", PRODUCTIVE: "green", HIGH_RISK: "rose", NO_DATA: "zinc" }[tl.zone_key] || "zinc";
  badge("load-zone-badge", { TRANSITION: "Transition", FRESH: "Fresh", NEUTRAL: "Neutral", PRODUCTIVE: "Productive", HIGH_RISK: "High fatigue", NO_DATA: "Building" }[tl.zone_key] || "--", tone);
  let ramp = "";
  if (tl.ramp_7d >= 8) ramp = ` Fitness rose ${tl.ramp_7d} this week: that is a steep ramp, watch your recovery.`;
  else if (tl.ramp_7d > 0) ramp = ` Fitness +${tl.ramp_7d} this week.`;
  else if (tl.ramp_7d < 0) ramp = ` Fitness ${tl.ramp_7d} this week.`;
  set("load-text", `${tl.zone}.${ramp}${tl.warming_up ? " (Still warming up: needs about 6 weeks of data to be reliable.)" : ""}`);

  renderRaceBox(tl);
  if (chart && tl.series && tl.series.length) {
    const ctl = tl.series.map((p) => p.ctl), atl = tl.series.map((p) => p.atl);
    const lo = 0, hi = Math.max(...ctl, ...atl) * 1.1;
    chart.innerHTML =
      `<path d="${linePath(scale(atl, lo, hi, 80), 300)}" fill="none" stroke="#FCD34D" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" opacity="0.9"/>` +
      `<path d="${linePath(scale(ctl, lo, hi, 80), 300)}" fill="none" stroke="#00E599" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  }
}

export function renderRhrStatus(rowsNewestFirst) {
  const s = rhrStatus(rowsNewestFirst);
  const chart = $("rhr-status-chart");
  if (!s.available) {
    set("rhr-status-avg", "--"); set("rhr-status-range", "--"); set("rhr-status-delta", "--");
    set("rhr-status-text", `Building your baseline: ${s.days} of 21 days so far.`);
    badge("rhr-status-badge", "Building", "zinc");
    if (chart) chart.innerHTML = "";
    return;
  }
  set("rhr-status-avg", String(Math.round(s.avg)));
  set("rhr-status-range", `${Math.round(s.low)}-${Math.round(s.high)} bpm`);
  set("rhr-status-delta", `${s.delta > 0 ? "+" : ""}${s.delta} bpm`);
  set("rhr-status-text", {
    within: "Your 7-day resting heart rate is in your normal range.",
    above: "Your resting heart rate is elevated: a common early sign of illness, accumulated fatigue, heat, alcohol or stress. If HRV is also low, take it easy.",
    below: "Your resting heart rate is lower than usual: typically a sign of good recovery and rising fitness.",
  }[s.status]);
  badge("rhr-status-badge", { within: "Normal", above: "Elevated", below: "Lower" }[s.status],
    { within: "green", above: "amber", below: "cyan" }[s.status]);
  if (chart) {
    const vals = s.series.map((p) => p.value);
    const lo = Math.min(s.low, ...vals) - 1, hi = Math.max(s.high, ...vals) + 1;
    const [bandTop, bandBottom] = scale([s.high, s.low], lo, hi, 60);
    chart.innerHTML =
      `<rect x="0" y="${bandTop.toFixed(1)}" width="300" height="${(bandBottom - bandTop).toFixed(1)}" fill="rgba(0,229,153,0.10)"/>` +
      `<path d="${linePath(scale(vals, lo, hi, 60), 300)}" fill="none" stroke="#F472B6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  }
}

/** Race countdown inside the fitness card (race name/date are set in Settings). */
export function renderRaceBox(tl) {
  const box = $("race-box");
  if (!box) return;
  const dateStr = state.settings && state.settings.race_date;
  if (!dateStr || !tl || !tl.available) { box.classList.add("hidden"); return; }
  const today = new Date(new Date().toLocaleDateString("en-CA") + "T00:00:00");
  const race = new Date(dateStr + "T00:00:00");
  const days = Math.round((race - today) / 86400000);
  if (!(days >= 1) || days > 180) { box.classList.add("hidden"); return; }
  const p = projectRaceForm(tl.series, days);
  if (!p) { box.classList.add("hidden"); return; }
  const fmt = (x) => (x.form_pct == null ? "--" : `${x.form_pct > 0 ? "+" : ""}${x.form_pct}% \u00b7 ${x.zone.label}`);
  set("race-title", (state.settings.race_name || "Next race"));
  set("race-days", days === 1 ? "tomorrow" : `in ${days} days`);
  set("race-keep", fmt(p.keep));
  set("race-taper", fmt(p.taper));
  let tip;
  if (days > 21) tip = "Plenty of time: keep building fitness. Start a taper about 7-10 days out.";
  else if (days > 10) tip = "Last solid training block. Plan your taper to start about a week before.";
  else if (days > 3) tip = "Taper time: keep some intensity, cut volume roughly in half.";
  else tip = "Rest, short openers, sleep and carbs.";
  set("race-tip", `${tip} Projection uses your 28-day average load (${p.avg_load}/day).`);
  box.classList.remove("hidden");
}

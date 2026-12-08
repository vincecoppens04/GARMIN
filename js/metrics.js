/** Pure calculations for the trend and race cards (no DOM). */
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };

/**
 * 7-day average of a daily value vs your own normal range from the 60 days before that week.
 * Normal range = mean +- 0.5 SD (0.5 SD is the smallest change considered meaningful),
 * never narrower than +- minHalfBand. With log=true the maths runs on ln(value) (lnRMSSD for HRV).
 */
export function baselineTrend(rowsNewestFirst, key, { log = false, minHalfBand = 0 } = {}) {
  const f = log ? Math.log : (v) => v;
  const back = log ? Math.exp : (v) => v;
  const days = (rowsNewestFirst || [])
    .filter((r) => r && r.date && Number(r[key]) > 0)
    .map((r) => ({ date: r.date, x: f(Number(r[key])) }));
  if (days.length < 21) return { available: false, days: days.length };

  const xs = days.map((d) => d.x);
  const week = xs.slice(0, 7);
  const base = xs.slice(7, 67);
  const avg = mean(week);
  const mu = mean(base);
  const half = Math.max(0.5 * sd(base), log ? 0 : minHalfBand);
  const lo = mu - half, hi = mu + half;
  const series = [];
  for (let i = Math.min(29, xs.length - 7); i >= 0; i--) {
    series.push({ date: days[i].date, value: back(mean(xs.slice(i, i + 7))) });
  }
  return {
    available: true,
    status: avg < lo ? "below" : avg > hi ? "above" : "within",
    avg: back(avg), low: back(lo), high: back(hi),
    cv: (sd(week) / mean(week)) * 100,
    series,
  };
}

/** HRV status on lnRMSSD (the scientific standard for HRV-guided training). */
export function hrvStatus(rowsNewestFirst) {
  const t = baselineTrend(rowsNewestFirst, "hrv_rmssd", { log: true });
  if (!t.available) return t;
  return {
    available: true, status: t.status,
    avg_ms: Math.round(t.avg), low_ms: Math.round(t.low), high_ms: Math.round(t.high),
    cv: Math.round(t.cv * 10) / 10,
    series: t.series.map((p) => ({ date: p.date, ms: p.value })),
  };
}

/** Resting HR trend: 7-day average vs normal (band at least +-1 bpm). "above" = elevated. */
export function rhrStatus(rowsNewestFirst) {
  const t = baselineTrend(rowsNewestFirst, "rhr", { minHalfBand: 1 });
  if (!t.available) return t;
  const r1 = (v) => Math.round(v * 10) / 10;
  return {
    available: true, status: t.status,
    avg: r1(t.avg), low: r1(t.low), high: r1(t.high),
    delta: r1(t.avg - (t.low + t.high) / 2),
    series: t.series,
  };
}

/** Form zone from form % of fitness (intervals.icu zones, unit-free). */
export function formZone(formPct) {
  if (formPct == null || !Number.isFinite(formPct)) return { key: "NO_DATA", label: "Building" };
  if (formPct > 20) return { key: "TRANSITION", label: "Transition (very fresh)" };
  if (formPct > 5) return { key: "FRESH", label: "Fresh" };
  if (formPct >= -10) return { key: "NEUTRAL", label: "Neutral" };
  if (formPct >= -30) return { key: "PRODUCTIVE", label: "Productive (tired)" };
  return { key: "HIGH_RISK", label: "High fatigue" };
}

/** Race-morning label: unlike training days, being fresh is the goal here. */
export function raceZone(formPct) {
  if (formPct == null || !Number.isFinite(formPct)) return { key: "NO_DATA", label: "Building" };
  if (formPct > 30) return { key: "TOO_FRESH", label: "Very fresh (maybe too much rest)" };
  if (formPct >= 5) return { key: "RACE_READY", label: "Race-ready" };
  if (formPct >= -10) return { key: "NEUTRAL", label: "Neutral (not fully fresh)" };
  return { key: "TIRED", label: "Tired" };
}

/**
 * Projects form on race morning from the fitness/fatigue series (oldest -> newest, last = today).
 * Two plans: keep training at your 28-day average daily load, or taper (half that load for the
 * final `taperDays` days). Form on race day = fitness - fatigue after the day before the race.
 */
export function projectRaceForm(series, daysToRace, { taperDays = 7 } = {}) {
  if (!Array.isArray(series) || !series.length || !(daysToRace >= 1)) return null;
  const last = series[series.length - 1];
  const recent = series.slice(-28);
  const avgLoad = recent.reduce((s, p) => s + (Number(p.load) || 0), 0) / recent.length;

  const simulate = (loadFor) => {
    let ctl = last.ctl, atl = last.atl;
    for (let d = 1; d < daysToRace; d++) {      // tomorrow .. the day before the race
      const load = loadFor(d);
      ctl += (load - ctl) / 42;
      atl += (load - atl) / 7;
    }
    const tsb = ctl - atl;
    const pct = ctl > 1 ? (tsb / ctl) * 100 : null;
    return { ctl: Math.round(ctl), tsb: Math.round(tsb), form_pct: pct == null ? null : Math.round(pct), zone: raceZone(pct) };
  };
  return {
    avg_load: Math.round(avgLoad),
    keep: simulate(() => avgLoad),
    taper: simulate((d) => (daysToRace - d <= taperDays ? avgLoad * 0.5 : avgLoad)),
  };
}

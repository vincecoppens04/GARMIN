import assert from "node:assert/strict";
import { hrvStatus } from "../js/metrics.js";

const rows = (vals) => vals.map((v, i) => ({ date: `2026-12-${String(30 - i).padStart(2, "0")}`, hrv_rmssd: v }));
const base = Array.from({ length: 60 }, (_, i) => 80 + ((i % 5) - 2) * 3); // steady ~80 ms with small noise

assert.equal(hrvStatus(rows([80, 82, 81])).available, false);
let s = hrvStatus(rows([80, 79, 82, 81, 78, 80, 83, ...base]));
assert.equal(s.status, "within"); assert.ok(s.low_ms < 80 && s.high_ms > 80);
s = hrvStatus(rows([60, 62, 61, 63, 59, 60, 64, ...base]));
assert.equal(s.status, "below");
s = hrvStatus(rows([100, 98, 102, 101, 99, 103, 100, ...base]));
assert.equal(s.status, "above");
assert.ok(s.series.length >= 20 && s.series.at(-1).ms > s.series[0].ms, "series runs oldest -> newest");
s = hrvStatus(rows([50, 110, 55, 105, 60, 100, 80, ...base]));
assert.ok(s.cv > 6, "large swings raise the CV");
assert.ok(hrvStatus(rows([80, 79, 82, 81, 78, 80, 83, ...base])).cv < 2, "a steady week has a low CV");
assert.equal(hrvStatus(rows([0, null, ...base.slice(0, 18)])).available, false);
console.log("metrics: all checks passed");

// ---- resting HR + race projection ----
import { rhrStatus, projectRaceForm, formZone, raceZone } from "../js/metrics.js";
const rrows = (vals) => vals.map((v, i) => ({ date: `2026-12-${String(30 - i).padStart(2, "0")}`, rhr: v }));
const rbase = Array.from({ length: 60 }, (_, i) => 46 + (i % 3) - 1);
assert.equal(rhrStatus(rrows([46, 47, 46, 45, 46, 47, 46, ...rbase])).status, "within");
let rs = rhrStatus(rrows([50, 51, 50, 49, 50, 51, 50, ...rbase]));
assert.equal(rs.status, "above"); assert.ok(rs.delta > 3);
assert.ok(rhrStatus(rrows(rbase)).high - rhrStatus(rrows(rbase)).low >= 2, "band never narrower than +-1 bpm");

const series = Array.from({ length: 60 }, (_, i) => ({ date: `d${i}`, load: i % 3 === 0 ? 0 : 120, ctl: 80, atl: 85 }));
const p = projectRaceForm(series, 14);
assert.ok(p.taper.tsb > p.keep.tsb, "tapering gives better form on race day");
assert.equal(projectRaceForm(series, 0), null);
assert.equal(formZone(10).key, "FRESH"); assert.equal(formZone(-40).key, "HIGH_RISK"); assert.equal(formZone(null).key, "NO_DATA");
assert.equal(raceZone(20).key, "RACE_READY"); assert.equal(raceZone(40).key, "TOO_FRESH"); assert.equal(raceZone(-20).key, "TIRED");
assert.ok(["RACE_READY", "TOO_FRESH"].includes(p.taper.zone.key));
console.log("metrics: rhr + race checks passed");

import assert from "node:assert/strict";
import {
  buildManualItem, isHardDay, sumMeals, carbTargetG, energyBalance, fuelAdvice, withPortion, nextPortion, mealTotals,
} from "../js/fuel.js";

// hard day rules
assert.equal(isHardDay(5, []), false);
assert.equal(isHardDay(12, []), true);
assert.equal(isHardDay(4, [{ workout_strain: 10.5 }]), true);
assert.equal(isHardDay(4, [{ duration_sec: 6000, workout_strain: 3 }]), true);
assert.equal(isHardDay(null, null), false);

// totals + targets
assert.deepEqual(sumMeals([{ kcal: 600.4, carbs_g: 100, protein_g: 20, fat_g: 10 }, { kcal: 100, carbs_g: 25 }]),
  { kcal: 700, carbs_g: 125, protein_g: 20, fat_g: 10 });
assert.equal(carbTargetG([{ carb_refuel_target_g: 148 }, { metrics_v2: { carb_refuel_target_g: 52 } }, {}]), 200);

// balance (null-safe)
assert.deepEqual(energyBalance(2000, 2741), { balance: -741, pct: 73 });
assert.deepEqual(energyBalance(2000, null), { balance: null, pct: null });

// advice
const a1 = fuelAdvice({ eatenKcal: 0, burnedKcal: 2700, carbsEaten: 0, carbTarget: 150, isToday: true });
assert.equal(a1.level, "info");
const a2 = fuelAdvice({ eatenKcal: 900, burnedKcal: 2700, carbsEaten: 60, carbTarget: 150, isToday: true, nowHour: 13 });
assert.equal(a2.level, "warn"); assert.match(a2.text, /90 g more/);
const a3 = fuelAdvice({ eatenKcal: 1600, burnedKcal: 2700, carbsEaten: 140, carbTarget: 150, isToday: true, nowHour: 13 });
assert.equal(a3.level, "ok");   // big gap at 13:00 is normal because burned is cumulative
const a4 = fuelAdvice({ eatenKcal: 1600, burnedKcal: 2700, carbsEaten: 140, carbTarget: 150, isToday: true, nowHour: 21 });
assert.equal(a4.level, "warn"); assert.match(a4.text, /1100 kcal/);
const a5 = fuelAdvice({ eatenKcal: 2500, burnedKcal: 2700, carbsEaten: 300, carbTarget: 150, isToday: false });
assert.equal(a5.level, "ok");

// portions: scaling is always relative to the ORIGINAL estimate (no compounding rounding drift)
let item = { name: "Pasta", kcal: 600, carbs_g: 100, protein_g: 20, fat_g: 10 };
item = withPortion(item, 1.5);
assert.equal(item.kcal, 900); assert.equal(item.carbs_g, 150);
item = withPortion(item, 0.5);
assert.equal(item.kcal, 300); assert.equal(item.base.kcal, 600);
item = withPortion(item, 1);
assert.equal(item.kcal, 600);
assert.equal(nextPortion(1), 1.5); assert.equal(nextPortion(2), 0.5); assert.equal(nextPortion(0.5), 1);
assert.equal(mealTotals([item, { kcal: 105, carbs_g: 27, protein_g: 1, fat_g: 0 }]).kcal, 705);

// manual entry
let m = buildManualItem({ name: "  Protein bar ", kcal: "220", carbs_g: "24,5", protein_g: "20", fat_g: "" });
assert.equal(m.item.name, "Protein bar"); assert.equal(m.item.kcal, 220); assert.equal(m.item.carbs_g, 24.5);
assert.equal(m.item.fat_g, 0); assert.equal(m.item.confidence, "manual");
assert.equal(buildManualItem({ kcal: "300" }).item.name, "Food");
for (const bad of [{ kcal: "" }, { kcal: "0" }, { kcal: "abc" }, { kcal: "3001" }, { kcal: "200", carbs_g: "-1" }, { kcal: "200", fat_g: "401" }]) {
  assert.ok(buildManualItem(bad).error, JSON.stringify(bad));
}

console.log("fuel.js: all checks passed");

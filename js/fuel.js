/**
 * Fuel: pure logic (no DOM) for the hard-day calorie comparison.
 * Deliberately rough: meals are estimates, so everything here is about the big picture.
 */

// A "hard day": any one of these.
export const HARD_DAY_STRAIN = 12;     // whole-day strain (0-21)
export const HARD_WORKOUT_STRAIN = 10; // a single workout's strain
export const LONG_WORKOUT_SEC = 5400;  // a workout of 90+ minutes

export const PORTIONS = [0.5, 1, 1.5, 2];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function isHardDay(dayStrain, activities = []) {
  if (num(dayStrain) >= HARD_DAY_STRAIN) return true;
  return (activities || []).some((a) =>
    num(a.workout_strain) >= HARD_WORKOUT_STRAIN || num(a.duration_sec) >= LONG_WORKOUT_SEC
  );
}

export function sumMeals(meals = []) {
  const t = { kcal: 0, carbs_g: 0, protein_g: 0, fat_g: 0 };
  for (const m of meals || []) {
    t.kcal += num(m.kcal);
    t.carbs_g += num(m.carbs_g);
    t.protein_g += num(m.protein_g);
    t.fat_g += num(m.fat_g);
  }
  return {
    kcal: Math.round(t.kcal),
    carbs_g: Math.round(t.carbs_g),
    protein_g: Math.round(t.protein_g),
    fat_g: Math.round(t.fat_g),
  };
}

export function carbTargetG(activities = []) {
  return Math.round((activities || []).reduce(
    (sum, a) => sum + num(a.carb_refuel_target_g ?? a.metrics_v2?.carb_refuel_target_g), 0));
}

/** burned may be null when Garmin energy data is missing. balance = eaten - burned. */
export function energyBalance(eatenKcal, burnedKcal) {
  if (burnedKcal == null || !Number.isFinite(Number(burnedKcal))) return { balance: null, pct: null };
  const burned = num(burnedKcal);
  return { balance: Math.round(num(eatenKcal) - burned), pct: burned > 0 ? Math.round((num(eatenKcal) / burned) * 100) : null };
}

/**
 * One short, honest sentence. `isToday` + `nowHour` matter because Garmin's "burned"
 * is cumulative: a big gap at noon is normal, a big gap at 21:00 is not.
 */
export function fuelAdvice({ eatenKcal, burnedKcal, carbsEaten, carbTarget, isToday, nowHour = 12 }) {
  if (eatenKcal <= 0) {
    return { level: "info", text: "Log what you eat to compare it with your workout." };
  }
  if (carbTarget > 0 && carbsEaten < 0.6 * carbTarget) {
    const missing = Math.round(carbTarget - carbsEaten);
    return { level: "warn", text: `Carbs are behind your refuel target: about ${missing} g more would cover today's workout.` };
  }
  const { balance } = energyBalance(eatenKcal, burnedKcal);
  const dayIsOver = !isToday || nowHour >= 19;
  if (balance != null && dayIsOver && balance <= -800) {
    return { level: "warn", text: `You ate about ${Math.abs(balance)} kcal less than you burned on a hard day. Expect slower recovery tomorrow.` };
  }
  return { level: "ok", text: "On track for a hard day." };
}

/** Re-scales one meal item. The first scaling stores the original estimate in `base`. */
export function withPortion(item, portion) {
  const base = item.base || {
    kcal: item.kcal, carbs_g: item.carbs_g, protein_g: item.protein_g, fat_g: item.fat_g,
  };
  const r1 = (v) => Math.round(num(v) * portion * 10) / 10;
  return {
    ...item,
    base,
    portion,
    kcal: r1(base.kcal),
    carbs_g: r1(base.carbs_g),
    protein_g: r1(base.protein_g),
    fat_g: r1(base.fat_g),
  };
}

export function nextPortion(current = 1) {
  const i = PORTIONS.indexOf(current);
  return PORTIONS[(i + 1) % PORTIONS.length];
}

export function mealTotals(items = []) {
  const t = sumMeals(items);
  return { kcal: t.kcal, carbs_g: t.carbs_g, protein_g: t.protein_g, fat_g: t.fat_g };
}

/**
 * Manual entry: one item from typed numbers. Returns { item } or { error }.
 * kcal is required (1-3000); macros are optional (0-400 g each); name defaults to "Food".
 */
export function buildManualItem({ name, kcal, carbs_g, protein_g, fat_g }) {
  const parse = (v) => (v === "" || v == null ? 0 : Number(String(v).replace(",", ".")));
  const k = parse(kcal);
  if (!Number.isFinite(k) || k < 1 || k > 3000) return { error: "Enter calories between 1 and 3000." };
  const macros = { carbs_g: parse(carbs_g), protein_g: parse(protein_g), fat_g: parse(fat_g) };
  for (const v of Object.values(macros)) {
    if (!Number.isFinite(v) || v < 0 || v > 400) return { error: "Macros must be between 0 and 400 g." };
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  return {
    item: {
      name: String(name || "").trim().slice(0, 80) || "Food",
      quantity_text: "entered manually",
      kcal: Math.round(k),
      carbs_g: r1(macros.carbs_g), protein_g: r1(macros.protein_g), fat_g: r1(macros.fat_g),
      confidence: "manual",
    },
  };
}

/**
 * Fuel tab (optional, paused by default): log what you ate in plain words, get a rough
 * estimate from the built-in food list, compare with what Garmin says you burned.
 */
import { state, getCurrentRecord, saveSettings as persistSettings } from '../state.js';
import { insertMeal, fetchMeals, updateMeal, deleteMealRow, fetchActivitiesForDate, parseMealRemote } from '../api.js';
import { parseMeal, sanitizeRemoteItems } from '../food/foodParser.js';
import { escapeHtml, LOCALE } from '../utils.js';
import {
  buildManualItem, isHardDay, sumMeals, carbTargetG, energyBalance, fuelAdvice, withPortion, nextPortion, mealTotals,
} from '../fuel.js';

const view = { date: null, meals: [], activities: [], busy: false, loadId: 0 };
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString(LOCALE);
const localDate = () => new Date().toLocaleDateString('en-CA');

export const isFuelEnabled = () => !!(state.settings && state.settings.fuel_tab_enabled);

/** Show/hide the nav button and sync the Settings checkbox. */
export function applyFuelTabVisibility() {
  const enabled = isFuelEnabled();
  const nav = $("nav-fuel");
  if (nav) { nav.classList.toggle("hidden", !enabled); nav.classList.toggle("flex", enabled); }
  const box = $("setting-fuel-tab");
  if (box) box.checked = enabled;
  if (!enabled && state.currentTab === "fuel" && typeof window.__switchTab === "function") window.__switchTab("today");
}

export function toggleFuelTab(enabled) {
  persistSettings({ fuel_tab_enabled: !!enabled });
  applyFuelTabVisibility();
  if (enabled) renderFuelTab(getCurrentRecord());
}

function setMessage(text, kind = "info") {
  const el = $("fuel-message");
  if (!el) return;
  if (!text) { el.classList.add("hidden"); el.textContent = ""; return; }
  el.textContent = text;
  el.className = "p-2.5 rounded-xl text-[11px] leading-snug border " + (
    kind === "error" ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
      : kind === "warn" ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
        : "bg-augur-cardInner border-augur-border text-zinc-300");
}

function energyFor(row) {
  const e = row && row.metrics_v2 && row.metrics_v2.energy;
  return e && e.kcal_total != null ? e : null;
}

function renderSummary(row) {
  const eaten = sumMeals(view.meals);
  const energy = energyFor(row);
  const burned = energy ? energy.kcal_total : null;
  const target = carbTargetG(view.activities);
  const isToday = view.date === localDate();
  const { balance } = energyBalance(eaten.kcal, burned);
  const hard = isHardDay(row && row.day_strain, view.activities);

  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  set("fuel-eaten", fmt(eaten.kcal));
  set("fuel-burned", burned != null ? fmt(burned) : "--");
  set("fuel-burned-label", isToday && energy && energy.is_partial_day ? "Burned so far" : "Burned");
  set("fuel-balance", balance == null ? "--" : (balance > 0 ? "+" : "") + fmt(balance));
  set("fuel-carbs", `${fmt(eaten.carbs_g)} g` + (target > 0 ? ` / ${fmt(target)} g` : ""));
  set("fuel-protein", `${fmt(eaten.protein_g)} g`);
  set("fuel-fat", `${fmt(eaten.fat_g)} g`);
  const bar = $("fuel-carb-bar");
  if (bar) bar.style.width = target > 0 ? `${Math.min(100, Math.round((eaten.carbs_g / target) * 100))}%` : "0%";
  const wrap = $("fuel-carb-bar-wrap");
  if (wrap) wrap.classList.toggle("hidden", !(target > 0));

  const badge = $("fuel-day-badge");
  if (badge) {
    badge.textContent = hard ? "Hard day" : "Easy day";
    badge.className = "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border " + (
      hard ? "bg-amber-400/10 text-amber-300 border-amber-400/30" : "bg-zinc-800 text-zinc-400 border-zinc-700");
  }
  const advice = fuelAdvice({
    eatenKcal: eaten.kcal, burnedKcal: burned, carbsEaten: eaten.carbs_g, carbTarget: target,
    isToday, nowHour: new Date().getHours(),
  });
  // keep an error/warning the user is looking at; otherwise show the advice line
  if (!view.sticky) setMessage(advice.text, advice.level === "warn" ? "warn" : "info");
}

function renderMeals() {
  const list = $("fuel-meals");
  if (!list) return;
  if (!view.meals.length) {
    list.innerHTML = '<div class="text-[11px] text-zinc-500 text-center py-3">Nothing logged for this day.</div>';
    return;
  }
  list.innerHTML = view.meals.map((meal) => {
    const time = meal.logged_at
      ? new Date(meal.logged_at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
    const items = (meal.items || []).map((it, idx) => {
      const portion = it.portion || 1;
      const tag = portion === 1 ? '' : ` <span class="text-augur-cyan">x${portion}</span>`;
      const unknown = it.confidence === 'unknown';
      const low = it.confidence === 'low' ? ' <span class="text-amber-400" title="Rough guess">~</span>' : '';
      const kcalText = unknown ? '<span class="text-amber-400">tap to add</span>' : `${fmt(it.kcal)} kcal`;
      return `<button data-action="cyclePortion" data-args='["${escapeHtml(meal.id)}", ${idx}]'
          class="w-full flex items-center justify-between py-1.5 text-left active:opacity-70">
          <span class="text-[11px] text-zinc-200">${escapeHtml(it.name)}${tag}${low}
            <span class="block text-[9px] text-zinc-500">${escapeHtml(it.quantity_text || '')}</span></span>
          <span class="text-[11px] font-mono text-zinc-300">${kcalText}</span>
        </button>`;
    }).join('');
    return `<div class="p-3 rounded-2xl bg-augur-cardInner border border-augur-border">
        <div class="flex items-center justify-between mb-1">
          <span class="text-[9px] font-mono uppercase tracking-wider text-zinc-500">${escapeHtml(time)} &middot; ${fmt(meal.kcal)} kcal &middot; ${fmt(meal.carbs_g)}g C</span>
          <button data-action="deleteMeal" data-args='["${escapeHtml(meal.id)}"]' class="text-[10px] text-zinc-500 hover:text-rose-400 px-1">Remove</button>
        </div>
        <div class="divide-y divide-augur-border/40">${items}</div>
        <div class="text-[9px] text-zinc-600 mt-1">Tap an item to change its portion (x0.5 / x1 / x1.5 / x2)</div>
      </div>`;
  }).join('');
}

function render(row) {
  const label = $("fuel-date-label");
  if (label && view.date) {
    label.textContent = new Date(view.date + 'T12:00:00')
      .toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  renderSummary(row);
  renderMeals();
}

/** Called whenever the selected day changes (and from Settings when switched on). */
export async function renderFuelTab(row) {
  if (!isFuelEnabled() || !row || !row.date) return;
  const mine = ++view.loadId;
  view.date = row.date;
  view.sticky = false;
  render(row);
  try {
    const [meals, activities] = await Promise.all([fetchMeals(row.date), fetchActivitiesForDate(row.date)]);
    if (mine !== view.loadId) return; // user moved to another day meanwhile
    view.meals = meals;
    view.activities = activities;
  } catch (err) {
    console.warn("Fuel load failed:", err);
    view.meals = []; view.activities = [];
    view.sticky = true;
    setMessage("Could not load meals. Run supabase_migration_v4.sql in Supabase if you have not yet.", "error");
  }
  render(row);
}

/**
 * Gemini first (understands anything you type); if the server is unreachable, not set up,
 * or errors, fall back to the built-in offline food list so logging never blocks.
 * A 422 means "that text is not a usable meal": shown as is, no fallback.
 */
async function estimate(text) {
  try {
    const remote = await parseMealRemote(text);
    const items = sanitizeRemoteItems(remote && remote.items);
    if (items.length) return { items, unknown: 0, note: null };
  } catch (err) {
    if (err && err.status === 422) return { items: [], unknown: 0, error: err.message };
    console.warn("Gemini estimate unavailable, using offline list:", err && err.message);
  }
  const local = parseMeal(text);
  return { ...local, note: local.error ? null : "Used the offline food list (AI estimate unavailable)." };
}

export async function submitMeal() {
  if (view.busy) return;
  const input = $("fuel-input");
  const btn = $("btn-log-meal");
  const text = (input ? input.value : "").trim();
  if (!text) { view.sticky = true; setMessage("Describe what you ate first, e.g. 'a plate of spaghetti and a banana'.", "warn"); return; }

  view.busy = true;
  if (btn) { btn.disabled = true; btn.textContent = "Estimating..."; }
  try {
    const parsed = await estimate(text);
    if (parsed.error) { view.sticky = true; setMessage(parsed.error, "warn"); return; }
    const meal = await insertMeal({
      date: view.date || localDate(),
      source_text: text.slice(0, 500),
      items: parsed.items,
      ...mealTotals(parsed.items),
    });
    view.meals.push(meal);
    if (input) input.value = "";
    view.sticky = parsed.unknown > 0 || !!parsed.note;
    render(getCurrentRecord());
    if (parsed.unknown > 0) setMessage(`${parsed.unknown} item(s) not recognised. Tap them to enter your own kcal.`, "warn");
    else if (parsed.note) setMessage(parsed.note, "info");
  } catch (err) {
    console.warn("Meal save failed:", err);
    view.sticky = true;
    setMessage("Could not save the meal. Run supabase_migration_v4.sql if you have not yet.", "error");
  } finally {
    view.busy = false;
    if (btn) { btn.disabled = false; btn.textContent = "Log meal"; }
  }
}

async function saveMealChange(meal, before) {
  try {
    await updateMeal(meal.id, {
      items: meal.items, kcal: meal.kcal, carbs_g: meal.carbs_g, protein_g: meal.protein_g, fat_g: meal.fat_g,
    });
  } catch (err) {
    console.warn("Meal update failed:", err);
    Object.assign(meal, before);
    view.sticky = true;
    render(getCurrentRecord());
    setMessage("Could not save that change.", "error");
  }
}

export async function cyclePortion(mealId, index) {
  const meal = view.meals.find((m) => m.id === mealId);
  if (!meal || !meal.items || !meal.items[index]) return;
  const before = JSON.parse(JSON.stringify(meal));
  const item = meal.items[index];

  if (item.confidence === 'unknown' || (item.confidence === 'manual' && !item.kcal)) {
    const answer = window.prompt(`Calories for "${item.name}" (kcal)?`, item.kcal ? String(item.kcal) : "");
    if (answer === null) return;
    const kcal = Number(String(answer).replace(",", "."));
    if (!Number.isFinite(kcal) || kcal < 0 || kcal > 3000) return;
    meal.items[index] = { ...item, kcal: Math.round(kcal), confidence: 'manual', quantity_text: 'your own number' };
  } else {
    meal.items[index] = withPortion(item, nextPortion(item.portion || 1));
  }
  Object.assign(meal, mealTotals(meal.items));
  view.sticky = false;
  render(getCurrentRecord());
  await saveMealChange(meal, before);
}

export async function deleteMeal(mealId) {
  const meal = view.meals.find((m) => m.id === mealId);
  if (!meal || !window.confirm("Remove this meal?")) return;
  const previous = view.meals.slice();
  view.meals = view.meals.filter((m) => m.id !== mealId);
  view.sticky = false;
  render(getCurrentRecord());
  try {
    await deleteMealRow(mealId);
  } catch (err) {
    console.warn("Delete failed:", err);
    view.meals = previous;
    view.sticky = true;
    render(getCurrentRecord());
    setMessage("Could not remove that meal.", "error");
  }
}

// ---------------------------------------------------------------------------
// Manual entry (no AI): type calories (and optionally macros) yourself.
// ---------------------------------------------------------------------------
export function setFuelMode(mode) {
  const manual = mode === "manual";
  const show = (id, on) => { const el = $(id); if (el) el.classList.toggle("hidden", !on); };
  show("fuel-describe-panel", !manual);
  show("fuel-manual-panel", manual);
  const on = "flex-1 px-2.5 py-1.5 rounded-lg bg-augur-green text-black font-bold transition-all";
  const off = "flex-1 px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-white transition-all";
  const d = $("fuel-mode-describe"); if (d) d.className = manual ? off : on;
  const m = $("fuel-mode-manual"); if (m) m.className = manual ? on : off;
}

export async function submitManualMeal() {
  if (view.busy) return;
  const val = (id) => { const el = $(id); return el ? el.value : ""; };
  const built = buildManualItem({
    name: val("fuel-manual-name"), kcal: val("fuel-manual-kcal"),
    carbs_g: val("fuel-manual-carbs"), protein_g: val("fuel-manual-protein"), fat_g: val("fuel-manual-fat"),
  });
  if (built.error) { view.sticky = true; setMessage(built.error, "warn"); return; }

  view.busy = true;
  const btn = $("btn-log-manual");
  if (btn) { btn.disabled = true; btn.textContent = "Saving..."; }
  try {
    const items = [built.item];
    const meal = await insertMeal({
      date: view.date || localDate(),
      source_text: `manual: ${built.item.name}`.slice(0, 500),
      items,
      ...mealTotals(items),
    });
    view.meals.push(meal);
    ["fuel-manual-name", "fuel-manual-kcal", "fuel-manual-carbs", "fuel-manual-protein", "fuel-manual-fat"]
      .forEach((id) => { const el = $(id); if (el) el.value = ""; });
    view.sticky = false;
    render(getCurrentRecord());
  } catch (err) {
    console.warn("Manual meal save failed:", err);
    view.sticky = true;
    setMessage("Could not save the meal. Run supabase_migration_v4.sql if you have not yet.", "error");
  } finally {
    view.busy = false;
    if (btn) { btn.disabled = false; btn.textContent = "Add food"; }
  }
}

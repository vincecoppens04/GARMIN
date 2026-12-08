/**
 * AUGUR Sports Science & Recovery Intelligence
 * Main Application Orchestrator (ES Module)
 */

import { state, loadSettings, DEFAULT_BASELINES } from './state.js';
import { supabaseClient, getSupabaseClient, fetchTelemetryFromCloud, readCachedTelemetry, triggerCloudSync } from './api.js';
import { registerActions, initEventDelegation } from './events.js';
import { renderTodayTab } from './tabs/todayTab.js';
import { renderSleepTab, updateSleepSimulator } from './tabs/sleepTab.js';
import { renderStrainTab } from './tabs/strainTab.js';
import { renderTrendsTab } from './tabs/trendsTab.js';
import { renderHrvStatus, renderRhrStatus, renderTrainingLoad } from './components/trendCards.js';
import { renderAnalyticsTab, setGlobalTimeRange } from './tabs/analyticsTab.js';
import {
  openSettingsModal,
  closeSettingsModal,
  saveSettings,
  applySettings,
  triggerTestNotification,
  subscribeOneSignal,
  handleSignOut,
  updatePushStatusUI
} from './modals/settingsModal.js';
import {
  openHabitModal,
  closeHabitModal,
  saveHabitLog,
  checkHabitBannerStatus,
  refreshLoggedHabits
} from './modals/habitModal.js';
import { openVitalsModal, closeVitalsModal } from './components/vitalsCards.js';
import { showExplanation, closeExplanation } from './components/explanations.js';
import { renderFuelTab, applyFuelTabVisibility, toggleFuelTab, submitMeal, submitManualMeal, setFuelMode, cyclePortion, deleteMeal } from './tabs/fuelTab.js';
import { LOCALE } from './utils.js';

// =================================================================
// OVERLAY & AUTH HELPERS
// =================================================================
export function showLoadingOverlay(msg) {
  const loading = document.getElementById("app-loading-overlay");
  const statusText = document.getElementById("loading-status-text");
  if (statusText && msg) statusText.innerText = msg;
  if (loading) {
    loading.classList.remove("hidden");
    loading.style.opacity = "1";
    loading.style.pointerEvents = "auto";
  }
}

export function hideLoadingOverlay() {
  const loading = document.getElementById("app-loading-overlay");
  if (loading && !loading.classList.contains("hidden")) {
    loading.style.opacity = "0";
    loading.style.pointerEvents = "none";
    setTimeout(() => {
      loading.classList.add("hidden");
    }, 500);
  }
}

function linkPushToUser(userId) {
  // Lets the backend target this user's device(s) only (external_id alias).
  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function (OneSignal) {
    try {
      if (userId) await OneSignal.login(userId);
      else await OneSignal.logout();
    } catch (err) {
      console.warn("OneSignal user link failed:", err);
    }
  });
}

export function onAuthenticated(user) {
  state.user = user;
  if (user && user.id) linkPushToUser(user.id);
  applyFuelTabVisibility();
  const overlay = document.getElementById("auth-overlay");
  const app = document.getElementById("app");
  if (overlay) overlay.classList.add("hidden");
  if (app) app.classList.remove("hidden");

  showLoadingOverlay("Synchronizing physiological telemetry...");

  const emailEl = document.getElementById("settings-account-email");
  if (emailEl && user && user.email) {
    emailEl.innerText = user.email;
  }

  loadTelemetry();
}

export function showLoginOverlay() {
  state.user = null;
  // Personal telemetry cached for offline use must not outlive the session.
  try { if (window.caches) caches.delete("augur-data-v1"); } catch (e) { /* ignore */ }
  try { if (window.OneSignalDeferred) window.OneSignalDeferred.push((OS) => OS.logout().catch(() => {})); } catch (e) { /* ignore */ }
  hideLoadingOverlay();
  const overlay = document.getElementById("auth-overlay");
  const app = document.getElementById("app");
  if (overlay) overlay.classList.remove("hidden");
  if (app) app.classList.add("hidden");
}

export async function handleLogin(e) {
  if (e) e.preventDefault();
  const email = document.getElementById("login-email")?.value.trim();
  const password = document.getElementById("login-password")?.value;
  const errEl = document.getElementById("login-error");
  const btn = document.getElementById("btn-login");

  if (errEl) errEl.classList.add("hidden");
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Authenticating...";
  }

  try {
    if (!supabaseClient) throw new Error("Supabase auth engine not initialized");
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (data && data.user) {
      onAuthenticated(data.user);
    }
  } catch (err) {
    if (errEl) {
      errEl.innerText = err.message || "Invalid authentication credentials";
      errEl.classList.remove("hidden");
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = "Sign In";
    }
  }
}

export async function initAuth() {
  loadSettings();

  const client = getSupabaseClient ? getSupabaseClient() : null;
  if (!client) {
    console.warn("Supabase client not loaded; authentication unavailable");
    showLoginOverlay();
    return;
  }

  try {
    const { data: { session } } = await client.auth.getSession();
    if (session && session.user) {
      onAuthenticated(session.user);
    } else {
      showLoginOverlay();
    }
  } catch (err) {
    console.warn("Session retrieval exception:", err);
    showLoginOverlay();
  }

  try {
    client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        showLoginOverlay();
      } else if (event === "SIGNED_IN" && session && session.user) {
        onAuthenticated(session.user);
      }
    });
  } catch (e) {
    console.warn("Auth state change listener warning:", e);
  }
}

// =================================================================
// DATE NAVIGATION & TELEMETRY INGESTION
// =================================================================
export function updateDateSwitcherUI() {
  const prevBtn = document.getElementById("btn-date-prev");
  const nextBtn = document.getElementById("btn-date-next");
  const dateLabel = document.getElementById("date-label");

  if (!state.allDailyRecords || state.allDailyRecords.length <= 1) {
    if (prevBtn) {
      prevBtn.disabled = true;
      prevBtn.classList.add("opacity-30", "cursor-not-allowed", "text-zinc-600");
      prevBtn.classList.remove("hover:bg-zinc-800", "text-zinc-400", "hover:text-white");
    }
    if (nextBtn) {
      nextBtn.disabled = true;
      nextBtn.classList.add("opacity-30", "cursor-not-allowed", "text-zinc-600");
      nextBtn.classList.remove("hover:bg-zinc-800", "text-zinc-400", "hover:text-white");
    }
  } else {
    if (nextBtn) {
      const isAtLatest = (state.currentDateIndex <= 0);
      nextBtn.disabled = isAtLatest;
      if (isAtLatest) {
        nextBtn.classList.add("opacity-30", "cursor-not-allowed", "text-zinc-600");
        nextBtn.classList.remove("hover:bg-zinc-800", "text-zinc-400", "hover:text-white");
      } else {
        nextBtn.classList.remove("opacity-30", "cursor-not-allowed", "text-zinc-600");
        nextBtn.classList.add("hover:bg-zinc-800", "text-zinc-400", "hover:text-white");
      }
    }

    if (prevBtn) {
      const isAtOldest = (state.currentDateIndex >= state.allDailyRecords.length - 1);
      prevBtn.disabled = isAtOldest;
      if (isAtOldest) {
        prevBtn.classList.add("opacity-30", "cursor-not-allowed", "text-zinc-600");
        prevBtn.classList.remove("hover:bg-zinc-800", "text-zinc-400", "hover:text-white");
      } else {
        prevBtn.classList.remove("opacity-30", "cursor-not-allowed", "text-zinc-600");
        prevBtn.classList.add("hover:bg-zinc-800", "text-zinc-400", "hover:text-white");
      }
    }
  }

  if (dateLabel) {
    const rec = state.allDailyRecords[state.currentDateIndex];
    const todayStr = new Date().toLocaleDateString('en-CA');
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yesterdayStr = y.toLocaleDateString('en-CA');
    if (rec && rec.date === todayStr) {
      dateLabel.innerText = "TODAY";
    } else if (rec && rec.date === yesterdayStr) {
      dateLabel.innerText = "YESTERDAY";
    } else if (rec && rec.date) {
      const parts = rec.date.split("-");
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      dateLabel.innerText = isNaN(d) ? rec.date : d.toLocaleDateString(LOCALE, { month: 'short', day: 'numeric' }).toUpperCase();
    } else {
      dateLabel.innerText = `DAY -${state.currentDateIndex}`;
    }
  }
}

export function navigateDay(delta) {
  if (!state.allDailyRecords || state.allDailyRecords.length === 0) return;
  const newOffset = state.currentDateIndex + delta;
  if (newOffset < 0 || newOffset >= state.allDailyRecords.length) return;
  state.currentDateIndex = newOffset;

  const rec = state.allDailyRecords[state.currentDateIndex];
  const fullRec = {
    ...rec,
    history_records: state.allDailyRecords,
    user_baselines: state.allDailyRecords[0]?.user_baselines,
    habit_correlations: state.allDailyRecords[0]?.habit_correlations,
  };
  populateUI(fullRec);
}

function refreshTrendCards(row = state.cachedTelemetry) {
  if (!row) return;
  const history = state.allDailyRecords.slice(state.currentDateIndex);
  renderHrvStatus(history);
  renderRhrStatus(history);
  renderTrainingLoad(row.training_load || (state.allDailyRecords[0] && state.allDailyRecords[0].training_load));
}

export function populateUI(row) {
  if (!row) return;
  state.cachedTelemetry = row;

  updateDateSwitcherUI();

  // Tab 1: Today
  renderTodayTab(row);

  // Tab 2: Sleep & Health
  renderSleepTab(row);

  // Tab 3: Activities & Strain
  renderStrainTab(row);

  // Tab 4: Trends & Insights
  renderTrendsTab(row);

  // Tab 5: Analytics
  renderAnalyticsTab(row);

  // HRV status (history up to the selected day) and fitness/fatigue/form (latest)
  refreshTrendCards(row);

  // System Diagnostics Readout in settings modal
  const hrv = row.hrv_rmssd != null ? Math.round(row.hrv_rmssd) : 94;
  const rhr = row.rhr != null ? Math.round(row.rhr) : 45;
  const diagHrv = document.getElementById("diag-hrv-base");
  const diagRhr = document.getElementById("diag-rhr-base");
  const diagVo2 = document.getElementById("diag-vo2-base");
  if (diagHrv) diagHrv.innerText = `${hrv} ms (±13.2)`;
  if (diagRhr) diagRhr.innerText = `${rhr} bpm (±2.0)`;
  if (diagVo2) diagVo2.innerText = (row.user_baselines && row.user_baselines.vo2_max) ? `${row.user_baselines.vo2_max} ml/kg/min` : `${DEFAULT_BASELINES.vo2_max} ml/kg/min`;

  const settingsHrv = document.getElementById("settings-hrv-base");
  const settingsRhr = document.getElementById("settings-rhr-base");
  const settingsVo2 = document.getElementById("settings-vo2-base");
  if (settingsHrv) settingsHrv.innerText = `${hrv} ms (±11)`;
  if (settingsRhr) settingsRhr.innerText = `${rhr} bpm (±3)`;
  if (settingsVo2) settingsVo2.innerText = (row.user_baselines && row.user_baselines.vo2_max) ? `${row.user_baselines.vo2_max} ml/kg/min` : `${DEFAULT_BASELINES.vo2_max} ml/kg/min`;

  checkHabitBannerStatus(row.date);
  refreshLoggedHabits(row.date);
  renderFuelTab(row);
  applySettings();
  applyFuelTabVisibility();

  const syncEl = document.getElementById("last-sync-time");
  if (syncEl) syncEl.innerText = "SYNCED";
}

// Visible, dismissible notice (a blank app with no explanation is the worst failure mode).
export function showNotice(msg, { retry = false, kind = "error" } = {}) {
  let el = document.getElementById("augur-notice");
  if (!el) {
    el = document.createElement("div");
    el.id = "augur-notice";
    el.setAttribute("role", "status");
    el.style.cssText = "position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 8px);z-index:90;padding:10px 12px;border-radius:14px;font:600 12px -apple-system,sans-serif;display:flex;gap:10px;align-items:center;justify-content:space-between;";
    document.body.appendChild(el);
  }
  const error = kind === "error";
  el.style.background = error ? "rgba(255,59,48,0.16)" : "rgba(255,184,0,0.16)";
  el.style.border = `1px solid ${error ? "rgba(255,59,48,0.5)" : "rgba(255,184,0,0.5)"}`;
  el.style.color = error ? "#FF8A80" : "#FFD166";
  el.textContent = "";
  const span = document.createElement("span");
  span.textContent = msg;
  el.appendChild(span);
  const mk = (label, fn) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "background:transparent;border:0;color:inherit;font:inherit;text-decoration:underline;padding:4px;";
    b.onclick = fn;
    el.appendChild(b);
  };
  if (retry) mk("Retry", () => { clearNotice(); showLoadingOverlay("Retrying..."); loadTelemetry(); });
  mk("Dismiss", clearNotice);
}

export function clearNotice() {
  const el = document.getElementById("augur-notice");
  if (el) el.remove();
}

function applyTelemetry(row) {
  if (row.history_records && Array.isArray(row.history_records) && row.history_records.length > 0) {
    state.allDailyRecords = row.history_records;
    state.allDailyRecords[0] = { ...row, ...state.allDailyRecords[0] };
  } else {
    state.allDailyRecords = [row];
  }
  state.currentDateIndex = 0;
  populateUI(state.allDailyRecords[0]);
}

function setSyncLabel(text) {
  const el = document.getElementById("last-sync-time");
  if (el) el.innerText = text;
}

export async function loadTelemetry() {
  clearNotice();

  // 1. Instant first paint from the last stored copy (if any), clearly marked as updating.
  const cached = await readCachedTelemetry();
  if (cached) {
    applyTelemetry(cached);
    hideLoadingOverlay();
    setSyncLabel("UPDATING...");
  }

  // 2. Fresh data from the server. This waits for a cold server instead of giving up after a
  //    few seconds, so the 08:00 data shows up as soon as it arrives.
  try {
    const row = await fetchTelemetryFromCloud();
    if (row && (row.recovery_score != null || row.recovery != null)) {
      applyTelemetry(row);
      hideLoadingOverlay();
      if (row._from_cache) {
        showNotice("Offline: showing data from your last sync.", { kind: "warn", retry: true });
        setSyncLabel("OFFLINE");
      } else {
        clearNotice();
      }
      return;
    }
  } catch (err) {
    console.warn("Modal read error, checking Supabase:", err);
  }

  if (cached) {
    // Keep the stored copy on screen rather than replacing it with a thinner fallback.
    showNotice("Couldn't reach the AUGUR server: showing data from your last sync.", { kind: "warn", retry: true });
    setSyncLabel("OFFLINE");
    return;
  }

  const statusText = document.getElementById("loading-status-text");
  if (statusText) statusText.innerText = "Querying encrypted database...";

  let loaded = false;
  if (supabaseClient) {
    try {
      const { data, error } = await supabaseClient
        .from("daily_summaries")
        .select("*")
        .order("date", { ascending: false })
        .limit(90);
      if (error) throw error;

      if (data && data.length > 0) {
        state.allDailyRecords = data;
        state.currentDateIndex = 0;
        const fullRec = { ...data[0], history_records: data };
        populateUI(fullRec);
        loaded = true;
        showNotice("Limited data: the AUGUR server could not be reached. Baselines, activities and habit insights may be missing.", { retry: true, kind: "warn" });
      }
    } catch (err) {
      console.error("Supabase load error:", err);
    }
  }
  if (!loaded) {
    showNotice("Couldn't load your data. Check your connection.", { retry: true });
  }
  hideLoadingOverlay();
}

export async function triggerModalSync() {
  const btn = document.getElementById("btn-sync-telemetry");
  const btnText = document.getElementById("sync-button-text");
  const spinner = document.getElementById("sync-spinner");
  const pulse = document.getElementById("sync-pulse");

  try {
    if (btn) btn.disabled = true;
    if (spinner) spinner.classList.add("animate-spin");
    if (pulse) pulse.className = "w-1.5 h-1.5 rounded-full bg-augur-cyan animate-ping";
    if (btnText) btnText.innerText = "Syncing with Garmin Cloud...";

    const result = await triggerCloudSync();

    if (result && result.history_records && Array.isArray(result.history_records) && result.history_records.length > 0) {
      state.allDailyRecords = result.history_records;
      state.allDailyRecords[0] = { ...result, ...state.allDailyRecords[0] };
    } else if (result) {
      state.allDailyRecords = [result];
    }
    state.currentDateIndex = 0;
    populateUI(state.allDailyRecords[0]);
    applySettings();

    if (btnText) btnText.innerText = "✓ Telemetry Updated";
    if (pulse) pulse.className = "w-1.5 h-1.5 rounded-full bg-augur-green";
    setTimeout(() => {
      if (btnText) btnText.innerText = "Sync Telemetry";
      if (spinner) spinner.classList.remove("animate-spin");
      if (btn) btn.disabled = false;
    }, 2500);
  } catch (e) {
    console.error("Sync error:", e);
    if (btnText) btnText.innerText = "Sync Error (Retry)";
    if (spinner) spinner.classList.remove("animate-spin");
    if (btn) btn.disabled = false;
    setTimeout(() => {
      if (btnText) btnText.innerText = "Sync Telemetry";
    }, 3000);
  }
}

// =================================================================
// 5-TAB NAVIGATION SYSTEM
// =================================================================
export function switchTab(tabName) {
  const tabs = ['today', 'sleep', 'strain', 'trends', 'analytics', 'fuel'];
  // The Fuel tab is optional: if it is switched off, never land on it
  if (tabName === 'fuel' && !(state.settings && state.settings.fuel_tab_enabled)) tabName = 'today';
  state.currentTab = tabName;
  tabs.forEach(t => {
    const section = document.getElementById(`tab-${t}`);
    const btn = document.getElementById(`nav-${t}`);
    const isCurrent = t === tabName;
    if (section) section.classList.toggle("hidden", !isCurrent);
    if (btn) {
      if (isCurrent) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    }
  });
  if (tabName === 'trends' || tabName === 'analytics') {
    setGlobalTimeRange(state.currentRangeDays || 30);
  }
}

// =================================================================
// EVENT BINDINGS (data-action attributes in index.html / rendered markup)
// =================================================================
registerActions({
  switchTab,
  navigateDay,
  triggerModalSync,
  openSettingsModal,
  closeSettingsModal,
  saveSettings,
  triggerTestNotification,
  subscribeOneSignal,
  handleSignOut,
  openHabitModal,
  closeHabitModal,
  saveHabitLog,
  openVitalsModal,
  closeVitalsModal,
  showExplanation,
  closeExplanationModal: closeExplanation,
  setGlobalTimeRange,
  updateSleepSimulator,
  handleLogin,
  toggleFuelTab,
  submitMeal,
  submitManualMeal,
  setFuelMode,
  cyclePortion,
  deleteMeal,
});
initEventDelegation();

// The only two globals left: other modules call showNotice, and the OneSignal bootstrap
// script in index.html calls updatePushStatusUI.
window.showNotice = showNotice;
window.__switchTab = switchTab;
window.__refreshTrendCards = () => refreshTrendCards(); // after Settings changes (race date) // used by fuelTab.js when the tab is switched off while open
window.updatePushStatusUI = updatePushStatusUI;

// Register the offline-cache worker explicitly. It is the same script and scope OneSignal
// uses (/OneSignalSDKWorker.js at "/"), so both resolve to one registration.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/OneSignalSDKWorker.js", { scope: "/" })
      .catch((err) => console.warn("Service worker registration failed:", err));
  });
}

// Initialize on DOM ready or immediately if DOM is already parsed
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAuth);
  } else {
    initAuth();
  }
}

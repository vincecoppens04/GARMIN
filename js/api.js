/**
 * AUGUR API & Authentication Client
 * Handles communication with Supabase and Modal.com serverless functions.
 */

import { state } from "./state.js";

export const SUPABASE_URL = "https://txtbsurmejrwtiapjmni.supabase.co";
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR4dGJzdXJtZWpyd3RpYXBqbW5pIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNjM1NjYsImV4cCI6MjEwMzkzOTU2Nn0.g_4RbFZmfUPcXXdazzeHtPKvisfBwwsPf15x-gYhVU8";

export const MODAL_READ_URL = "https://vincecoppens04--augur-backend-get-telemetry.modal.run";
export const MODAL_SYNC_URL = "https://vincecoppens04--augur-backend-sync-now.modal.run";
export const MODAL_HABITS_URL = "https://vincecoppens04--augur-backend-log-habits.modal.run";
export const MODAL_TEST_NOTIF_URL = "https://vincecoppens04--augur-backend-send-test-notification.modal.run";
export const MODAL_SETTINGS_URL = "https://vincecoppens04--augur-backend-save-settings.modal.run";

export const supabaseClient = (typeof window !== "undefined" && window.supabase)
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

export function getSupabaseClient() {
  return supabaseClient || (typeof window !== "undefined" && window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null);
}

export async function signOutUser() {
  if (supabaseClient) {
    await supabaseClient.auth.signOut();
  }
  state.user = null;
}

// Returns headers carrying the signed-in user's Supabase access token.
// The Modal backend verifies it (X-Augur-Token) before serving or writing anything.
export async function authHeaders(extra = {}) {
  const headers = { ...extra };
  try {
    const client = getSupabaseClient();
    if (client) {
      const { data: { session } } = await client.auth.getSession();
      if (session && session.access_token) {
        headers["X-Augur-Token"] = session.access_token;
      }
    }
  } catch (err) {
    console.warn("Could not read auth session:", err);
  }
  return headers;
}

/** Last telemetry the service worker stored, for an instant first paint (or null). */
export async function readCachedTelemetry() {
  try {
    if (typeof caches === "undefined") return null;
    const cache = await caches.open("augur-data-v1");
    const res = await cache.match(MODAL_READ_URL, { ignoreSearch: true, ignoreVary: true });
    if (!res) return null;
    const row = await res.json();
    return row && (row.recovery_score != null || row.recovery != null) ? row : null;
  } catch (e) {
    return null;
  }
}

export async function fetchTelemetryFromCloud() {
  try {
    const res = await fetch(MODAL_READ_URL, { headers: await authHeaders() });
    if (res.ok) {
      const row = await res.json();
      if (row && (row.recovery_score != null || row.recovery != null)) {
        // The service worker marks answers it served from its offline cache.
        if (res.headers.get("x-augur-from-cache")) row._from_cache = true;
        return row;
      }
    }
  } catch (err) {
    console.warn("Modal read error, checking Supabase:", err);
  }

  if (supabaseClient) {
    try {
      const { data } = await supabaseClient
        .from("daily_summaries")
        .select("*")
        .order("date", { ascending: false })
        .limit(90);

      if (data && data.length > 0) {
        return {
          ...data[0],
          history_records: data,
        };
      }
    } catch (err) {
      console.error("Supabase load error:", err);
    }
  }
  return null;
}

// Dates (YYYY-MM-DD) that already have a habit log, read from Supabase (RLS-protected).
export async function fetchLoggedHabitDates(days = 30) {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from("habit_logs")
      .select("date")
      .order("date", { ascending: false })
      .limit(days);
    if (error) throw error;
    return (data || []).map(r => r.date);
  } catch (err) {
    console.warn("Could not load habit log dates:", err);
    return null;
  }
}

export async function triggerCloudSync() {
  const res = await fetch(MODAL_SYNC_URL, {
    method: "POST",
    headers: await authHeaders({ "Content-Type": "application/json" })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

export async function saveHabitLog(habitPayload) {
  const res = await fetch(MODAL_HABITS_URL, {
    method: "POST",
    headers: await authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(habitPayload)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

export async function saveSettingsToCloud(settingsPayload) {
  const res = await fetch(MODAL_SETTINGS_URL, {
    method: "POST",
    headers: await authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(settingsPayload)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

export async function sendTestPush() {
  const res = await fetch(MODAL_TEST_NOTIF_URL, {
    method: "POST",
    headers: await authHeaders({ "Content-Type": "application/json" })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

// ---------------------------------------------------------------------------
// Fuel (meal logs). Text is turned into rough nutrition estimates by Gemini through the
// Vercel function /api/parse-meal (the key stays server-side). If that is unavailable the
// page falls back to its built-in offline food list (js/food/). Meals are stored directly
// in Supabase, where row-level security limits them to the signed-in user.
// ---------------------------------------------------------------------------
export async function insertMeal(row) {
  const client = getSupabaseClient();
  if (!client) throw new Error("Not signed in");
  const { data: { session } } = await client.auth.getSession();
  if (!session || !session.user) throw new Error("Please sign in again");
  const { data, error } = await client
    .from("meal_logs")
    .insert({ ...row, user_id: session.user.id })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchMeals(date) {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from("meal_logs").select("*").eq("date", date).order("logged_at", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function updateMeal(id, patch) {
  const client = getSupabaseClient();
  if (!client) throw new Error("Not signed in");
  const { error } = await client.from("meal_logs").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteMealRow(id) {
  const client = getSupabaseClient();
  if (!client) throw new Error("Not signed in");
  const { error } = await client.from("meal_logs").delete().eq("id", id);
  if (error) throw error;
}

export async function fetchActivitiesForDate(date) {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from("activities")
    .select("id,name,activity_type,start_time,duration_sec,calories,workout_strain,aerobic_te,carb_refuel_target_g,glycogen_depleted_kcal")
    .eq("date", date);
  if (error) throw error;
  return data || [];
}

/** Gemini-powered estimate. Throws an Error with .status when the server says no. */
export async function parseMealRemote(text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch("/api/parse-meal", {
      method: "POST",
      headers: await authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
    let body = null;
    try { body = await res.json(); } catch (e) { /* non-JSON error page */ }
    if (!res.ok) {
      const err = new Error((body && body.detail) || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

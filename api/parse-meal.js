/**
 * Vercel serverless function: turns a meal description into rough nutrition with Gemini.
 * The API key stays on the server (GEMINI_API_KEY in Vercel env vars); the browser never sees it.
 * The page falls back to its built-in offline food list whenever this returns an error.
 *
 * Env vars: GEMINI_API_KEY (required), GEMINI_MODEL (default gemini-flash-latest),
 *           APP_USER_EMAIL (recommended: only this account may use it).
 */
const SUPABASE_URL = process.env.SUPABASE_URL || "https://txtbsurmejrwtiapjmni.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR4dGJzdXJtZWpyd3RpYXBqbW5pIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNjM1NjYsImV4cCI6MjEwMzkzOTU2Nn0.g_4RbFZmfUPcXXdazzeHtPKvisfBwwsPf15x-gYhVU8"; // public anon key, same as the frontend
const DEFAULT_MODEL = "gemini-flash-latest"; // Google alias that always points at the newest Flash model
const FALLBACK_MODEL = "gemini-2.5-flash";     // stable model tried when the alias is overloaded / failing

const MAX_TEXT_CHARS = 500;
const MAX_ITEMS = 15;
const MAX_KCAL_PER_ITEM = 3000;
const MAX_MACRO_G_PER_ITEM = 400;
const MAX_TOTAL_KCAL = 6000;

const SYSTEM_PROMPT = `You estimate the nutrition of meals an endurance athlete describes in plain words.
Rules:
- Split the description into separate food items. The user may write in English, Dutch or French; always answer item names in English.
- Estimate for the portion described. When no size is given assume one typical serving. "good", "big" or "large plate" mean a generous portion (about 1.3-1.5x typical); "small" or "little" about 0.6-0.7x.
- Give calories (kcal) plus carbohydrates, protein and fat in grams for each item. Be realistic, not precise: round to sensible values.
- confidence: "high" for simple, well-defined foods; "medium" for typical dishes; "low" when the portion or contents are very uncertain.
- quantity_text: a short note of the portion you assumed, for example "about 350 g cooked" or "1 medium".
- No advice, warnings or commentary. If the text contains no food, return an empty items list.`;

const ITEM_SCHEMA = {
  type: "OBJECT",
  properties: {
    name: { type: "STRING" },
    quantity_text: { type: "STRING" },
    kcal: { type: "NUMBER" },
    carbs_g: { type: "NUMBER" },
    protein_g: { type: "NUMBER" },
    fat_g: { type: "NUMBER" },
    confidence: { type: "STRING", enum: ["high", "medium", "low"] },
  },
  required: ["name", "quantity_text", "kcal", "carbs_g", "protein_g", "fat_g", "confidence"],
};
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: { items: { type: "ARRAY", items: ITEM_SCHEMA } },
  required: ["items"],
};

class HttpError extends Error {
  constructor(status, detail) { super(detail); this.status = status; this.detail = detail; }
}

function cleanText(text) {
  if (typeof text !== "string") throw new HttpError(422, "Describe what you ate in a few words.");
  const cleaned = text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) throw new HttpError(422, "Describe what you ate in a few words.");
  if (cleaned.length > MAX_TEXT_CHARS) throw new HttpError(422, `Keep it under ${MAX_TEXT_CHARS} characters.`);
  return cleaned;
}

const num = (v, hi) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(Math.min(n, hi) * 10) / 10;
};

/** Validates and clamps model output; never trusts it. */
function sanitizeItems(raw) {
  if (!Array.isArray(raw)) throw new HttpError(502, "Could not read the meal estimate.");
  const items = [];
  for (const r of raw.slice(0, MAX_ITEMS)) {
    if (!r || typeof r !== "object") continue;
    const name = String(r.name || "").trim().slice(0, 80);
    if (!name) continue;
    items.push({
      name,
      quantity_text: String(r.quantity_text || "").trim().slice(0, 80),
      kcal: num(r.kcal, MAX_KCAL_PER_ITEM),
      carbs_g: num(r.carbs_g, MAX_MACRO_G_PER_ITEM),
      protein_g: num(r.protein_g, MAX_MACRO_G_PER_ITEM),
      fat_g: num(r.fat_g, MAX_MACRO_G_PER_ITEM),
      confidence: ["high", "medium", "low"].includes(r.confidence) ? r.confidence : "medium",
    });
  }
  if (!items.length) throw new HttpError(422, "I could not find any food in that.");
  if (items.reduce((s, i) => s + i.kcal, 0) > MAX_TOTAL_KCAL) {
    throw new HttpError(422, "That looks like more than one day of food. Log it in smaller meals.");
  }
  return items;
}

function totals(items) {
  const sum = (k) => items.reduce((s, i) => s + i[k], 0);
  return {
    kcal: Math.round(sum("kcal")),
    carbs_g: Math.round(sum("carbs_g") * 10) / 10,
    protein_g: Math.round(sum("protein_g") * 10) / 10,
    fat_g: Math.round(sum("fat_g") * 10) / 10,
  };
}

async function requireUser(token) {
  if (!token) throw new HttpError(401, "Missing authentication token");
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    });
  } catch (e) {
    throw new HttpError(502, "Could not verify your login right now.");
  }
  if (!res.ok) throw new HttpError(401, "Invalid or expired token");
  const user = await res.json();
  const allowed = (process.env.APP_USER_EMAIL || "").trim().toLowerCase();
  if (allowed && String(user.email || "").trim().toLowerCase() !== allowed) throw new HttpError(403, "Forbidden");
  return user;
}

function buildGeminiRequest(text) {
  return {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: RESPONSE_SCHEMA,
      temperature: 0.2,
      maxOutputTokens: 1500,
    },
  };
}

async function callModel(model, key, text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(buildGeminiRequest(text)),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(text) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new HttpError(503, "Meal estimates are not set up yet (GEMINI_API_KEY missing).");
  // The "latest" alias can be overloaded or briefly broken after a model switch: try the stable model next.
  const models = [...new Set([process.env.GEMINI_MODEL || DEFAULT_MODEL, FALLBACK_MODEL])];

  let res = null;
  let lastStatus = null;
  for (const model of models) {
    try {
      res = await callModel(model, key, text);
    } catch (e) {
      res = null;            // timeout / network: try the next model
      lastStatus = "network";
      continue;
    }
    if (res.ok) break;
    lastStatus = res.status;
    console.error("[parse-meal] Gemini HTTP", res.status, "model", model);
    res = null;
    if (![429, 500, 502, 503, 504].includes(lastStatus)) break; // a 4xx like 400/403 will not improve with another model
  }
  if (!res) {
    throw new HttpError(502, lastStatus === 429 ? "The meal estimator is busy. Try again in a moment." : "The meal estimator is unavailable right now.");
  }
  const data = await res.json();
  const candidate = data && data.candidates && data.candidates[0];
  const part = candidate && candidate.content && candidate.content.parts && candidate.content.parts.find((p) => typeof p.text === "string");
  if (!part) throw new HttpError(502, "Could not read the meal estimate.");
  try {
    return JSON.parse(part.text);
  } catch (e) {
    throw new HttpError(502, "Could not read the meal estimate.");
  }
}

async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "POST") throw new HttpError(405, "Use POST");
    await requireUser(req.headers["x-augur-token"]);
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const text = cleanText(body.text);
    const parsed = await callGemini(text);
    const items = sanitizeItems(parsed && parsed.items);
    res.status(200).json({ status: "success", items, totals: totals(items) });
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ detail: e.detail });
    console.error("[parse-meal] unexpected error:", e && e.message);
    res.status(500).json({ detail: "Unexpected error." });
  }
}

module.exports = handler;
module.exports.cleanText = cleanText;
module.exports.sanitizeItems = sanitizeItems;
module.exports.buildGeminiRequest = buildGeminiRequest;

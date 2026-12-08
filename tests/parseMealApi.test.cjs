// Unit tests for api/parse-meal.js with mocked network (no real Gemini or Supabase calls).
const assert = require("node:assert/strict");
const handler = require("../api/parse-meal.js");

const calls = [];
function mockFetch(routes) {
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const r = routes(String(url), opts);
    return new Response(JSON.stringify(r.body), { status: r.status || 200, headers: { "content-type": "application/json" } });
  };
}
function mockRes() {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  return res;
}
const GOOD = { items: [
  { name: "Spaghetti", quantity_text: "about 400 g cooked", kcal: 620, carbs_g: 105, protein_g: 22, fat_g: 12, confidence: "medium" },
  { name: "Banana", quantity_text: "1 medium", kcal: 105, carbs_g: 27, protein_g: 1.3, fat_g: 0.4, confidence: "high" },
] };
const geminiReply = (payload) => ({ body: { candidates: [{ content: { parts: [{ text: typeof payload === "string" ? payload : JSON.stringify(payload) }] } }] } });
const okUser = (email = "owner@example.com") => ({ body: { email } });
const run = async (req) => { const res = mockRes(); await handler(req, res); return res; };
const post = (text, token = "tok") => ({ method: "POST", headers: { "x-augur-token": token }, body: { text } });

(async () => {
  process.env.GEMINI_API_KEY = "test-key-123";
  process.env.APP_USER_EMAIL = "Owner@Example.com";

  // method / auth
  assert.equal((await run({ method: "GET", headers: {}, body: {} })).code, 405);
  mockFetch(() => okUser());
  assert.equal((await run(post("banana", ""))).code, 401);
  mockFetch((u) => (u.includes("/auth/v1/user") ? { status: 401, body: {} } : geminiReply(GOOD)));
  assert.equal((await run(post("banana"))).code, 401);
  mockFetch((u) => (u.includes("/auth/v1/user") ? okUser("intruder@example.com") : geminiReply(GOOD)));
  assert.equal((await run(post("banana"))).code, 403);

  // happy path: request shape + sanitised totals; the key is sent as a header, never in the URL or response
  calls.length = 0;
  mockFetch((u) => (u.includes("/auth/v1/user") ? okUser() : geminiReply(GOOD)));
  let r = await run(post("a good plate of spaghetti and a banana"));
  assert.equal(r.code, 200);
  assert.equal(r.body.items.length, 2);
  assert.deepEqual(r.body.totals, { kcal: 725, carbs_g: 132, protein_g: 23.3, fat_g: 12.4 });
  const g = calls.find((c) => c.url.includes("generativelanguage"));
  assert.ok(g.url.includes("gemini-flash-latest:generateContent"));
  assert.equal(g.opts.headers["x-goog-api-key"], "test-key-123");
  assert.ok(!g.url.includes("test-key-123"));
  assert.ok(!JSON.stringify(r.body).includes("test-key-123"));
  const sent = JSON.parse(g.opts.body);
  assert.equal(sent.generationConfig.responseMimeType, "application/json");
  assert.equal(sent.contents[0].parts[0].text, "a good plate of spaghetti and a banana");

  // model override
  process.env.GEMINI_MODEL = "gemini-test-model";
  calls.length = 0; await run(post("banana"));
  assert.ok(calls.find((c) => c.url.includes("generativelanguage")).url.includes("gemini-test-model:"));
  delete process.env.GEMINI_MODEL;

  // overloaded alias -> stable fallback model is used; a 400/403 does not retry
  process.env.GEMINI_API_KEY = "test-key-123";
  calls.length = 0;
  mockFetch((u) => u.includes("/auth/v1/user") ? okUser()
    : u.includes("gemini-flash-latest") ? { status: 503, body: {} } : geminiReply(GOOD));
  r = await run(post("banana"));
  assert.equal(r.code, 200);
  const tried = calls.filter((c) => c.url.includes("generativelanguage")).map((c) => c.url.match(/models\/([^:]+):/)[1]);
  assert.deepEqual(tried, ["gemini-flash-latest", "gemini-2.5-flash"]);
  calls.length = 0;
  mockFetch((u) => u.includes("/auth/v1/user") ? okUser() : { status: 403, body: {} });
  assert.equal((await run(post("banana"))).code, 502);
  assert.equal(calls.filter((c) => c.url.includes("generativelanguage")).length, 1);

  // clamping + bad model output
  mockFetch((u) => (u.includes("/auth/v1/user") ? okUser() : geminiReply({ items: [{ name: " X ", kcal: 9e9, carbs_g: -5, protein_g: "abc", fat_g: null, confidence: "bogus" }, { name: "", kcal: 5 }] })));
  r = await run(post("x"));
  assert.equal(r.code, 200); assert.equal(r.body.items.length, 1);
  assert.deepEqual([r.body.items[0].name, r.body.items[0].kcal, r.body.items[0].carbs_g, r.body.items[0].confidence], ["X", 3000, 0, "medium"]);
  mockFetch((u) => (u.includes("/auth/v1/user") ? okUser() : geminiReply({ items: [] })));
  assert.equal((await run(post("hello"))).code, 422);
  mockFetch((u) => (u.includes("/auth/v1/user") ? okUser() : geminiReply("not json")));
  assert.equal((await run(post("banana"))).code, 502);
  mockFetch((u) => (u.includes("/auth/v1/user") ? okUser() : { status: 500, body: {} }));
  assert.equal((await run(post("banana"))).code, 502);
  mockFetch((u) => (u.includes("/auth/v1/user") ? okUser() : { status: 429, body: {} }));
  assert.match((await run(post("banana"))).body.detail, /busy/);
  const big = { items: [1, 2, 3].map((i) => ({ name: "f" + i, quantity_text: "", kcal: 2500, carbs_g: 0, protein_g: 0, fat_g: 0, confidence: "low" })) };
  mockFetch((u) => (u.includes("/auth/v1/user") ? okUser() : geminiReply(big)));
  assert.equal((await run(post("banana"))).code, 422);

  // input validation, missing key
  mockFetch(() => okUser());
  assert.equal((await run(post("   "))).code, 422);
  assert.equal((await run(post("x".repeat(501)))).code, 422);
  delete process.env.GEMINI_API_KEY;
  mockFetch(() => okUser());
  r = await run(post("banana"));
  assert.equal(r.code, 503); assert.match(r.body.detail, /GEMINI_API_KEY/);

  console.log("parse-meal api: all checks passed");
})().catch((e) => { console.error(e); process.exit(1); });

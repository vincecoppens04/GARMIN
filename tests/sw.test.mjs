// Service worker behaviour (OneSignalSDKWorker.js) with mocked caches/fetch. Timers inside the
// worker run 100x faster, so "3 s" shell timeout = 30 ms; network delays below are real ms.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const store = new Map();
const cacheFor = (name) => ({
  async put(req, res) { store.get(name).set(new URL(req.url || req, "https://app.test").href, res); },
  async match(req) { const r = store.get(name).get(new URL(req.url || req, "https://app.test").href); return r && r.clone(); },
  async add() {}, async keys() { return []; },
});
const caches = { async open(n) { if (!store.has(n)) store.set(n, new Map()); return cacheFor(n); }, async keys() { return [...store.keys()]; }, async delete(n) { return store.delete(n); } };
let online = true, delay = 0, version = 1;
const fetchMock = async () => {
  if (!online) throw new TypeError("offline");
  if (delay) await new Promise((r) => setTimeout(r, delay));
  return new Response(JSON.stringify({ recovery_score: 70, v: version }), { status: 200 });
};
const listeners = {};
const ctx = {
  self: { addEventListener: (t, f) => (listeners[t] = f), location: { origin: "https://app.test" }, skipWaiting() {}, clients: { claim() {} } },
  caches, fetch: fetchMock, importScripts() {}, Request, Response, Headers, URL, Promise, console,
  setTimeout: (fn, ms) => setTimeout(fn, ms / 100), clearTimeout,
};
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("../OneSignalSDKWorker.js", import.meta.url), "utf8"), ctx);

async function hit(url, mode = "cors") {
  let p; const req = new Request(url); Object.defineProperty(req, "mode", { value: mode });
  listeners.fetch({ request: req, respondWith: (x) => (p = x) });
  if (!p) return "passthrough";
  const r = await p; return { cached: r.headers.get("x-augur-from-cache"), body: await r.json().catch(() => null) };
}

const T = "https://x--augur-backend-get-telemetry.modal.run/";
let r = await hit(T);                       // fresh, stored
assert.equal(r.cached, null); assert.equal(r.body.v, 1);

version = 2; delay = 300;                   // a SLOW (cold) server: must wait and return fresh v2
r = await hit(T);
assert.equal(r.cached, null, "slow server must not be replaced by the old copy");
assert.equal(r.body.v, 2);

online = false; delay = 0;                  // truly offline: last copy, marked as cached
r = await hit(T);
assert.equal(r.cached, "1"); assert.equal(r.body.v, 2);

online = true; await hit("https://app.test/js/app.js"); // shell: stored
delay = 300; version = 3;                   // slow shell: falls back to cache after its short timeout
r = await hit("https://app.test/js/app.js");
assert.equal(r.body.v, 2, "slow app shell should load from cache");
assert.equal(await (async () => { const req = new Request(T, { method: "POST" }); let p; listeners.fetch({ request: req, respondWith: (x) => (p = x) }); return p ? "handled" : "passthrough"; })(), "passthrough");

console.log("service worker: all checks passed");
process.exit(0);

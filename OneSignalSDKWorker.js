// One service worker for the whole origin (iOS allows a single worker per scope), so
// OneSignal push handling AND the offline cache both live here.
importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");

const SHELL_CACHE = "augur-shell-v7"; // app shell: HTML/JS/CSS/icons (bump the suffix to force a refresh)
const DATA_CACHE = "augur-data-v1";   // last telemetry JSON (personal data: cleared on sign-out)
const SHELL_TIMEOUT_MS = 3000;        // slow network -> fall back to cache instead of hanging
const DATA_TIMEOUT_MS = null;         // no timeout: a slow (cold) server must not be replaced by old data

const SHELL_FILES = [
  "/", "/css/tailwind.css", "/css/style.css",
  "/manifest.webmanifest", "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png",
  "/js/app.js", "/js/api.js", "/js/state.js", "/js/charts.js", "/js/events.js", "/js/utils.js", "/js/metrics.js", "/js/components/trendCards.js",
  "/js/tabs/todayTab.js", "/js/tabs/sleepTab.js", "/js/tabs/strainTab.js",
  "/js/tabs/trendsTab.js", "/js/tabs/analyticsTab.js",
  "/js/components/explanations.js",
  "/js/components/recoveryRing.js", "/js/components/vitalsCards.js", "/js/components/workoutCard.js",
  "/js/fuel.js", "/js/tabs/fuelTab.js", "/js/food/foodDb.js", "/js/food/foodParser.js",
  "/js/modals/habitModal.js", "/js/modals/settingsModal.js",
];

// Pinned third-party script the app cannot start without (auth/session).
const CDN_SHELL_HOSTS = ["cdn.jsdelivr.net"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => Promise.allSettled(SHELL_FILES.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith("augur-") && k !== SHELL_CACHE && k !== DATA_CACHE)
            .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function networkFirst(request, cacheName, timeoutMs, markCached) {
  const cache = await caches.open(cacheName);
  try {
    const response = timeoutMs ? await withTimeout(fetch(request), timeoutMs) : await fetch(request);
    if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch (err) {
    let cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
    if (!cached && request.mode === "navigate") cached = await cache.match("/");
    if (!cached) throw err;
    if (!markCached) return cached;
    const headers = new Headers(cached.headers);
    headers.set("x-augur-from-cache", "1");
    return new Response(cached.body, { status: cached.status, statusText: cached.statusText, headers });
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.hostname.endsWith(".modal.run")) {
    event.respondWith(networkFirst(req, DATA_CACHE, DATA_TIMEOUT_MS, true));
    return;
  }
  if (url.origin === self.location.origin && !url.pathname.startsWith("/_vercel/")
      && url.pathname !== "/OneSignalSDKWorker.js") {
    event.respondWith(networkFirst(req, SHELL_CACHE, SHELL_TIMEOUT_MS, false));
    return;
  }
  if (CDN_SHELL_HOSTS.includes(url.hostname)) {
    event.respondWith(networkFirst(req, SHELL_CACHE, SHELL_TIMEOUT_MS, false));
  }
  // everything else (OneSignal, Supabase API, Vercel analytics): untouched
});

/* LectureLoop service worker.
 *
 * 1. Class reminders (Web Push): shows them and opens the right page when one is clicked.
 *    (REQ-2026-11-30-class-and-meeting-push-reminders)
 * 2. Offline app (REQ-2026-12-01-offline-notes-and-slides): keeps the built app (JS, CSS, fonts,
 *    icons) and the page shells on the device, so the signed-in app opens without internet.
 *    - Pages: network first; offline, the saved copy of that page (or the app shell).
 *    - /assets/* (hashed, never change): cache first (a "not found" from the network is asked
 *      once more bypassing the HTTP cache and never stored —
 *      REQ-2026-12-06-retry-app-files-that-load-as-not-found), all of them precached from
 *      /sw-manifest.json, which the build writes with a version. When a new version is
 *      precached, the files of the current AND the previous version stay, so a tab opened
 *      before a deploy can still load its lazy pages; older versions are deleted, and open tabs
 *      are told a new version is ready (they reload at the next page change).
 *      (REQ-2026-12-04-open-tabs-keep-working-after-a-deploy)
 *    - Google Fonts: stale-while-revalidate. Signed slide/handwriting images from Supabase
 *      Storage: network first with an offline copy (cleared when the student signs out).
 *    Data (notes, classes, slides) is kept by the app itself in IndexedDB, not here.
 */

const PREFIX = "lectureloop-";
const ASSETS = PREFIX + "assets";
const PAGES = PREFIX + "pages";
const STATIC = PREFIX + "static";
const FONTS = PREFIX + "fonts";
const FILES = PREFIX + "files"; // also named in src/lib/offline/engine.ts (FILES_CACHE)
const META = PREFIX + "meta";
const KNOWN = [ASSETS, PAGES, STATIC, FONTS, FILES, META];
const MANIFEST_URL = "/sw-manifest.json";
const VERSION_KEY = "/__lectureloop-version";
/** Versions whose files are kept, newest first: [{ version, assets: [absolute URLs] }]. */
const HISTORY_KEY = "/__lectureloop-versions";
/** Tells open tabs a new version was precached; see src/lib/stale-deploy.ts. */
const NEW_VERSION_MESSAGE = "lectureloop:new-version";
/** Asks to drop missing app files from the asset cache; see src/lib/stale-deploy.ts. */
const CLEAR_ASSETS_MESSAGE = "lectureloop:clear-missing-assets";
/** Page shells opened offline when that exact page was never saved (in this order). */
const SHELLS = ["/dashboard", "/"];
const STATIC_FILES = [
  "/manifest.webmanifest",
  "/favicon.png",
  "/icons/icon-192.png",
  "/icons/apple-touch-icon.png",
  "/nyu-torch-white.png",
];
/** Check for a new version at most this often while pages are being opened. */
const CHECK_EVERY_MS = 5 * 60 * 1000;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // Best effort: a failed precache must not stop push reminders from working.
  event.waitUntil(precache().catch(() => {}));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => n.startsWith(PREFIX) && !KNOWN.includes(n))
          .map((n) => caches.delete(n)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "lectureloop:precache") event.waitUntil(precache().catch(() => {}));
  // See src/lib/stale-deploy.ts (CLEAR_ASSETS_MESSAGE); answers on the port when done.
  if (type === CLEAR_ASSETS_MESSAGE) {
    const port = event.ports && event.ports[0];
    event.waitUntil(
      clearMissingAssets(event.data.urls)
        .catch(() => {})
        .then(() => port && port.postMessage({ type: CLEAR_ASSETS_MESSAGE, done: true })),
    );
  }
});

/* ------------------------------------------------------------------ precache */

let lastCheck = 0;
let running = null;

/* Copy of planRetention in src/lib/sw-retention.ts (tested there; keep the two in sync):
 * keeps the files of the incoming and the previous version, deletes the rest. */
const KEEP_VERSIONS = 2;
function planRetention(history, incoming, cached, keep = KEEP_VERSIONS, legacyVersion = null) {
  const older = history
    .filter((e) => e && e.version !== incoming.version && Array.isArray(e.assets))
    .map((e) => ({ version: e.version, assets: [...e.assets] }));
  const listed = new Set(incoming.assets);
  for (const e of older) for (const a of e.assets) listed.add(a);
  const orphans = cached.filter((url) => !listed.has(url));
  if (orphans.length) {
    if (older.length) older[0].assets = [...older[0].assets, ...orphans];
    else older.push({ version: legacyVersion ?? "previous", assets: orphans });
  }
  const next = [{ version: incoming.version, assets: [...incoming.assets] }, ...older].slice(
    0,
    Math.max(1, keep),
  );
  const kept = new Set();
  for (const e of next) for (const a of e.assets) kept.add(a);
  return { history: next, remove: cached.filter((url) => !kept.has(url)) };
}
/* end planRetention */

async function readHistory() {
  try {
    const res = await (await caches.open(META)).match(HISTORY_KEY);
    const list = res ? await res.json() : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function currentVersion() {
  const meta = await caches.open(META);
  const res = await meta.match(VERSION_KEY);
  return res ? res.text() : null;
}

function precache() {
  lastCheck = Date.now();
  running = running || doPrecache().finally(() => (running = null));
  return running;
}

async function doPrecache() {
  const res = await fetch(MANIFEST_URL, { cache: "no-store" });
  // No manifest (local dev server): no offline caching.
  if (!res.ok) return;
  const manifest = await res.json();
  if (!manifest || !manifest.version || !Array.isArray(manifest.assets)) return;
  const previous = await currentVersion();
  if (previous === manifest.version) return;

  const assets = await caches.open(ASSETS);
  const wanted = new Set(manifest.assets.map((p) => new URL(p, self.location.origin).href));
  const missing = [];
  for (const url of wanted) if (!(await assets.match(url))) missing.push(url);
  // A few at a time, so a slow connection still gets through.
  for (let i = 0; i < missing.length; i += 6) {
    await Promise.all(
      missing.slice(i, i + 6).map((url) =>
        assets
          .add(url)
          // Not found in the HTTP cache: once more straight from the server.
          .catch(() => assets.add(new Request(url, { cache: "reload" })))
          .catch(() => {}),
      ),
    );
  }

  const statics = await caches.open(STATIC);
  await Promise.all(STATIC_FILES.map((url) => statics.add(url).catch(() => {})));

  // Page shells for this version (older saved pages point at the old files).
  const pages = await caches.open(PAGES);
  for (const req of await pages.keys()) {
    if (!SHELLS.includes(new URL(req.url).pathname)) await pages.delete(req);
  }
  await Promise.all(
    SHELLS.map(async (path) => {
      try {
        const page = await fetch(path, { credentials: "same-origin" });
        if (page.ok && !page.redirected) await pages.put(path, page);
      } catch {
        /* keep the old copy */
      }
    }),
  );

  // Keep this version's and the previous version's files (tabs opened before the deploy
  // still load them); only older versions are deleted.
  const cached = (await assets.keys()).map((req) => req.url);
  const plan = planRetention(
    await readHistory(),
    { version: manifest.version, assets: [...wanted] },
    cached,
    KEEP_VERSIONS,
    previous,
  );
  const meta = await caches.open(META);
  await meta.put(
    HISTORY_KEY,
    new Response(JSON.stringify(plan.history), {
      headers: { "content-type": "application/json" },
    }),
  );
  for (const url of plan.remove) await assets.delete(url);
  await meta.put(VERSION_KEY, new Response(manifest.version));

  // A new deploy (not the first install): open tabs reload at their next page change.
  if (previous) {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const tab of windows)
      tab.postMessage({ type: NEW_VERSION_MESSAGE, version: manifest.version });
  }
}

/* ------------------------------------------------------------------ fetch */

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (req.mode === "navigate") {
      event.respondWith(page(event, url));
      return;
    }
    if (url.pathname.startsWith("/assets/")) {
      event.respondWith(cacheFirst(ASSETS, req));
      return;
    }
    if (STATIC_FILES.includes(url.pathname) || url.pathname.startsWith("/icons/")) {
      event.respondWith(staleWhileRevalidate(STATIC, req));
    }
    // Everything else (server functions, API, manifest, this file) goes to the network.
    return;
  }

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(staleWhileRevalidate(FONTS, req));
    return;
  }

  // Signed links to the student's own slide/handwriting images: the token changes every time,
  // so the offline copy is kept by file path.
  if (url.hostname.endsWith(".supabase.co") && url.pathname.includes("/storage/v1/object/sign/")) {
    event.respondWith(networkFirstFile(req, url));
  }
});

async function page(event, url) {
  try {
    const res = await fetch(event.request);
    const html = (res.headers.get("content-type") || "").includes("text/html");
    if (res.ok && html && !res.redirected && (await currentVersion())) {
      const copy = res.clone();
      event.waitUntil(caches.open(PAGES).then((c) => c.put(url.pathname, copy)));
    }
    if (Date.now() - lastCheck > CHECK_EVERY_MS) event.waitUntil(precache().catch(() => {}));
    return res;
  } catch (err) {
    const pages = await caches.open(PAGES);
    const saved = await pages.match(url.pathname);
    if (saved) return saved;
    for (const shell of SHELLS) {
      const res = await pages.match(shell);
      if (res) return res;
    }
    return new Response(
      "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>" +
        "<title>Offline — LectureLoop</title><body style='font-family:system-ui;padding:2rem;max-width:32rem;margin:auto'>" +
        "<h1>You're offline</h1><p>Open LectureLoop once with internet on this device, and it will work offline after that.</p>",
      { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }
}

/* Copy of src/lib/sw-asset-retry.ts (tested there; keep the two in sync):
 * an app file answer is used and stored only when it is OK and not an HTML page. */
function isUsableAsset(res) {
  if (!res || !res.ok) return false;
  return !(res.headers.get("content-type") || "").includes("text/html");
}
function shouldRetryAsset(res, retried) {
  return !retried && !isUsableAsset(res);
}
function pickAssetAnswer(first, retry) {
  if (!retry) return first;
  if (isUsableAsset(retry) || !first.ok) return retry;
  return first;
}
/* end asset retry */

async function cacheFirst(name, req) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  let res = await fetch(req);
  // A "not found" can come from the browser's HTTP cache right after a deploy although the
  // server has the file: ask once more, straight from the server.
  // (REQ-2026-12-06-retry-app-files-that-load-as-not-found)
  if (shouldRetryAsset(res, false)) {
    let retry = null;
    try {
      retry = await fetch(req, { cache: "reload" });
    } catch {
      /* offline: keep the first answer */
    }
    res = pickAssetAnswer(res, retry);
  }
  // Never keep a "not found" or an HTML page (a host's fallback for a missing file) under a
  // code file's name.
  if (isUsableAsset(res)) await cache.put(req, res.clone()).catch(() => {});
  return res;
}

/** Drops the given app files (and anything unusable) from the asset cache, so the next load
 * asks the server again. Sent by the "LectureLoop was updated" screen's Reload button. */
async function clearMissingAssets(urls) {
  const cache = await caches.open(ASSETS);
  const wanted = new Set();
  for (const u of Array.isArray(urls) ? urls : []) {
    try {
      const url = new URL(u, self.location.origin);
      if (url.origin === self.location.origin && url.pathname.startsWith("/assets/"))
        wanted.add(url.href);
    } catch {
      /* not a URL */
    }
  }
  for (const req of await cache.keys()) {
    const res = wanted.has(req.url) ? null : await cache.match(req);
    if (wanted.has(req.url) || !isUsableAsset(res)) await cache.delete(req);
  }
}

async function staleWhileRevalidate(name, req) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  const fresh = fetch(req)
    .then((res) => {
      if (res.ok || res.type === "opaque") cache.put(req, res.clone()).catch(() => {});
      return res;
    })
    .catch(() => null);
  if (hit) return hit;
  const res = await fresh;
  return res || Response.error();
}

async function networkFirstFile(req, url) {
  const key = url.origin + url.pathname;
  const cache = await caches.open(FILES);
  try {
    const res = await fetch(req);
    if (res.ok || res.type === "opaque") await cache.put(key, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw err;
  }
}

/* ------------------------------------------------------------------ push reminders */

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : "" };
  }
  const title = data.title || "LectureLoop reminder";
  const tag = typeof data.tag === "string" && data.tag ? data.tag : undefined;
  const meetingKey = typeof data.meetingKey === "string" && data.meetingKey ? data.meetingKey : "";
  event.waitUntil(
    (async () => {
      // Tags are unique per reminder (REQ-2026-12-01-push-notifications-show-every-time), so a
      // new one always shows a banner. If this exact tag is already on screen (the same reminder
      // sent again), replace it and alert again with renotify.
      let reused = false;
      try {
        const open = await self.registration.getNotifications();
        for (const n of open) {
          const sameTag = !!tag && n.tag === tag;
          if (sameTag) reused = true;
          // Only one notification per class meeting stays on screen: the 5-minute reminder
          // closes the 15-minute one.
          else if (meetingKey && n.data && n.data.meetingKey === meetingKey) n.close();
        }
      } catch {
        /* getNotifications unsupported: just show it */
      }
      const options = {
        body: data.body || "",
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        tag,
        renotify: reused,
        timestamp: Date.now(),
        data: {
          url: typeof data.url === "string" ? data.url : "/",
          meetingKey: meetingKey || undefined,
        },
      };
      await self.registration.showNotification(title, options);
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || "/";
  // Only ever open pages of this site.
  const target = new URL(raw, self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const mine = windows.filter((c) => new URL(c.url).origin === self.location.origin);
      // Prefer a focused or visible tab.
      const tab =
        mine.find((c) => c.focused) || mine.find((c) => c.visibilityState === "visible") || mine[0];
      if (tab) {
        await tab.focus();
        // The app moves to the page itself (keeps the tab's state); see __root.tsx.
        tab.postMessage({
          type: "lectureloop:navigate",
          url: target.pathname + target.search + target.hash,
        });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});

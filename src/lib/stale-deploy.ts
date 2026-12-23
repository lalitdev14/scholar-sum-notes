/**
 * After a new version is deployed, a tab that was opened earlier still asks for the old
 * version's code files, which no longer exist, so opening another page fails. When that
 * happens, reload once: the reload loads the new version. A short guard stops reload loops
 * if the files really are missing.
 */
const KEY = "lectureloop:stale-reload-at";
const GUARD_MS = 15_000;

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading chunk \S+ failed|ChunkLoadError/i;

export function isStaleDeployError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return CHUNK_ERROR.test(text);
}

let loadsWithoutReload = 0;

/**
 * Loads code on demand on a page that may hold unsaved work: if it fails, the error goes to the
 * caller instead of reloading the page.
 */
export async function loadWithoutReload<T>(load: () => Promise<T>): Promise<T> {
  loadsWithoutReload++;
  try {
    return await load();
  } finally {
    loadsWithoutReload--;
  }
}

/** Reloads the page (once per 15 s). Returns false when it just reloaded and gave up. */
export function reloadForNewVersion(): boolean {
  if (loadsWithoutReload > 0) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < GUARD_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* storage unavailable: still reload once */
  }
  window.location.reload();
  return true;
}

let loadingInPlace = 0;

/**
 * Loads a code file for one part of a page that is already open (see src/components/LazyPart.tsx).
 * If it fails, that part shows a message where it would have been; the page is not reloaded, so
 * notes being typed are never lost because, say, a dialog didn't load.
 */
export async function loadInPlace<T>(load: () => Promise<T>): Promise<T> {
  loadingInPlace++;
  try {
    return await load();
  } finally {
    loadingInPlace--;
  }
}

/** True while a part of the open page is loading: its failure must not reload the page. */
export function isLoadingInPlace(): boolean {
  return loadingInPlace > 0;
}

/** Whether the stale-reload guard would block a reload right now (it just reloaded). */
export function reloadRecentlyAttempted(now: number = Date.now()): boolean {
  try {
    return now - Number(sessionStorage.getItem(KEY) ?? 0) < GUARD_MS;
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------------------------------
 * New version announced by the service worker (public/sw.js, NEW_VERSION_MESSAGE).
 * REQ-2026-12-04-open-tabs-keep-working-after-a-deploy: when a deploy is precached, the
 * service worker tells open tabs; the tab then loads the new version at its next page change
 * (a full page load to the page the student was opening) instead of waiting for an error.
 * ------------------------------------------------------------------------------------- */

export const NEW_VERSION_MESSAGE = "lectureloop:new-version";
/** Asks the service worker to look for a new version (handled in public/sw.js). */
export const CHECK_VERSION_MESSAGE = "lectureloop:precache";
/** Ask the service worker to look for a new version at most this often. */
export const CHECK_EVERY_MS = 5 * 60 * 1000;

export function isNewVersionMessage(data: unknown): boolean {
  return (
    !!data && typeof data === "object" && (data as { type?: unknown }).type === NEW_VERSION_MESSAGE
  );
}

export function shouldCheckForUpdate(lastCheck: number, now: number): boolean {
  return now - lastCheck >= CHECK_EVERY_MS;
}

/** Only same-site paths are opened with a full page load. */
export function safeReloadTarget(href: string): string | null {
  return href.startsWith("/") && !href.startsWith("//") ? href : null;
}

/* ---------------------------------------------------------------------------------------
 * Reload button of the "LectureLoop was updated" screen
 * (REQ-2026-12-06-retry-app-files-that-load-as-not-found): first asks the service worker to
 * drop the app files that failed to load from its cache, then reloads. The reloaded page asks
 * the server for them again (the service worker retries a "not found" bypassing the HTTP cache).
 * ------------------------------------------------------------------------------------- */

/** Handled in public/sw.js (CLEAR_ASSETS_MESSAGE). */
export const CLEAR_ASSETS_MESSAGE = "lectureloop:clear-missing-assets";
/** Reload anyway if the service worker hasn't answered by then. */
export const CLEAR_ASSETS_TIMEOUT_MS = 2000;

type ResourceEntry = { name: string; responseStatus?: number };

/**
 * Same-site /assets/* URLs that failed: the one named in the error message, and any app file
 * the browser reports as answered with an error status.
 */
export function missingAssetUrls(
  error: unknown,
  entries: readonly ResourceEntry[],
  origin: string,
): string[] {
  const found = new Set<string>();
  const add = (raw: string) => {
    try {
      const url = new URL(raw, origin);
      if (url.origin === origin && url.pathname.startsWith("/assets/"))
        found.add(url.origin + url.pathname);
    } catch {
      /* not a URL */
    }
  };
  const text = error instanceof Error ? error.message : String(error ?? "");
  for (const m of text.matchAll(/(?:https?:\/\/[^\s"'()]+)?\/assets\/[^\s"'()]+/g)) add(m[0]);
  for (const e of entries) if ((e.responseStatus ?? 0) >= 400) add(e.name);
  return [...found];
}

/** Clears the failed app files from the service worker's cache, then reloads the page. */
export async function reloadClearingMissingAssets(error?: unknown): Promise<void> {
  try {
    const controller = navigator.serviceWorker?.controller;
    if (controller) {
      const entries =
        typeof performance !== "undefined" && performance.getEntriesByType
          ? (performance.getEntriesByType("resource") as unknown as ResourceEntry[])
          : [];
      const urls = missingAssetUrls(error, entries, window.location.origin);
      await new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        const timer = window.setTimeout(resolve, CLEAR_ASSETS_TIMEOUT_MS);
        channel.port1.onmessage = () => {
          window.clearTimeout(timer);
          resolve();
        };
        controller.postMessage({ type: CLEAR_ASSETS_MESSAGE, urls }, [channel.port2]);
      });
    }
  } catch {
    /* no service worker: just reload */
  }
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
  window.location.reload();
}

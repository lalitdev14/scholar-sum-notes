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

/** Reloads the page (once per 15 s). Returns false when it just reloaded and gave up. */
export function reloadForNewVersion(): boolean {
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

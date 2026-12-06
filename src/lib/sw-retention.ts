/**
 * Which cached app files the service worker keeps when a new version is precached
 * (REQ-2026-12-04-open-tabs-keep-working-after-a-deploy).
 *
 * A tab opened before a deploy keeps running the old code and lazily loads the old version's
 * files, which the new deploy no longer serves. So the files of the current AND the previous
 * version stay in the cache; only versions older than that are deleted.
 *
 * public/sw.js is plain JavaScript and cannot import this module, so it carries a copy of
 * `planRetention` (same logic, same name). Keep the two in sync; the tests cover this one.
 */

export type VersionEntry = { version: string; assets: string[] };

export type RetentionPlan = {
  /** Versions to remember, newest first (at most `keep`). */
  history: VersionEntry[];
  /** Cached URLs to delete. */
  remove: string[];
};

/** Versions whose files stay in the cache: the current one and the one before it. */
export const KEEP_VERSIONS = 2;

/**
 * @param history  versions remembered so far, newest first
 * @param incoming the version being precached now (absolute asset URLs)
 * @param cached   every URL currently in the assets cache
 * @param legacyVersion version recorded by an older service worker that kept no history
 */
export function planRetention(
  history: VersionEntry[],
  incoming: VersionEntry,
  cached: string[],
  keep: number = KEEP_VERSIONS,
  legacyVersion: string | null = null,
): RetentionPlan {
  const older = history
    .filter((e) => e && e.version !== incoming.version && Array.isArray(e.assets))
    .map((e) => ({ version: e.version, assets: [...e.assets] }));

  // Files in the cache that no recorded version lists were loaded by a tab of the version
  // that was running until now (or kept by an older service worker): they belong to it.
  const listed = new Set<string>(incoming.assets);
  for (const e of older) for (const a of e.assets) listed.add(a);
  const orphans = cached.filter((url) => !listed.has(url));
  if (orphans.length) {
    const previous = older[0];
    if (previous) previous.assets = [...previous.assets, ...orphans];
    else older.push({ version: legacyVersion ?? "previous", assets: orphans });
  }

  const next = [{ version: incoming.version, assets: [...incoming.assets] }, ...older].slice(
    0,
    Math.max(1, keep),
  );
  const kept = new Set<string>();
  for (const e of next) for (const a of e.assets) kept.add(a);
  return {
    history: next,
    remove: cached.filter((url) => !kept.has(url)),
  };
}

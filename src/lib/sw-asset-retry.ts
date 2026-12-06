/**
 * Whether the service worker retries an app file (/assets/*) that came back unusable
 * (REQ-2026-12-06-retry-app-files-that-load-as-not-found).
 *
 * Right after a deploy, the browser's own HTTP cache can hold a "not found" answer for a hashed
 * file that the server does have (it was asked for a moment too early). The service worker then
 * asks once more with `cache: "reload"`, which skips the HTTP cache and goes to the server.
 * Only usable answers are ever stored in the service worker's cache.
 *
 * public/sw.js is plain JavaScript and cannot import this module, so it carries a copy of
 * these functions (same logic, same names). Keep the two in sync; the tests cover this one.
 */

export type AssetAnswer = {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
};

/** A code file's answer that may be used and stored: OK and not an HTML page (a host's
 * fallback for a missing file). */
export function isUsableAsset(res: AssetAnswer | null | undefined): boolean {
  if (!res || !res.ok) return false;
  return !(res.headers.get("content-type") || "").includes("text/html");
}

/** Retry once, bypassing the HTTP cache, when the first answer is not usable. */
export function shouldRetryAsset(res: AssetAnswer | null | undefined, retried: boolean): boolean {
  return !retried && !isUsableAsset(res);
}

/** Which answer to give the page: the retried one when it is usable or when the first one was
 * not even OK (the fresher answer is the more truthful one); otherwise the first one. */
export function pickAssetAnswer<T extends AssetAnswer>(first: T, retry: T | null): T {
  if (!retry) return first;
  if (isUsableAsset(retry) || !first.ok) return retry;
  return first;
}

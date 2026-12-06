/**
 * Build step for Vercel (REQ-2026-12-06-retry-app-files-that-load-as-not-found).
 *
 * nitro gives every /assets/* response `cache-control: public, max-age=31536000, immutable`
 * through a route that runs before Vercel looks for the file, so a request for a file that
 * isn't there (yet) gets a "not found" the browser keeps for a year. This moves that header to
 * Vercel's "hit" phase, which only runs when the file exists: existing hashed files keep
 * long-term caching, and a missing one gets the server's `no-store` 404 (src/lib/missing-asset.ts).
 * Used by vite.config.ts on the built .vercel/output/config.json.
 */

type Route = {
  src?: string;
  dest?: string;
  handle?: string;
  headers?: Record<string, string>;
  continue?: boolean;
  [key: string]: unknown;
};

export type VercelConfig = { routes?: Route[]; [key: string]: unknown };

const ASSET_SRC = /^\^?\/assets\/\(\.\*\)\$?$/;

/** Returns a new config with the /assets cache-control header applied only to existing files. */
export function moveAssetCacheToHitPhase(config: VercelConfig): VercelConfig {
  const routes = Array.isArray(config.routes) ? config.routes : [];
  let cacheControl: string | null = null;
  const next: Route[] = [];
  let inHit = false;
  for (const route of routes) {
    if (route.handle) inHit = route.handle === "hit";
    const header = route.headers && headerKey(route.headers, "cache-control");
    if (
      !inHit &&
      !route.handle &&
      !route.dest &&
      route.src &&
      ASSET_SRC.test(route.src) &&
      header
    ) {
      cacheControl ??= route.headers![header] ?? null;
      const rest = { ...route.headers };
      delete rest[header];
      if (Object.keys(rest).length) next.push({ ...route, headers: rest });
      continue;
    }
    next.push(route);
  }
  if (!cacheControl) return config;
  const hitRule: Route = {
    src: "^/assets/(.*)$",
    headers: { "cache-control": cacheControl },
    continue: true,
  };
  const hitIndex = next.findIndex((r) => r.handle === "hit");
  if (hitIndex >= 0) next.splice(hitIndex + 1, 0, hitRule);
  else {
    // Phases run in order (filesystem, miss, rewrite, hit, error): "hit" goes before "error".
    const errorIndex = next.findIndex((r) => r.handle === "error");
    next.splice(errorIndex >= 0 ? errorIndex : next.length, 0, { handle: "hit" }, hitRule);
  }
  return { ...config, routes: next };
}

function headerKey(headers: Record<string, string>, name: string): string | undefined {
  return Object.keys(headers).find((k) => k.toLowerCase() === name);
}

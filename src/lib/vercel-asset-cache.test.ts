import { describe, expect, test } from "bun:test";

import { moveAssetCacheToHitPhase } from "./vercel-asset-cache";

const IMMUTABLE = "public, max-age=31536000, immutable";
const nitroConfig = () => ({
  version: 3,
  routes: [
    { headers: { "cache-control": IMMUTABLE }, src: "/assets/(.*)" },
    { headers: { "X-Frame-Options": "DENY" }, src: "/(.*)" },
    { handle: "filesystem" },
    { src: "/(.*)", dest: "/__server" },
  ],
});

describe("moveAssetCacheToHitPhase", () => {
  test("long-term caching applies only when the /assets file exists (hit phase)", () => {
    const out = moveAssetCacheToHitPhase(nitroConfig());
    expect(out.routes).toEqual([
      { headers: { "X-Frame-Options": "DENY" }, src: "/(.*)" },
      { handle: "filesystem" },
      { src: "/(.*)", dest: "/__server" },
      { handle: "hit" },
      { src: "^/assets/(.*)$", headers: { "cache-control": IMMUTABLE }, continue: true },
    ]);
    expect(out.version).toBe(3);
  });

  test("no immutable header on the routes a missing file goes through", () => {
    const out = moveAssetCacheToHitPhase(nitroConfig());
    const hit = out.routes!.findIndex((r) => r.handle === "hit");
    for (const r of out.routes!.slice(0, hit))
      expect(JSON.stringify(r.headers ?? {})).not.toContain("immutable");
  });

  test("keeps other headers of the /assets rule; hit goes before an error phase", () => {
    const out = moveAssetCacheToHitPhase({
      routes: [
        {
          src: "/assets/(.*)",
          headers: { "cache-control": IMMUTABLE, "x-a": "1" },
          continue: true,
        },
        { handle: "filesystem" },
        { handle: "error" },
        { src: "/(.*)", status: 404 },
      ],
    });
    expect(out.routes).toEqual([
      { src: "/assets/(.*)", headers: { "x-a": "1" }, continue: true },
      { handle: "filesystem" },
      { handle: "hit" },
      { src: "^/assets/(.*)$", headers: { "cache-control": IMMUTABLE }, continue: true },
      { handle: "error" },
      { src: "/(.*)", status: 404 },
    ]);
  });

  test("running it twice changes nothing more; configs without the rule are untouched", () => {
    const once = moveAssetCacheToHitPhase(nitroConfig());
    expect(moveAssetCacheToHitPhase(once)).toEqual(once);
    const plain = { routes: [{ handle: "filesystem" }] };
    expect(moveAssetCacheToHitPhase(plain)).toBe(plain);
  });
});

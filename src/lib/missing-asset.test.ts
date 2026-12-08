import { describe, expect, test } from "bun:test";

import { missingAssetResponse } from "./missing-asset";

describe("missingAssetResponse", () => {
  test("a missing app file gets a 404 the browser must not keep", async () => {
    const res = missingAssetResponse(new Request("https://x.app/assets/dist-DrC4yola.js"));
    expect(res?.status).toBe(404);
    expect(res?.headers.get("cache-control")).toBe("no-store");
    expect(res?.headers.get("content-type")).toContain("text/plain");
  });

  test("pages and other requests go to the app as before", () => {
    expect(missingAssetResponse(new Request("https://x.app/dashboard"))).toBeNull();
    expect(missingAssetResponse(new Request("https://x.app/assetsx/a.js"))).toBeNull();
    expect(
      missingAssetResponse(new Request("https://x.app/assets/a.js", { method: "POST" })),
    ).toBeNull();
  });
});

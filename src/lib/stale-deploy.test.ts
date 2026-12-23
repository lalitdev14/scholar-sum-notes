import { describe, expect, test } from "bun:test";

import {
  CHECK_EVERY_MS,
  isLoadingInPlace,
  isNewVersionMessage,
  isStaleDeployError,
  loadInPlace,
  loadWithoutReload,
  missingAssetUrls,
  reloadForNewVersion,
  safeReloadTarget,
  shouldCheckForUpdate,
} from "./stale-deploy";

describe("stale-deploy", () => {
  test("a load on a page with unsaved work never reloads it", async () => {
    let reloaded: boolean | null = null;
    const failed = loadWithoutReload(async () => {
      reloaded = reloadForNewVersion();
      throw new Error("missing file");
    });
    await expect(failed).rejects.toThrow("missing file");
    expect(reloaded).toBe(false);
  });

  test("recognises a failed lazy page load", () => {
    expect(
      isStaleDeployError(
        new TypeError(
          "Failed to fetch dynamically imported module: https://x.app/assets/route-NHSL20dx.js",
        ),
      ),
    ).toBe(true);
    expect(isStaleDeployError(new Error("Network down"))).toBe(false);
  });

  test("recognises the service worker's new-version message", () => {
    expect(isNewVersionMessage({ type: "lectureloop:new-version", version: "abc" })).toBe(true);
    expect(isNewVersionMessage({ type: "lectureloop:navigate" })).toBe(false);
    expect(isNewVersionMessage(null)).toBe(false);
    expect(isNewVersionMessage("lectureloop:new-version")).toBe(false);
  });

  test("checks for updates at most every 5 minutes", () => {
    expect(shouldCheckForUpdate(0, CHECK_EVERY_MS)).toBe(true);
    expect(shouldCheckForUpdate(1000, 1000 + CHECK_EVERY_MS - 1)).toBe(false);
  });

  test("only reloads into same-site paths", () => {
    expect(safeReloadTarget("/class/1?x=1")).toBe("/class/1?x=1");
    expect(safeReloadTarget("//evil.com")).toBeNull();
    expect(safeReloadTarget("https://evil.com")).toBeNull();
  });

  test("finds the app files that failed to load (REQ-2026-12-06-retry-app-files-that-load-as-not-found)", () => {
    const origin = "https://x.app";
    const error = new TypeError(
      "Failed to fetch dynamically imported module: https://x.app/assets/route-NHSL20dx.js",
    );
    const entries = [
      { name: "https://x.app/assets/dist-DrC4yola.js", responseStatus: 404 },
      { name: "https://x.app/assets/ok-1.js", responseStatus: 200 },
      { name: "https://x.app/assets/old-browser.js" },
      { name: "https://other.app/assets/x.js", responseStatus: 404 },
      { name: "https://x.app/api/thing", responseStatus: 500 },
    ];
    expect(missingAssetUrls(error, entries, origin).sort()).toEqual([
      "https://x.app/assets/dist-DrC4yola.js",
      "https://x.app/assets/route-NHSL20dx.js",
    ]);
    expect(
      missingAssetUrls(new Error("Unable to preload CSS for /assets/a.css"), [], origin),
    ).toEqual(["https://x.app/assets/a.css"]);
    expect(missingAssetUrls(null, [], origin)).toEqual([]);
  });

  test("knows while a part of the open page is loading, also after a failure", async () => {
    expect(isLoadingInPlace()).toBe(false);
    let finish = () => {};
    const ok = loadInPlace(() => new Promise<string>((r) => (finish = () => r("part"))));
    const bad = loadInPlace(() => Promise.reject(new Error("Failed to fetch")));
    expect(isLoadingInPlace()).toBe(true);
    await expect(bad).rejects.toThrow("Failed to fetch");
    expect(isLoadingInPlace()).toBe(true);
    finish();
    expect(await ok).toBe("part");
    expect(isLoadingInPlace()).toBe(false);
  });
});

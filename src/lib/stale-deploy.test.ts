import { describe, expect, test } from "bun:test";

import {
  CHECK_EVERY_MS,
  isNewVersionMessage,
  isStaleDeployError,
  safeReloadTarget,
  shouldCheckForUpdate,
} from "./stale-deploy";

describe("stale-deploy", () => {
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
});

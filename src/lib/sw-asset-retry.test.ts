import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
  isUsableAsset,
  pickAssetAnswer,
  shouldRetryAsset,
  type AssetAnswer,
} from "./sw-asset-retry";

const answer = (status: number, type = "text/javascript"): AssetAnswer =>
  new Response(status === 204 ? null : "x", { status, headers: { "content-type": type } });

const js200 = answer(200);
const js404 = answer(404);
const html200 = answer(200, "text/html; charset=utf-8");
const err500 = answer(500);

describe("asset retry decision", () => {
  test("an OK code file is used and not retried", () => {
    expect(isUsableAsset(js200)).toBe(true);
    expect(shouldRetryAsset(js200, false)).toBe(false);
  });

  test("a not-found (e.g. from the HTTP cache) is retried once", () => {
    expect(isUsableAsset(js404)).toBe(false);
    expect(shouldRetryAsset(js404, false)).toBe(true);
    expect(shouldRetryAsset(js404, true)).toBe(false);
  });

  test("a server error or an HTML fallback page is retried too", () => {
    expect(shouldRetryAsset(err500, false)).toBe(true);
    expect(shouldRetryAsset(html200, false)).toBe(true);
    expect(isUsableAsset(html200)).toBe(false);
  });

  test("no answer is not usable", () => {
    expect(isUsableAsset(null)).toBe(false);
    expect(isUsableAsset(undefined)).toBe(false);
  });

  test("the retried answer is used when it is OK", () => {
    expect(pickAssetAnswer(js404, js200)).toBe(js200);
    expect(pickAssetAnswer(html200, js200)).toBe(js200);
  });

  test("still missing after the retry: the fresher not-found is passed on", () => {
    const again = answer(404);
    expect(pickAssetAnswer(js404, again)).toBe(again);
  });

  test("retry failed (offline): the first answer is kept", () => {
    expect(pickAssetAnswer(js404, null)).toBe(js404);
  });

  test("an OK-but-HTML first answer is kept over a failed retry", () => {
    expect(pickAssetAnswer(html200, js404)).toBe(html200);
  });
});

describe("public/sw.js", () => {
  const sw = readFileSync(`${import.meta.dir}/../../public/sw.js`, "utf8");

  test("its copy gives the same answers as the tested helper", () => {
    const start = sw.indexOf("function isUsableAsset(");
    const end = sw.indexOf("/* end asset retry */");
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const copy = new Function(
      `${sw.slice(start, end)}; return { isUsableAsset, shouldRetryAsset, pickAssetAnswer };`,
    )() as {
      isUsableAsset: typeof isUsableAsset;
      shouldRetryAsset: typeof shouldRetryAsset;
      pickAssetAnswer: typeof pickAssetAnswer;
    };
    const all = [js200, js404, html200, err500, null];
    for (const a of all) {
      expect(copy.isUsableAsset(a)).toBe(isUsableAsset(a));
      for (const retried of [false, true])
        expect(copy.shouldRetryAsset(a, retried)).toBe(shouldRetryAsset(a, retried));
    }
    for (const first of [js200, js404, html200, err500])
      for (const retry of [js200, js404, html200, err500, null])
        expect(copy.pickAssetAnswer(first, retry)).toBe(pickAssetAnswer(first, retry));
  });

  test("cacheFirst retries with cache: reload and stores only usable answers", () => {
    const start = sw.indexOf("async function cacheFirst(");
    const body = sw.slice(start, sw.indexOf("\n}\n", start));
    expect(body).toContain("shouldRetryAsset(res, false)");
    expect(body).toContain('fetch(req, { cache: "reload" })');
    expect(body).toMatch(/if \(isUsableAsset\(res\)\) await cache\.put/);
  });

  test("handles the clear-missing-assets message and keeps the other handlers", () => {
    expect(sw).toContain('const CLEAR_ASSETS_MESSAGE = "lectureloop:clear-missing-assets"');
    expect(sw).toContain("type === CLEAR_ASSETS_MESSAGE");
    for (const ev of ["push", "notificationclick", "fetch", "install", "activate", "message"])
      expect(sw).toContain(`addEventListener("${ev}"`);
    expect(sw).toContain("function planRetention(");
  });
});

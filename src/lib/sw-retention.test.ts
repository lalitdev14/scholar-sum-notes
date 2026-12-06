import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { KEEP_VERSIONS, planRetention, type VersionEntry } from "./sw-retention";

const A: VersionEntry = { version: "a", assets: ["/assets/a1.js", "/assets/shared.css"] };
const B: VersionEntry = { version: "b", assets: ["/assets/b1.js", "/assets/shared.css"] };
const C: VersionEntry = { version: "c", assets: ["/assets/c1.js"] };

describe("planRetention", () => {
  test("keeps the current and the previous version", () => {
    expect(KEEP_VERSIONS).toBe(2);
    const plan = planRetention([A], B, [...A.assets]);
    expect(plan.history.map((e) => e.version)).toEqual(["b", "a"]);
    expect(plan.remove).toEqual([]);
  });

  test("deletes only versions older than the previous one", () => {
    const cached = ["/assets/a1.js", "/assets/shared.css", "/assets/b1.js"];
    const plan = planRetention([B, A], C, cached);
    expect(plan.history.map((e) => e.version)).toEqual(["c", "b"]);
    expect(plan.remove).toEqual(["/assets/a1.js"]);
  });

  test("a file shared by a kept version is not deleted", () => {
    const plan = planRetention([B, A], C, ["/assets/shared.css", "/assets/a1.js"]);
    expect(plan.remove).toEqual(["/assets/a1.js"]);
  });

  test("first run after the old service worker: cached files become the previous version", () => {
    const plan = planRetention([], B, ["/assets/a1.js", "/assets/shared.css"], 2, "a");
    expect(plan.history).toEqual([B, { version: "a", assets: ["/assets/a1.js"] }]);
    expect(plan.remove).toEqual([]);
  });

  test("runtime-cached files no version lists stay with the previous version for one deploy", () => {
    const first = planRetention([A], B, ["/assets/a1.js", "/assets/stray.js"]);
    expect(first.remove).toEqual([]);
    expect(first.history[1].assets).toContain("/assets/stray.js");
    const second = planRetention(first.history, C, ["/assets/a1.js", "/assets/stray.js"]);
    expect(second.remove.sort()).toEqual(["/assets/a1.js", "/assets/stray.js"]);
  });

  test("precaching the same version again changes nothing", () => {
    const plan = planRetention([B, A], B, [...A.assets, ...B.assets]);
    expect(plan.history.map((e) => e.version)).toEqual(["b", "a"]);
    expect(plan.remove).toEqual([]);
  });

  test("keep = 1 behaves like before (only the current version)", () => {
    const plan = planRetention([A], B, ["/assets/a1.js"], 1);
    expect(plan.history.map((e) => e.version)).toEqual(["b"]);
    expect(plan.remove).toEqual(["/assets/a1.js"]);
  });

  test("ignores malformed history entries", () => {
    const bad = [null, { version: "x" }] as unknown as VersionEntry[];
    const plan = planRetention(bad, B, []);
    expect(plan.history).toEqual([B]);
  });
});

describe("public/sw.js", () => {
  const sw = readFileSync(`${import.meta.dir}/../../public/sw.js`, "utf8");

  test("carries a copy of planRetention and keeps two versions", () => {
    expect(sw).toContain("function planRetention(");
    expect(sw).toMatch(/KEEP_VERSIONS\s*=\s*2/);
  });

  test("its copy gives the same answers as the tested helper", () => {
    const start = sw.indexOf("function planRetention(");
    const end = sw.indexOf("/* end planRetention */");
    expect(end).toBeGreaterThan(start);
    const copy = new Function(
      `${sw.slice(start, end)}; return planRetention;`,
    )() as typeof planRetention;
    const cases: [VersionEntry[], VersionEntry, string[], number, string | null][] = [
      [[A], B, [...A.assets], 2, null],
      [[B, A], C, ["/assets/a1.js", "/assets/shared.css", "/assets/b1.js"], 2, null],
      [[], B, ["/assets/a1.js", "/assets/shared.css"], 2, "a"],
      [[A], B, ["/assets/a1.js", "/assets/stray.js"], 2, null],
      [[A], B, ["/assets/a1.js"], 1, null],
    ];
    for (const args of cases) expect(copy(...args)).toEqual(planRetention(...args));
  });

  test("push and offline handlers are still there", () => {
    for (const ev of ["push", "notificationclick", "fetch", "install", "activate", "message"])
      expect(sw).toContain(`addEventListener("${ev}"`);
  });
});

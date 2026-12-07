import { describe, expect, test } from "bun:test";
import {
  DB_FLOOR,
  DEFAULT_THRESHOLD,
  HOLD_MS,
  QUIET_WARN_MS,
  THRESHOLD_MAX,
  THRESHOLD_MIN,
  clampThreshold,
  formatDb,
  initialHold,
  initialQuiet,
  meterFraction,
  rms,
  rmsToDbfs,
  smoothDb,
  stepHold,
  stepQuiet,
} from "./sound-check";

describe("dB conversion", () => {
  test("rms of a block", () => {
    expect(rms([])).toBe(0);
    expect(rms([0, 0, 0])).toBe(0);
    expect(rms([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5);
  });

  test("full scale is 0 dBFS, half is about -6", () => {
    expect(rmsToDbfs(1)).toBe(0);
    expect(rmsToDbfs(0.5)).toBeCloseTo(-6.02, 1);
    expect(rmsToDbfs(0.01)).toBeCloseTo(-40, 5);
  });

  test("silence and bad input hit the floor of -100", () => {
    expect(rmsToDbfs(0)).toBe(DB_FLOOR);
    expect(rmsToDbfs(1e-9)).toBe(DB_FLOOR);
    expect(rmsToDbfs(Number.NaN)).toBe(DB_FLOOR);
    expect(rmsToDbfs(-1)).toBe(DB_FLOOR);
  });

  test("never above 0", () => {
    expect(rmsToDbfs(2)).toBe(0);
  });

  test("formats with a real minus sign", () => {
    expect(formatDb(-38.4)).toBe("−38 dB");
    expect(formatDb(0)).toBe("0 dB");
  });

  test("meter fraction is clamped to 0…1", () => {
    expect(meterFraction(-80)).toBe(0);
    expect(meterFraction(-100)).toBe(0);
    expect(meterFraction(0)).toBe(1);
    expect(meterFraction(-40)).toBeCloseTo(0.5);
  });
});

describe("smoothing", () => {
  test("first reading is taken as is", () => {
    expect(smoothDb(null, -30)).toBe(-30);
  });

  test("moves part of the way to the new reading", () => {
    expect(smoothDb(-60, -30, 0.5)).toBe(-45);
    expect(smoothDb(-60, -30, 0)).toBe(-60);
    expect(smoothDb(-60, -30, 1)).toBe(-30);
  });

  test("converges on a steady level", () => {
    let v: number | null = -100;
    for (let i = 0; i < 40; i++) v = smoothDb(v, -20);
    expect(v!).toBeCloseTo(-20, 3);
  });
});

describe("threshold", () => {
  test("defaults and clamps to the slider range", () => {
    expect(clampThreshold(undefined)).toBe(DEFAULT_THRESHOLD);
    expect(clampThreshold("abc")).toBe(DEFAULT_THRESHOLD);
    expect(clampThreshold("-50")).toBe(-50);
    expect(clampThreshold(-90)).toBe(THRESHOLD_MIN);
    expect(clampThreshold(-5)).toBe(THRESHOLD_MAX);
    expect(DEFAULT_THRESHOLD).toBe(-45);
  });
});

describe("hold above threshold", () => {
  test("passes after about 1 s at or above the threshold", () => {
    let s = initialHold();
    for (let i = 0; i < 9; i++) s = stepHold(s, -30, -45, 100);
    expect(s.passed).toBe(false);
    s = stepHold(s, -45, -45, 100); // exactly at the threshold counts
    expect(s.passed).toBe(true);
    expect(HOLD_MS).toBe(1000);
  });

  test("a dip below starts the count over", () => {
    let s = initialHold();
    for (let i = 0; i < 8; i++) s = stepHold(s, -30, -45, 100);
    s = stepHold(s, -50, -45, 100);
    expect(s).toEqual({ aboveMs: 0, passed: false });
    for (let i = 0; i < 9; i++) s = stepHold(s, -30, -45, 100);
    expect(s.passed).toBe(false);
  });

  test("stays below forever: never passes", () => {
    let s = initialHold();
    for (let i = 0; i < 1000; i++) s = stepHold(s, -70, -45, 100);
    expect(s.passed).toBe(false);
  });

  test("once passed it stays passed", () => {
    let s = stepHold(initialHold(), -10, -45, 2000);
    expect(s.passed).toBe(true);
    s = stepHold(s, -90, -45, 100);
    expect(s.passed).toBe(true);
  });
});

describe("quiet warning timer", () => {
  test("warns after 15 s continuously below", () => {
    let s = initialQuiet();
    for (let i = 0; i < 149; i++) s = stepQuiet(s, -70, -45, 100);
    expect(s.warning).toBe(false);
    s = stepQuiet(s, -70, -45, 100);
    expect(s.warning).toBe(true);
    expect(QUIET_WARN_MS).toBe(15000);
  });

  test("clears when sound returns, and the count starts over", () => {
    let s = stepQuiet(initialQuiet(), -70, -45, 16000);
    expect(s.warning).toBe(true);
    s = stepQuiet(s, -40, -45, 100);
    expect(s).toEqual({ quietMs: 0, warning: false });
    s = stepQuiet(s, -70, -45, 14000);
    expect(s.warning).toBe(false);
  });

  test("returns the same object while loud (no re-render churn)", () => {
    const s = initialQuiet();
    expect(stepQuiet(s, -20, -45, 100)).toBe(s);
  });
});

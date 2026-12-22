import { describe, expect, test } from "bun:test";
import {
  DB_FLOOR,
  HOLD_MS,
  LEGACY_SOUND_CHECK_KEYS,
  OPTIMAL_SPEECH_DBFS,
  QUIET_WARN_MS,
  formatDb,
  initialHold,
  initialQuiet,
  levelState,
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

describe("fixed optimal speech level", () => {
  test("is a single fixed constant of -35 dBFS", () => {
    expect(OPTIMAL_SPEECH_DBFS).toBe(-35);
  });

  test("below the threshold is red (quiet)", () => {
    expect(levelState(-35.1)).toBe("quiet");
    expect(levelState(-36)).toBe("quiet");
    expect(levelState(-80)).toBe("quiet");
    expect(levelState(DB_FLOOR)).toBe("quiet");
  });

  test("exactly at the threshold is green (good)", () => {
    expect(levelState(-35)).toBe("good");
    expect(levelState(OPTIMAL_SPEECH_DBFS)).toBe("good");
  });

  test("above the threshold is green (good)", () => {
    expect(levelState(-34.9)).toBe("good");
    expect(levelState(-20)).toBe("good");
    expect(levelState(0)).toBe("good");
  });

  test("no reading yet is 'listening'", () => {
    expect(levelState(null)).toBe("listening");
    expect(levelState(Number.NaN)).toBe("listening");
  });

  test("hold and quiet timers agree with the colour at the fixed threshold", () => {
    const t = OPTIMAL_SPEECH_DBFS;
    expect(stepHold(initialHold(), t, t, HOLD_MS).passed).toBe(true);
    expect(stepHold(initialHold(), t - 0.1, t, HOLD_MS).passed).toBe(false);
    expect(stepQuiet(initialQuiet(), t - 0.1, t, QUIET_WARN_MS).warning).toBe(true);
    expect(stepQuiet(initialQuiet(), t, t, QUIET_WARN_MS).warning).toBe(false);
  });

  test("lists the old opt-in preference keys for clean-up", () => {
    expect(LEGACY_SOUND_CHECK_KEYS).toEqual([
      "lectureloop:sound-check",
      "lectureloop:sound-check-threshold",
    ]);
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

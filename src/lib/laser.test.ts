import { describe, expect, test } from "bun:test";
import {
  DEFAULT_LASER_COLOR,
  LASER_COLORS,
  LASER_MAX_POINTS,
  LASER_TIMING,
  LASER_TIMING_REDUCED,
  LASER_TRAIL_MS,
  addPoint,
  endStroke,
  glowPulse,
  isExpired,
  laserColorValue,
  laserKeyAction,
  laserTiming,
  parseLaserColor,
  pruneStrokes,
  smoothPath,
  startStroke,
  strokeOpacity,
} from "./laser";

describe("laser stroke fade", () => {
  test("fully visible while held, however long", () => {
    const s = startStroke(1, "#f00", 0, 0, 0);
    expect(strokeOpacity(s, 10_000, LASER_TIMING)).toBe(1);
    expect(isExpired(s, 10_000, LASER_TIMING)).toBe(false);
  });

  test("after release: holds, fades, and is gone about 1.2 s after the last movement", () => {
    const s = startStroke(1, "#f00", 0, 0, 0);
    addPoint(s, 10, 0, 100);
    addPoint(s, 20, 0, 200);
    endStroke(s, 500); // pen lifted 300 ms after the last movement
    expect(strokeOpacity(s, 200 + LASER_TIMING.hold, LASER_TIMING)).toBe(1);
    const mid = strokeOpacity(s, 200 + LASER_TIMING.hold + LASER_TIMING.fade / 2, LASER_TIMING);
    expect(mid).toBeCloseTo(0.5, 5);
    expect(isExpired(s, 200 + 1100, LASER_TIMING)).toBe(false);
    expect(isExpired(s, 200 + 1200, LASER_TIMING)).toBe(true);
    expect(strokeOpacity(s, 200 + 1200, LASER_TIMING)).toBe(0);
  });

  test("a tap with no movement fades from the moment it is lifted", () => {
    const s = startStroke(1, "#f00", 5, 5, 0);
    endStroke(s, 800);
    expect(s.lastT).toBe(800);
    expect(isExpired(s, 1900, LASER_TIMING)).toBe(false);
    expect(isExpired(s, 2000, LASER_TIMING)).toBe(true);
  });

  test("strokes fade independently", () => {
    const a = startStroke(1, "#f00", 0, 0, 0);
    endStroke(a, 0);
    const b = startStroke(2, "#f00", 0, 0, 1000);
    endStroke(b, 1000);
    const c = startStroke(3, "#f00", 0, 0, 1100); // still held
    const left = pruneStrokes([a, b, c], 1500, LASER_TIMING);
    expect(left.map((s) => s.id)).toEqual([2, 3]);
    expect(strokeOpacity(b, 1500, LASER_TIMING)).toBeGreaterThan(0.5);
    expect(pruneStrokes([a, b, c], 2300, LASER_TIMING).map((s) => s.id)).toEqual([3]);
  });

  test("reduced motion removes the trail quickly, with no long fade", () => {
    expect(laserTiming(true)).toBe(LASER_TIMING_REDUCED);
    expect(laserTiming(false)).toBe(LASER_TIMING);
    expect(LASER_TIMING_REDUCED.fade).toBeLessThanOrEqual(100);
    const s = startStroke(1, "#f00", 0, 0, 0);
    endStroke(s, 0);
    const t = LASER_TIMING_REDUCED;
    expect(isExpired(s, t.hold + t.fade, t)).toBe(true);
    expect(t.hold + t.fade).toBeLessThan(LASER_TIMING.hold + LASER_TIMING.fade);
  });
});

describe("laser trail points", () => {
  test("skips jitter and records movement", () => {
    const s = startStroke(1, "#f00", 0, 0, 0);
    expect(addPoint(s, 0.3, 0.2, 10)).toBe(false);
    expect(s.lastT).toBe(0);
    expect(addPoint(s, 5, 5, 20)).toBe(true);
    expect(s.points).toHaveLength(2);
    expect(s.lastT).toBe(20);
  });

  test("old points drop off a long held stroke (newest kept)", () => {
    const s = startStroke(1, "#f00", 0, 0, 0);
    for (let i = 1; i <= 100; i++) addPoint(s, i * 3, 0, i * 50);
    const now = 100 * 50;
    expect(s.points[0]!.t).toBeGreaterThanOrEqual(now - LASER_TRAIL_MS);
    expect(s.points[s.points.length - 1]!.t).toBe(now);
  });

  test("point count is capped", () => {
    const s = startStroke(1, "#f00", 0, 0, 0);
    for (let i = 1; i <= LASER_MAX_POINTS + 200; i++) addPoint(s, i * 2, 0, i);
    expect(s.points.length).toBeLessThanOrEqual(LASER_MAX_POINTS);
  });

  test("smooth path goes through midpoints with the points as controls", () => {
    expect(smoothPath([])).toEqual([]);
    expect(smoothPath([{ x: 1, y: 2 }])).toEqual([{ op: "M", x: 1, y: 2 }]);
    expect(
      smoothPath([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ]),
    ).toEqual([
      { op: "M", x: 0, y: 0 },
      { op: "L", x: 10, y: 0 },
    ]);
    const cmds = smoothPath([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
    expect(cmds).toEqual([
      { op: "M", x: 0, y: 0 },
      { op: "Q", cx: 10, cy: 0, x: 10, y: 5 },
      { op: "L", x: 10, y: 10 },
    ]);
  });
});

describe("laser colours and keys", () => {
  test("four colours, red by default; unknown stored values fall back to red", () => {
    expect(LASER_COLORS.map((c) => c.id)).toEqual(["red", "green", "violet", "yellow"]);
    expect(DEFAULT_LASER_COLOR).toBe("red");
    expect(parseLaserColor(null)).toBe("red");
    expect(parseLaserColor("purple")).toBe("red");
    expect(parseLaserColor("green")).toBe("green");
    expect(laserColorValue("yellow")).toMatch(/^#/);
  });

  test("L toggles, Esc turns off only when on, ignored in text fields or with modifiers", () => {
    expect(laserKeyAction({ key: "l" }, false, false)).toBe("toggle");
    expect(laserKeyAction({ key: "L" }, true, false)).toBe("toggle");
    expect(laserKeyAction({ key: "Escape" }, true, false)).toBe("off");
    expect(laserKeyAction({ key: "Escape" }, false, false)).toBeNull();
    expect(laserKeyAction({ key: "l" }, false, true)).toBeNull();
    expect(laserKeyAction({ key: "l", metaKey: true }, false, false)).toBeNull();
    expect(laserKeyAction({ key: "k" }, false, false)).toBeNull();
  });

  test("glow pulse is constant with reduced motion", () => {
    expect(glowPulse(0, true)).toBe(glowPulse(450, true));
    expect(glowPulse(0, false)).not.toBe(glowPulse(225, false));
  });
});

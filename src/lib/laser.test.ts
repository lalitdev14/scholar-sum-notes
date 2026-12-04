import {
  DEFAULT_LASER_COLOR,
  LASER_COLORS,
  LASER_HEAD_WIDTH,
  LASER_LIFE_MS,
  LASER_LIFE_REDUCED_MS,
  LASER_MAX_POINTS,
  addPoint,
  endStroke,
  glowPulse,
  isExpired,
  laserColorValue,
  laserKeyAction,
  laserLife,
  parseLaserColor,
  pruneStrokes,
  startStroke,
  taperAt,
  taperedSegments,
  trimTrail,
  visibleTrail,
  type LaserStroke,
} from "./laser";

const L = LASER_LIFE_MS;

/** A stroke moving right 10 px every 50 ms from t=0 to t=`until`. */
function moving(until: number): LaserStroke {
  const s = startStroke(1, "#f00", 0, 0, 0);
  for (let t = 50; t <= until; t += 50) addPoint(s, t / 5, 0, t);
  return s;
}

describe("laser per-point expiry (snake)", () => {
  test("each point lives about 0.6 s; 0.3 s with reduced motion", () => {
    expect(L).toBeGreaterThanOrEqual(500);
    expect(L).toBeLessThanOrEqual(700);
    expect(LASER_LIFE_REDUCED_MS).toBeGreaterThanOrEqual(250);
    expect(LASER_LIFE_REDUCED_MS).toBeLessThanOrEqual(350);
    expect(laserLife(false)).toBe(L);
    expect(laserLife(true)).toBe(LASER_LIFE_REDUCED_MS);
  });

  test("while moving, only the last ~0.6 s of points is visible and the tail retracts", () => {
    const s = moving(3000);
    const trail = visibleTrail(s.points, 3000, L);
    // Live points: drawn within the last 600 ms (2450…3000) → 12, plus the tail tip.
    const live = trail.filter((p) => p.k > 0);
    expect(live).toHaveLength(12);
    expect(trail[0]!.x).toBeGreaterThanOrEqual((3000 - L - 50) / 5);
    expect(trail[trail.length - 1]).toEqual({ x: 600, y: 0, k: 1 });
    // 100 ms later (no new points) the tail has moved forward by ~20 px.
    const later = visibleTrail(s.points, 3100, L);
    expect(later[0]!.x).toBeCloseTo(trail[0]!.x + 20, 5);
  });

  test("the tail tip slides smoothly between points (interpolated)", () => {
    const s = moving(1000);
    // At now=725, the cut-off time is 125 → between the points at 100 (x=20) and 150 (x=30).
    const trail = visibleTrail(s.points, 725, L);
    expect(trail[0]).toEqual({ x: 25, y: 0, k: 0 });
    expect(trail[1]!.x).toBe(30);
  });

  test("after the pen stops, the trail retracts into the tip and is gone within ~0.6 s", () => {
    const s = moving(1000);
    endStroke(s, 1000);
    const half = visibleTrail(s.points, 1000 + L / 2, L);
    expect(half.length).toBeGreaterThan(1);
    expect(half.length).toBeLessThan(visibleTrail(s.points, 1000, L).length);
    expect(isExpired(s, 1000 + L - 1, L)).toBe(false);
    expect(isExpired(s, 1000 + L, L)).toBe(true);
    expect(visibleTrail(s.points, 1000 + L, L)).toEqual([]);
    expect(pruneStrokes([s], 1000 + L, L)).toEqual([]);
  });

  test("a held stroke is kept (head dot) even when its points have expired", () => {
    const s = moving(500);
    expect(isExpired(s, 5000, L)).toBe(false);
    expect(visibleTrail(s.points, 5000, L)).toEqual([]);
    expect(pruneStrokes([s], 5000, L)).toEqual([s]);
  });

  test("a tap with no movement shows its dot for a full life from the lift", () => {
    const s = startStroke(1, "#f00", 5, 5, 0);
    endStroke(s, 800);
    expect(s.lastT).toBe(800);
    expect(isExpired(s, 800 + L - 1, L)).toBe(false);
    expect(isExpired(s, 800 + L, L)).toBe(true);
  });

  test("strokes expire independently", () => {
    const a = startStroke(1, "#f00", 0, 0, 0);
    endStroke(a, 0);
    const b = startStroke(2, "#f00", 0, 0, 1000);
    endStroke(b, 1000);
    const c = startStroke(3, "#f00", 0, 0, 1100); // still held
    expect(pruneStrokes([a, b, c], 1300, L).map((s) => s.id)).toEqual([2, 3]);
    expect(pruneStrokes([a, b, c], 1700, L).map((s) => s.id)).toEqual([3]);
  });

  test("reduced motion: a shorter trail", () => {
    const s = moving(1000);
    endStroke(s, 1000);
    const R = laserLife(true);
    expect(isExpired(s, 1000 + R, R)).toBe(true);
    expect(visibleTrail(s.points, 1000, R).length).toBeLessThan(
      visibleTrail(s.points, 1000, L).length,
    );
  });

  test("trimming drops expired points but keeps one for the tail and all live ones", () => {
    const s = moving(3000);
    trimTrail(s, 3000, L);
    expect(s.points[0]!.t).toBe(2400); // one expired point before the first live (2450)
    expect(s.points[1]!.t).toBe(2450);
    expect(s.points[s.points.length - 1]!.t).toBe(3000);
    const t = startStroke(1, "#f00", 0, 0, 0);
    trimTrail(t, 10_000, L);
    expect(t.points).toHaveLength(1); // never empties a stroke
  });
});

describe("laser trail points and taper", () => {
  test("skips jitter and records movement", () => {
    const s = startStroke(1, "#f00", 0, 0, 0);
    expect(addPoint(s, 0.3, 0.2, 10)).toBe(false);
    expect(s.lastT).toBe(0);
    expect(addPoint(s, 5, 5, 20)).toBe(true);
    expect(s.points).toHaveLength(2);
    expect(s.lastT).toBe(20);
  });

  test("point count is capped", () => {
    const s = startStroke(1, "#f00", 0, 0, 0);
    for (let i = 1; i <= LASER_MAX_POINTS + 200; i++) addPoint(s, i * 2, 0, i);
    expect(s.points.length).toBeLessThanOrEqual(LASER_MAX_POINTS);
  });

  test("width and opacity grow segment by segment from tail to head", () => {
    const s = moving(3000);
    const segs = taperedSegments(visibleTrail(s.points, 3000, L));
    expect(segs.length).toBeGreaterThan(5);
    for (let i = 1; i < segs.length; i++) {
      expect(segs[i]!.width).toBeGreaterThanOrEqual(segs[i - 1]!.width);
      expect(segs[i]!.alpha).toBeGreaterThanOrEqual(segs[i - 1]!.alpha);
    }
    expect(segs[0]!.width).toBeLessThan(LASER_HEAD_WIDTH / 2);
    expect(segs[0]!.alpha).toBeLessThan(0.6);
    expect(segs[segs.length - 1]!.width).toBeCloseTo(LASER_HEAD_WIDTH, 5);
    expect(segs[segs.length - 1]!.alpha).toBe(1);
  });

  test("segments join up with no gaps, from the tail tip to the head", () => {
    const s = moving(3000);
    const trail = visibleTrail(s.points, 3000, L);
    const segs = taperedSegments(trail);
    expect(segs).toHaveLength(trail.length - 1);
    expect(segs[0]!.x0).toBe(trail[0]!.x);
    expect(segs[segs.length - 1]!.x1).toBe(600);
    for (let i = 1; i < segs.length; i++) {
      expect(segs[i]!.x0).toBe(segs[i - 1]!.x1);
      expect(segs[i]!.y0).toBe(segs[i - 1]!.y1);
    }
    // A big jump (fast move) is still one connected segment.
    const fast = startStroke(1, "#f00", 0, 0, 0);
    addPoint(fast, 500, 300, 16);
    const fs = taperedSegments(visibleTrail(fast.points, 16, L));
    expect(fs).toHaveLength(1);
    expect([fs[0]!.x0, fs[0]!.y0, fs[0]!.x1, fs[0]!.y1]).toEqual([0, 0, 500, 300]);
  });

  test("taper: points about to vanish are thin and faint; fresh head points are full", () => {
    expect(taperAt(0, 0.1).width).toBeLessThan(1);
    expect(taperAt(0, 0.1).alpha).toBeLessThan(0.2);
    expect(taperAt(1, 1)).toEqual({ width: LASER_HEAD_WIDTH, alpha: 1 });
    expect(taperedSegments([])).toEqual([]);
    expect(taperedSegments([{ x: 1, y: 1, k: 1 }])).toEqual([]);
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

/**
 * Laser pointer: pure trail logic (no DOM). A laser stroke is a list of timestamped points.
 * Every point lives for a fixed short time from when it was drawn, so the trail behaves like
 * a "snake": only a short glowing piece follows the pen, its tail keeps retracting, and when
 * the pen stops the rest slides into the tip and disappears. Laser strokes are never part of
 * a page (not saved, exported, synced or undone); they only live in the overlay that draws them.
 */

export type LaserPoint = { x: number; y: number; t: number };

export type LaserStroke = {
  id: number;
  color: string;
  points: LaserPoint[];
  /** Time of the last movement (or of the lift, for a single tap). */
  lastT: number;
  /** True while the pen/finger/button is still down. */
  active: boolean;
};

/** How long each trail point stays visible after it was drawn (normal motion). */
export const LASER_LIFE_MS = 600;
/** Reduced motion: a shorter trail. */
export const LASER_LIFE_REDUCED_MS = 300;
/** Hard cap on points per stroke (memory / frame time). */
export const LASER_MAX_POINTS = 400;
/** Movements shorter than this (CSS px) are ignored as jitter. */
export const LASER_MIN_STEP = 1;
/** Beam width (CSS px) at the head and at the very tip of the tail. */
export const LASER_HEAD_WIDTH = 6;
export const LASER_TAIL_WIDTH = 0.8;

/** Point life for the current motion preference. */
export function laserLife(reducedMotion: boolean): number {
  return reducedMotion ? LASER_LIFE_REDUCED_MS : LASER_LIFE_MS;
}

export const LASER_COLORS = [
  { id: "red", label: "Red", color: "#ff2a2a" },
  { id: "green", label: "Green", color: "#22e05a" },
  { id: "violet", label: "Violet", color: "#8b5cff" },
  { id: "yellow", label: "Yellow", color: "#ffd21f" },
] as const;
export type LaserColorId = (typeof LASER_COLORS)[number]["id"];
export const DEFAULT_LASER_COLOR: LaserColorId = "red";
export const LASER_COLOR_KEY = "lectureloop:laser-color";

/** A stored colour id, or red when it is missing or unknown. */
export function parseLaserColor(raw: string | null | undefined): LaserColorId {
  return LASER_COLORS.some((c) => c.id === raw) ? (raw as LaserColorId) : DEFAULT_LASER_COLOR;
}

export function laserColorValue(id: LaserColorId): string {
  return (LASER_COLORS.find((c) => c.id === id) ?? LASER_COLORS[0]).color;
}

export function startStroke(id: number, color: string, x: number, y: number, t: number) {
  return { id, color, points: [{ x, y, t }], lastT: t, active: true } satisfies LaserStroke;
}

/**
 * Adds a point to a stroke (in place). Jitter below `LASER_MIN_STEP` is skipped and the
 * oldest points drop off over the point cap. Returns whether the point was added.
 */
export function addPoint(stroke: LaserStroke, x: number, y: number, t: number): boolean {
  const last = stroke.points[stroke.points.length - 1];
  if (last && Math.abs(x - last.x) + Math.abs(y - last.y) < LASER_MIN_STEP) return false;
  stroke.points.push({ x, y, t });
  stroke.lastT = t;
  const over = stroke.points.length - LASER_MAX_POINTS;
  if (over > 0) stroke.points.splice(0, over);
  return true;
}

/**
 * Drops points that expired more than one point ago (in place). One expired point is kept
 * before the first live one so the tail can retract smoothly between them.
 */
export function trimTrail(stroke: LaserStroke, now: number, life: number) {
  const pts = stroke.points;
  let firstLive = 0;
  while (firstLive < pts.length && now - pts[firstLive]!.t >= life) firstLive++;
  const drop = Math.min(firstLive - 1, pts.length - 1);
  if (drop > 0) pts.splice(0, drop);
}

export function endStroke(stroke: LaserStroke, t: number) {
  stroke.active = false;
  // A tap with no movement still shows its dot for a full point life after the lift.
  if (stroke.points.length <= 1) {
    stroke.lastT = t;
    const p = stroke.points[0];
    if (p) p.t = t;
  }
}

/** True once a released stroke has retracted completely (it can be dropped). */
export function isExpired(stroke: LaserStroke, now: number, life: number): boolean {
  if (stroke.active) return false;
  const head = stroke.points[stroke.points.length - 1];
  return !head || now - head.t >= life;
}

/** Trims every stroke and keeps the ones still visible (or held) at `now`. */
export function pruneStrokes(strokes: LaserStroke[], now: number, life: number): LaserStroke[] {
  const left = strokes.filter((s) => !isExpired(s, now, life));
  for (const s of left) trimTrail(s, now, life);
  return left;
}

/** A trail point with its remaining life `k` (1 = just drawn, 0 = about to vanish). */
export type TrailPoint = { x: number; y: number; k: number };

/**
 * The visible part of a trail at `now`: the live points (each with its remaining life), plus
 * an interpolated tail tip where the trail has retracted to between the last expired point
 * and the first live one. Empty when nothing is left.
 */
export function visibleTrail(
  points: readonly LaserPoint[],
  now: number,
  life: number,
): TrailPoint[] {
  const out: TrailPoint[] = [];
  let first = 0;
  while (first < points.length && now - points[first]!.t >= life) first++;
  if (first === points.length) return out;
  if (first > 0) {
    const a = points[first - 1]!;
    const b = points[first]!;
    const span = b.t - a.t;
    // Fraction of the a→b segment already eaten by the retracting tail.
    const f = span > 0 ? Math.min(1, Math.max(0, (now - life - a.t) / span)) : 1;
    if (f < 1) out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, k: 0 });
  }
  for (let i = first; i < points.length; i++) {
    const p = points[i]!;
    out.push({ x: p.x, y: p.y, k: Math.max(0, Math.min(1, 1 - (now - p.t) / life)) });
  }
  return out;
}

/** One piece of the tapered trail: a quadratic curve with its own width and opacity. */
export type TrailSegment = {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  width: number;
  alpha: number;
};

/** Width and opacity for a point with remaining life `k`, and how far along the trail it is. */
export function taperAt(k: number, along: number): { width: number; alpha: number } {
  // Thin and transparent at the tail, full width and opacity at the head. The position along
  // the trail keeps a visible taper even when every point was drawn at the same moment.
  const s = Math.max(0, Math.min(1, Math.min(k * 1.6, 0.35 + 0.65 * along)));
  return {
    width: LASER_TAIL_WIDTH + (LASER_HEAD_WIDTH - LASER_TAIL_WIDTH) * s,
    alpha: Math.min(1, 0.08 + 0.92 * Math.sqrt(s)),
  };
}

/**
 * The trail as tapered segments from tail to head (the usual smooth-freehand construction:
 * curves through the midpoints with the points as control points). Width and opacity grow
 * segment by segment toward the head.
 */
export function taperedSegments(trail: readonly TrailPoint[]): TrailSegment[] {
  const n = trail.length;
  if (n < 2) return [];
  const segs: TrailSegment[] = [];
  const mid = (a: TrailPoint, b: TrailPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  for (let i = 0; i < n - 1; i++) {
    const p = trail[i]!;
    const q = trail[i + 1]!;
    // Start: the tail tip for the first segment, otherwise the previous midpoint.
    const start = i === 0 ? p : mid(trail[i - 1]!, p);
    // End: the head for the last segment, otherwise the next midpoint.
    const end = i === n - 2 ? q : mid(p, q);
    const cx = i === 0 ? (start.x + end.x) / 2 : p.x;
    const cy = i === 0 ? (start.y + end.y) / 2 : p.y;
    const { width, alpha } = taperAt((p.k + q.k) / 2, (i + 1) / (n - 1));
    segs.push({ x0: start.x, y0: start.y, cx, cy, x1: end.x, y1: end.y, width, alpha });
  }
  return segs;
}

/** Gentle glow pulse (0…1) for the laser dot; constant with reduced motion. */
export function glowPulse(now: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0.5;
  return 0.5 + 0.5 * Math.sin((now / 900) * Math.PI * 2);
}

/** What a key press does to the laser: toggle (`L`), turn off (`Esc`, when on), or nothing. */
export function laserKeyAction(
  e: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean },
  laserOn: boolean,
  inTextField: boolean,
): "toggle" | "off" | null {
  if (inTextField || e.metaKey || e.ctrlKey || e.altKey) return null;
  if (e.key === "l" || e.key === "L") return "toggle";
  if (e.key === "Escape" && laserOn) return "off";
  return null;
}

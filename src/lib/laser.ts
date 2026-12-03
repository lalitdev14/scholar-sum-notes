/**
 * Laser pointer: pure trail logic (no DOM). A laser stroke is a list of timestamped points;
 * it stays fully visible while it is being drawn, then fades out shortly after the last
 * movement and is dropped. Laser strokes are never part of a page (not saved, exported,
 * synced or undone); they only live in the overlay that draws them.
 */

export type LaserPoint = { x: number; y: number; t: number };

export type LaserStroke = {
  id: number;
  color: string;
  points: LaserPoint[];
  /** Time of the last movement (or of the press, for a single tap). */
  lastT: number;
  /** True while the pen/finger/button is still down. */
  active: boolean;
};

export type LaserTiming = {
  /** How long a stroke stays fully visible after the last movement. */
  hold: number;
  /** How long it then takes to fade out. */
  fade: number;
};

/** Normal motion: fully visible for 0.2 s after the pen stops, then a 1 s fade. */
export const LASER_TIMING: LaserTiming = { hold: 200, fade: 1000 };
/** Reduced motion: no long fade, the trail is simply removed shortly after the pen stops. */
export const LASER_TIMING_REDUCED: LaserTiming = { hold: 350, fade: 80 };

/** While a stroke is held down and keeps moving, its oldest points drop off after this. */
export const LASER_TRAIL_MS = 2500;
/** Hard cap on points per stroke (memory / frame time). */
export const LASER_MAX_POINTS = 600;
/** Movements shorter than this (CSS px) are ignored as jitter. */
export const LASER_MIN_STEP = 1;

export function laserTiming(reducedMotion: boolean): LaserTiming {
  return reducedMotion ? LASER_TIMING_REDUCED : LASER_TIMING;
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
 * Adds a point to a stroke (in place). Jitter below `LASER_MIN_STEP` is skipped; the
 * oldest points drop off once the stroke is longer than the trail window or the point cap.
 * Returns whether the point was added.
 */
export function addPoint(stroke: LaserStroke, x: number, y: number, t: number): boolean {
  const last = stroke.points[stroke.points.length - 1];
  if (last && Math.abs(x - last.x) + Math.abs(y - last.y) < LASER_MIN_STEP) return false;
  stroke.points.push({ x, y, t });
  stroke.lastT = t;
  trimTrail(stroke, t);
  return true;
}

/** Drops points older than the trail window (keeping at least the newest one) and over the cap. */
export function trimTrail(stroke: LaserStroke, now: number) {
  const pts = stroke.points;
  let drop = 0;
  while (drop < pts.length - 1 && now - pts[drop]!.t > LASER_TRAIL_MS) drop++;
  drop = Math.max(drop, pts.length - LASER_MAX_POINTS);
  if (drop > 0) pts.splice(0, drop);
}

export function endStroke(stroke: LaserStroke, t: number) {
  stroke.active = false;
  // A tap with no movement still shows its dot for the full hold + fade.
  if (stroke.points.length <= 1) stroke.lastT = t;
}

/** 0…1 opacity of a stroke at `now`: 1 while held / just after the last movement, then fading. */
export function strokeOpacity(stroke: LaserStroke, now: number, timing: LaserTiming): number {
  if (stroke.active) return 1;
  const since = now - stroke.lastT - timing.hold;
  if (since <= 0) return 1;
  if (timing.fade <= 0) return 0;
  return Math.max(0, 1 - since / timing.fade);
}

/** True once a released stroke has fully faded (it can be dropped). */
export function isExpired(stroke: LaserStroke, now: number, timing: LaserTiming): boolean {
  return !stroke.active && now - stroke.lastT >= timing.hold + timing.fade;
}

/** The strokes still visible at `now` (each fades on its own clock). */
export function pruneStrokes(
  strokes: LaserStroke[],
  now: number,
  timing: LaserTiming,
): LaserStroke[] {
  return strokes.filter((s) => !isExpired(s, now, timing));
}

/**
 * A smooth path through the points: quadratic curves through the midpoints, each point a
 * control point (the usual "smooth freehand" construction). Returned as drawing commands so
 * the canvas code stays trivial.
 */
export type PathCmd =
  | { op: "M"; x: number; y: number }
  | { op: "L"; x: number; y: number }
  | { op: "Q"; cx: number; cy: number; x: number; y: number };

export function smoothPath(points: readonly { x: number; y: number }[]): PathCmd[] {
  if (points.length === 0) return [];
  const first = points[0]!;
  const cmds: PathCmd[] = [{ op: "M", x: first.x, y: first.y }];
  if (points.length === 1) return cmds;
  if (points.length === 2) {
    cmds.push({ op: "L", x: points[1]!.x, y: points[1]!.y });
    return cmds;
  }
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const n = points[i + 1]!;
    cmds.push({ op: "Q", cx: p.x, cy: p.y, x: (p.x + n.x) / 2, y: (p.y + n.y) / 2 });
  }
  const last = points[points.length - 1]!;
  cmds.push({ op: "L", x: last.x, y: last.y });
  return cmds;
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

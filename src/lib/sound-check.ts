/**
 * Pure helpers for the "Check room sound before recording" option in the Transcribe tab.
 *
 * Levels are dBFS (decibels relative to digital full scale, from the RMS of the microphone
 * samples): 0 dBFS is the loudest the input can go, silence approaches the floor. This is a
 * relative level, not a calibrated sound-level meter (dB SPL needs hardware calibration).
 */

/** Lowest level reported; digital silence would otherwise be -Infinity. */
export const DB_FLOOR = -100;
/** Sensitivity slider range and default ("optimal level" threshold). */
export const THRESHOLD_MIN = -60;
export const THRESHOLD_MAX = -25;
export const DEFAULT_THRESHOLD = -45;
/** The level must stay at or above the threshold this long before recording starts. */
export const HOLD_MS = 1000;
/** While recording, this long continuously below the threshold shows the quiet warning. */
export const QUIET_WARN_MS = 15000;
/** The meter updates about 10 times a second. */
export const METER_INTERVAL_MS = 100;
/** Display range of the meter bar. */
export const METER_MIN_DB = -80;
export const METER_MAX_DB = 0;

export const SOUND_CHECK_KEY = "lectureloop:sound-check";
export const SOUND_THRESHOLD_KEY = "lectureloop:sound-check-threshold";

/** Root mean square of a block of samples (-1…1). */
export function rms(samples: ArrayLike<number>): number {
  const n = samples.length;
  if (!n) return 0;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i]!;
    sq += v * v;
  }
  return Math.sqrt(sq / n);
}

/** RMS amplitude → dBFS, never below `floor`. */
export function rmsToDbfs(value: number, floor = DB_FLOOR): number {
  if (!(value > 0) || !Number.isFinite(value)) return floor;
  return Math.max(floor, Math.min(0, 20 * Math.log10(value)));
}

/**
 * Exponential smoothing of a dB reading. `alpha` (0…1) is how much of the new reading is
 * taken each step; a missing previous value takes the new reading as is.
 */
export function smoothDb(prev: number | null, next: number, alpha = 0.3): number {
  if (prev === null || !Number.isFinite(prev)) return next;
  const a = Math.min(1, Math.max(0, alpha));
  return prev + a * (next - prev);
}

/** Keeps a sensitivity value inside the slider range (falls back to the default). */
export function clampThreshold(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_THRESHOLD;
  return Math.round(Math.min(THRESHOLD_MAX, Math.max(THRESHOLD_MIN, n)));
}

/** Position of a dB level on the meter bar, 0…1. */
export function meterFraction(db: number, min = METER_MIN_DB, max = METER_MAX_DB): number {
  if (!Number.isFinite(db)) return 0;
  return Math.min(1, Math.max(0, (db - min) / (max - min)));
}

/** "-38 dB" (the minus sign is a real minus for screen readers and typography). */
export function formatDb(db: number): string {
  const r = Math.round(db);
  return r < 0 ? `−${Math.abs(r)} dB` : `${r} dB`;
}

// ---------------------------------------------------------------- hold above threshold

export type HoldState = { aboveMs: number; passed: boolean };

export const initialHold = (): HoldState => ({ aboveMs: 0, passed: false });

/**
 * One meter tick of the pre-recording check: the time at or above the threshold adds up, any
 * reading below it starts over, and once it reaches `holdMs` the check has passed (and stays
 * passed).
 */
export function stepHold(
  state: HoldState,
  db: number,
  threshold: number,
  dtMs: number,
  holdMs = HOLD_MS,
): HoldState {
  if (state.passed) return state;
  if (db < threshold) return { aboveMs: 0, passed: false };
  const aboveMs = state.aboveMs + Math.max(0, dtMs);
  return { aboveMs, passed: aboveMs >= holdMs };
}

// ---------------------------------------------------------------- quiet warning

export type QuietState = { quietMs: number; warning: boolean };

export const initialQuiet = (): QuietState => ({ quietMs: 0, warning: false });

/**
 * One meter tick while recording: time below the threshold adds up and shows the warning after
 * `warnAfterMs`; a reading at or above the threshold clears it straight away.
 */
export function stepQuiet(
  state: QuietState,
  db: number,
  threshold: number,
  dtMs: number,
  warnAfterMs = QUIET_WARN_MS,
): QuietState {
  if (db >= threshold) return state.quietMs || state.warning ? initialQuiet() : state;
  const quietMs = state.quietMs + Math.max(0, dtMs);
  return { quietMs, warning: quietMs >= warnAfterMs };
}

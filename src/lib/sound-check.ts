/**
 * Pure helpers for the room sound check that opens every time the student presses
 * "Start transcribing", and for the quiet warning while recording.
 *
 * Levels are dBFS (decibels relative to digital full scale, from the RMS of the microphone
 * samples): 0 dBFS is the loudest the input can go, silence approaches the floor. This is a
 * relative level, not a calibrated sound-level meter (dB SPL needs hardware calibration).
 */

/** Lowest level reported; digital silence would otherwise be -Infinity. */
export const DB_FLOOR = -100;

/**
 * The fixed "optimal speech level": the smoothed RMS input level (dBFS) at or above which speech
 * is loud enough to be recognised and transcribed reliably. Below it the meter is red ("Too
 * quiet"), at or above it green ("Good"). The student cannot change it.
 *
 * Why −35 dBFS:
 *  - The nominal level for active speech in digital audio is −26 dBov (≈ dBFS) RMS, from
 *    ITU-T P.56 (objective measurement of active speech level) and the telephony / VoIP level
 *    plans built on it (ITU-T G.711 / P.800 test material is normalised to −26 dBov).
 *  - Google's speech guidance (Assistant SDK "Best Practices for Audio") asks for speech peaks of
 *    about −20 to −10 dBFS without clipping. Speech has a crest factor (peak − RMS) of roughly
 *    12–15 dB, so those peaks correspond to an RMS of about −35 to −22 dBFS.
 *  - Speech-to-text accuracy falls off quickly once input drops towards −40 dBFS RMS and below,
 *    where the signal approaches the noise floor of typical laptop / phone microphones.
 *  - Our meter's smoothed RMS also averages in the short pauses between words, which reads a few
 *    dB below the active-speech level. −35 dBFS therefore sits at the bottom of the "clear speech"
 *    band (≈ 9 dB under the −26 dBov nominal level), so ordinary speech near the microphone passes
 *    while a distant or very quiet lecturer is flagged.
 *
 * Sources:
 *  - ITU-T Recommendation P.56, "Objective measurement of active speech level".
 *  - Google Assistant SDK, "Best Practices for Audio":
 *    https://developers.google.com/assistant/sdk/guides/library/python/best-practices/audio
 *  - Google Cloud Speech-to-Text On-Device, "Microphone placement":
 *    https://cloud.google.com/speech-to-text/ondevice/docs/microphone
 *  - Microsoft, "Best Practices for Enabling Voice Recognition" (gain too low or too high hurts
 *    accuracy): https://learn.microsoft.com/en-us/previous-versions/bb415624(v=msdn.10)
 */
export const OPTIMAL_SPEECH_DBFS = -35;
/** The level must stay at or above the threshold this long before recording starts. */
export const HOLD_MS = 1000;
/** While recording, this long continuously below the threshold shows the quiet warning. */
export const QUIET_WARN_MS = 15000;
/** The meter updates about 10 times a second. */
export const METER_INTERVAL_MS = 100;
/** Display range of the meter bar. */
export const METER_MIN_DB = -80;
export const METER_MAX_DB = 0;

/** Preferences saved by the earlier opt-in sound check; no longer read, removed on load. */
export const LEGACY_SOUND_CHECK_KEYS = [
  "lectureloop:sound-check",
  "lectureloop:sound-check-threshold",
] as const;

export type LevelState = "listening" | "quiet" | "good";

/**
 * The meter's colour/state: "listening" before the first reading, "quiet" (red) below the
 * threshold, "good" (green) at or above it.
 */
export function levelState(db: number | null, threshold = OPTIMAL_SPEECH_DBFS): LevelState {
  if (db === null || Number.isNaN(db)) return "listening";
  return db >= threshold ? "good" : "quiet";
}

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

# REQ-2026-12-07-sound-check-before-recording: Sound check before recording

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-07-sound-check-before-recording            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-07          |
| Branch       | `claude/sound-check` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> For audio recording add a environment check box which will measure the current audio input in db and once it cross the optimal db it will start recording below that it will say not enough audible sound to transcribe

## 2. Problem / goal

Students start recording in rooms where the lecturer is too far away or too quiet, and only
find out later that the transcript is empty or poor. The product owner asked for an
**environment check** option: measure the live audio input in **dB**, start recording only
once the sound is loud enough, and otherwise say **"Not enough audible sound to transcribe"**.

## 3. Scope

**In scope**

- A checkbox in the Transcribe tab: **"Check room sound before recording"** (remembered on
  the device; off by default).
- When it is on and the student presses Record:
  - The mic opens and a **sound meter** shows the current input level in dB (dBFS from RMS,
    smoothed, e.g. "-38 dB"), with a marker for the **optimal level** threshold.
  - While the level is **below** the threshold, recording does not start and the panel says
    **"Not enough audible sound to transcribe"** with a tip ("Move closer to the speaker or
    turn up the mic").
  - Once the level stays **at or above** the threshold for about 1 second, recording **starts
    automatically** (same as pressing Record today) and the panel says "Sound level OK —
    recording".
  - A "Start anyway" button starts recording immediately; "Cancel" closes the check and
    releases the mic.
- During recording (with the option on), if the level stays below the threshold for 15 s, a
  gentle warning appears ("It's very quiet — the transcript may be incomplete") without
  stopping the recording.
- Threshold: a sensible default (e.g. -45 dBFS) with a small slider ("Sensitivity") from about
  -60 to -25 dBFS, remembered on the device.

**Out of scope**

- Noise cancellation changes, calibrated SPL (dB SPL needs hardware calibration; the meter
  shows relative dBFS and says so in a tooltip).

## 4. User stories

- As a student, I want LectureLoop to tell me if the lecture is too quiet to transcribe before
  I rely on it.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | The Transcribe tab has a "Check room sound before recording" checkbox, off by default, remembered on the device, labelled and keyboard accessible. |
| AC-2 | With it on, pressing Record opens the sound check: a live meter shows the input level in dB (dBFS, updated ~10×/s, smoothed) and the optimal-level marker; the mic permission prompt/errors behave as today. |
| AC-3 | Below the threshold, recording doesn't start and the panel shows "Not enough audible sound to transcribe" with a tip; at or above it for ~1 s, recording starts automatically and the panel shows "Sound level OK — recording". |
| AC-4 | "Start anyway" starts immediately; "Cancel" stops the check and releases the microphone (no recording indicator left on). |
| AC-5 | While recording with the option on, 15 s continuously below the threshold shows a non-blocking quiet warning that clears when sound returns; recording continues. |
| AC-6 | A sensitivity slider (≈ -60 to -25 dBFS, default -45) sets the threshold, remembered on the device; the tooltip explains dBFS is relative, not a sound-level meter. |
| AC-7 | With the option off, recording works exactly as today; works with both transcription engines and with saving audio on/off; reuses one mic stream (no double prompts). |
| AC-8 | Light/dark, 390 px, reduced motion (meter without animation); screen readers get the status text (polite), not every level change; typecheck, unit tests (dB conversion, smoothing, threshold/hold logic, quiet-warning timer) and build pass. |

## 6. Design / technical notes

- Pure helpers in `src/lib/sound-check.ts` (RMS → dBFS with floor −100, exponential smoothing,
  hold-above-threshold state machine, quiet timer) + tests.
- UI in `src/components/AudioTranscriber.tsx` (existing level meter/AnalyserNode code can be
  reused) or a new `SoundCheck.tsx`; keep the single morphing record button.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

## 8. Test summary (tester)

| Total | Pass | Fail | Blocked | Evidence             |
| ----- | ---- | ---- | ------- | -------------------- |
|       |      |      |         | `test-evidence.xlsx` |

## 9. Product manager verification

| Field       | Value                          |
| ----------- | ------------------------------ |
| Decision    | (Approved / Changes requested) |
| Verified by | Product manager agent          |
| Date        |                                |

Notes per acceptance criterion:

| AC   | Met? | Notes |
| ---- | ---- | ----- |
| AC-1 |      |       |

## 10. Audit trail

Append rows with `node scripts/req/audit.mjs <folder> "<Role>" "<Action>" "<Details>"`.

| Time (UTC) | Role | Action | Details |
| ---------- | ---- | ------ | ------- |
| 2026-12-07T22:49:24Z | Requirement analyst | Requirement created | Sound check before recording |
| 2026-12-07T22:49:24Z | Requirement analyst | Requirement ready for build | 8 ACs; dBFS meter, auto-start above threshold |
| 2026-12-07T22:49:24Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |

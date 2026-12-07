# REQ-2026-12-07-sound-check-before-recording: Sound check before recording

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-07-sound-check-before-recording            |
| Status       | In test           |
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

Commit `e816723` on `claude/sound-check`.

Files changed:

- `src/lib/sound-check.ts` (new): pure helpers. `rms`, `rmsToDbfs` (floor −100, max 0),
  `smoothDb` (exponential), `clampThreshold` (−60…−25, default −45), `meterFraction`,
  `formatDb`, `stepHold` (≥ threshold for 1000 ms → passed, a dip starts the count over),
  `stepQuiet` (15 s continuously below → warning, clears straight away when sound returns).
- `src/lib/sound-check.test.ts` (new): 17 bun tests for dB conversion, smoothing, threshold
  clamping, hold logic and the quiet timer.
- `src/components/SoundCheck.tsx` (new): the check panel. Live meter (`role="meter"`) with the
  optimal-level marker, dB readout, status line, tip, and "Start anyway" / "Cancel" buttons.
- `src/components/AudioTranscriber.tsx`: the option, sensitivity slider, check flow, the
  stream handover and the quiet warning.

How each AC is met:

| AC   | How |
| ---- | --- |
| AC-1 | A native checkbox labelled "Check room sound before recording" (`data-testid=sound-check-toggle`). Off by default, saved in `localStorage` key `lectureloop:sound-check`, works with Space or Enter. It is disabled while the check is open or a recording is saving. |
| AC-2 | With the option on, the round record button opens the check rather than starting a recording. The check makes one `getUserMedia` call with the same constraints as recording. An AnalyserNode (fftSize 2048) is read every 100 ms: RMS goes to dBFS, which is then smoothed (α 0.3). The meter covers −80…0 dB with a marker at the threshold, and the readout shows e.g. "−38 dB". Mic errors (blocked or not found) show the same toasts as today. While the check is open the button reads "Checking sound…" and its label is "Cancel sound check". |
| AC-3 | Below the threshold the panel shows "Not enough audible sound to transcribe" (amber) and the tip "move closer to the speaker or turn up the mic", and no recording starts. After 1 s continuously at or above the threshold, `start()` runs and the status line shows "Sound level OK — recording" for 5 s. |
| AC-4 | "Start anyway" calls the same start path straight away. It is disabled for the moment before the first reading. "Cancel", or pressing the record button again, clears the timer, closes the AudioContext and stops every track. The button goes back to idle, or to paused when the check was opened to resume. |
| AC-5 | While recording with the option on, the existing level-bar meter also works out smoothed dBFS and runs `stepQuiet`. After 15 s below the threshold a polite status line shows "It's very quiet — the transcript may be incomplete." It clears as soon as sound returns or recording stops. Recording carries on. |
| AC-6 | A range slider from −60 to −25 (default −45), shown when the option is on and saved in `lectureloop:sound-check-threshold`. The tooltip (`title`) and the help text say "Levels are dBFS: relative to your microphone's maximum input (0 dB), not a calibrated sound-level meter." Moving the slider during a check takes effect at once. |
| AC-7 | With the option off, `onRecordPress` calls `start()` just as before. **One mic stream:** the check's stream is handed over through `pendingStreamRef` (`micStream()`) to the MediaRecorder when saving audio is on, otherwise to the AI engine's capture, otherwise to the level meter (browser engine). So no extra `getUserMedia` call is made: Playwright counted exactly 1 for loud auto-start on the AI engine. The browser engine's SpeechRecognition opens the mic internally, as it does today. The offline "Needs internet" disabled state is unchanged. |
| AC-8 | Uses theme tokens only (`bg-muted`, `bg-primary`, `text-muted-foreground`, plus amber with a dark variant). Checked at 390 px with no horizontal scroll. The meter bar has `motion-reduce:transition-none`. The only live (polite) regions are the status messages; the dB readout and meter are not live. Typecheck, `bun test src` (346 pass), lint and build all pass. |

Developer verification (Playwright, Chromium fake media with generated quiet and loud WAVs,
built app with mocked Supabase, AI engine): 35/35 checks passed. Screenshots in `evidence/`:
`dev-sound-off-recording.png`, `dev-sound-quiet-not-enough.png`, `dev-sound-cancelled.png`,
`dev-sound-quiet-warning.png`, `dev-sound-loud-meter.png`, `dev-sound-loud-autostart.png` and
`dev-sound-mobile-dark.png` (390 px, dark, reduced motion).

Not covered in the browser run: saving audio on together with the check. The mock does not
enable audio storage, so the MediaRecorder handover was checked in code only. The browser
engine was not run either, because headless Chromium has no speech service.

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
| 2026-12-07T22:58:07Z | Developer | Build complete | e816723: sound-check.ts helpers + 17 tests, SoundCheck panel, AudioTranscriber option/slider/handover/quiet warning; Playwright 35/35 with fake quiet/loud mic; typecheck, tests, lint, build pass |

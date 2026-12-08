# REQ-2026-12-08-sound-check-with-fixed-optimal-level: Sound check with fixed optimal level

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-08-sound-check-with-fixed-optimal-level            |
| Status       | In build          |
| Requested by | Product owner     |
| Created      | 2026-12-08          |
| Branch       | `claude/sound-check-fixed` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> when user click the record button this sound level check should come, which is the optimal sound level at which any voice can be easily identified and transcribed, set that level and below that show red bar and above that show green

## 2. Problem / goal

The sound check from #114 is opt-in: a "Check room sound before recording" checkbox (off by default), plus a "Sensitivity" slider where the student picks the dBFS threshold (see `evidence/request-current-ui.png`). Students don't know what level is right, and most never turn it on. The product owner wants it simpler:
- Pressing **Start transcribing** always opens the sound check first.
- The app sets a fixed, research-based optimal speech level for reliable transcription; the student doesn't choose it.
- The level bar is **red below** that level and **green at or above** it.

## 3. Scope

**In scope**

- **Remove the opt-in UI:** the "Check room sound before recording" checkbox and the "Sensitivity" slider in `AudioTranscriber`, with their saved preferences. Ignore old saved values in localStorage; clean them up if trivial.
- **Always run the sound check:** clicking Start transcribing (or Record) always opens it before recording begins.
- **One fixed threshold**, a named constant in `src/lib` (e.g. `OPTIMAL_SPEECH_DBFS`):
  - Choose it from published guidance for speech recognition input levels, and document the reasoning and sources in a code comment and in the build summary.
  - Starting point: conversational speech picked up well by speech-to-text usually sits around −30 to −20 dBFS RMS, with very quiet input below about −40 dBFS. A threshold around **−35 dBFS (smoothed RMS)** is a reasonable default unless research says otherwise.
  - Use the same smoothing/RMS measurement the current meter uses.
- **Level meter:**
  - A horizontal bar showing the live level.
  - A clear marker line at the optimal level.
  - The fill is **red** while below the threshold and **green** at or above it.
  - Labels: "Too quiet — move closer or speak up" (red) / "Good — clear enough to transcribe" (green).
  - The current dB value is shown in small text.
  - Colours use theme tokens or accessible red/green with enough contrast in light and dark. The state is also given as text and an icon, not colour alone.
- **Starting the recording:**
  - Recording starts once the level has stayed in green for a short time (as the current logic does, e.g. ~1 s), or when the student presses "Start anyway".
  - "Cancel" closes the check without recording.
  - Keep the existing mic-permission error handling.
- **While recording:** keep the existing quiet warning (15 s continuously below the threshold), using the fixed threshold.
- Update the helper text: remove the dBFS explanation paragraph, or replace it with one short line.

**Out of scope**

- Changing transcription itself, languages or modes.
- Calibration per device.

## 4. User stories

- As a student, I want the app to check the room sound automatically when I press record, so that I know my lecture will be transcribed well.
- As a student, I want a simple red/green bar instead of a sensitivity slider, so that I don't have to understand decibels.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | The "Check room sound before recording" checkbox and "Sensitivity" slider are gone from the transcribe panel. |
| AC-2 | Clicking Start transcribing always opens the sound check before any recording starts. |
| AC-3 | The threshold is a single fixed constant, with a comment citing the reasoning and sources. It is used by both the pre-recording check and the in-recording quiet warning. |
| AC-4 | The level bar fill is red while the smoothed level is below the threshold and green at or above it. A marker shows the threshold position on the bar. |
| AC-5 | The status text and icon change with the colour ("Too quiet…" / "Good…"). The meter has an accessible name and live value for screen readers. |
| AC-6 | Recording starts automatically after the level stays green for the hold time, or immediately with "Start anyway". "Cancel" closes without recording. |
| AC-7 | Mic permission denied or no microphone shows the existing helpful error. No recording starts. |
| AC-8 | Works at 390 px and 1280 px, light and dark, with reduced motion respected. |
| AC-9 | Unit tests cover the colour/state decision at, below and above the threshold. Typecheck, tests and build pass. |

## 6. Design / technical notes

- Main files: `src/components/AudioTranscriber.tsx`, `src/components/SoundCheck.tsx`, and the sound-level helpers in `src/lib` (constants such as `DEFAULT_THRESHOLD`, `THRESHOLD_MIN/MAX`, `SOUND_THRESHOLD_KEY`, `clampThreshold`, `stepQuiet`). Remove the now-unused ones.
- Test with Playwright using a fake microphone (`--use-fake-device-for-media-stream`, `--use-file-for-fake-audio-capture` with a quiet and a loud generated WAV) or by stubbing `getUserMedia` / `AnalyserNode`. Use a mocked Supabase only, never the live database.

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
| 2026-12-08T16:16:17Z | Requirement analyst | Requirement created | Sound check with fixed optimal level |
| 2026-12-08T16:16:39Z | Requirement analyst | Requirement written | 9 acceptance criteria |
| 2026-12-08T16:16:39Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

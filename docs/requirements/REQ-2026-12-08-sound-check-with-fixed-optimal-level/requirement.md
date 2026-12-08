# REQ-2026-12-08-sound-check-with-fixed-optimal-level: Sound check with fixed optimal level

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-08-sound-check-with-fixed-optimal-level            |
| Status       | In test           |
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
| AC-10 | (Change request, 2026-12-08) The sound check opens as a pop-up dialog (modal) over the page, not inline in the transcribe panel. It is centred on desktop and a bottom sheet or full-width dialog on phones, with the page dimmed behind. It has a title ("Sound check"), the red/green bar and status, and Start anyway / Cancel. Esc and the close button act as Cancel. Focus is trapped inside and returns to the record button afterwards. The dialog closes by itself when recording auto-starts. |
| AC-9 | Unit tests cover the colour/state decision at, below and above the threshold. Typecheck, tests and build pass. |

## 6. Design / technical notes

- Main files: `src/components/AudioTranscriber.tsx`, `src/components/SoundCheck.tsx`, and the sound-level helpers in `src/lib` (constants such as `DEFAULT_THRESHOLD`, `THRESHOLD_MIN/MAX`, `SOUND_THRESHOLD_KEY`, `clampThreshold`, `stepQuiet`). Remove the now-unused ones.
- Test with Playwright using a fake microphone (`--use-fake-device-for-media-stream`, `--use-file-for-fake-audio-capture` with a quiet and a loud generated WAV) or by stubbing `getUserMedia` / `AnalyserNode`. Use a mocked Supabase only, never the live database.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

Branch `claude/sound-check-fixed` (from `preprod`).

Files changed:

- `src/lib/sound-check.ts`: new fixed constant `OPTIMAL_SPEECH_DBFS = -35` with the reasoning and
  sources in its comment, and `levelState(db)` (`"listening"` / `"quiet"` / `"good"`). Removed
  `DEFAULT_THRESHOLD`, `THRESHOLD_MIN/MAX`, `SOUND_CHECK_KEY`, `SOUND_THRESHOLD_KEY` and
  `clampThreshold`. Added `LEGACY_SOUND_CHECK_KEYS` so the old saved preferences can be deleted.
  `rms`, `rmsToDbfs`, `smoothDb`, `stepHold`, `stepQuiet`, `meterFraction` and `formatDb` are
  unchanged and still used.
- `src/lib/sound-check.test.ts`: the threshold-clamp tests are replaced by tests of the
  colour/state decision below (−35.1, −36, −80, floor), exactly at (−35) and above (−34.9, −20, 0)
  the threshold. There are also tests that the hold and quiet timers agree at the boundary.
  23 tests in total.
- `src/components/SoundCheck.tsx`: a red/green level bar with a threshold marker, a "▲ Optimal"
  label, a status line with an icon, the dB value in small text, and "Start anyway" / "Cancel".
  The `threshold` and `ok` props are gone because the panel uses the constant.
- `src/components/AudioTranscriber.tsx`: removed the checkbox, the slider and their state and
  saved preferences. The two old localStorage keys are removed on load. The record button
  always opens the check. The in-recording quiet warning always runs, using the constant.
  The dBFS help paragraph is replaced by one line: "A quick sound check runs first, so you know
  the lecture is loud enough to transcribe."

**Threshold chosen: −35 dBFS (smoothed RMS)**, as suggested in the requirement. The research
supports it:

- The nominal level for active speech in digital audio is about −26 dBov RMS (ITU-T P.56 and the
  telephony/VoIP level plans built on it).
- Google's speech guidance asks for speech peaks of about −20 to −10 dBFS without clipping. The
  crest factor of speech is about 12–15 dB, so that is roughly −35 to −22 dBFS RMS.
- Recognition degrades as input drops towards −40 dBFS and below, where it nears the noise floor
  of laptop and phone microphones.
- The smoothed meter also averages in the pauses between words, so it reads a few dB below the
  active-speech level. −35 dBFS is therefore the bottom of the clear-speech band, about 9 dB
  under nominal.

Sources:

- ITU-T Recommendation P.56, "Objective measurement of active speech level".
- Google Assistant SDK, "Best Practices for Audio":
  https://developers.google.com/assistant/sdk/guides/library/python/best-practices/audio
- Google Cloud Speech-to-Text On-Device, "Microphone placement":
  https://cloud.google.com/speech-to-text/ondevice/docs/microphone
- Microsoft, "Best Practices for Enabling Voice Recognition":
  https://learn.microsoft.com/en-us/previous-versions/bb415624(v=msdn.10)

| AC   | How |
| ---- | --- |
| AC-1 | The checkbox (`sound-check-toggle`) and the Sensitivity range input (`sound-threshold`) are removed, together with their state. The `lectureloop:sound-check` and `lectureloop:sound-check-threshold` keys are deleted from localStorage on load. |
| AC-2 | `onRecordPress` always calls `openCheck()`, both for Start transcribing and for Resume. Pressing the button again while checking cancels the check. The check's microphone stream is still handed on to the recording, so there is only one prompt. |
| AC-3 | `OPTIMAL_SPEECH_DBFS` in `src/lib/sound-check.ts`, with a comment giving the reasoning and sources. The pre-recording check (`stepHold`) and the in-recording quiet warning (`stepQuiet`) both use it. It uses the same RMS → dBFS → exponential smoothing as before. |
| AC-4 | The fill is `bg-red-600` / `dark:bg-red-500` below the threshold and `bg-green-600` / `dark:bg-green-500` at or above it (`levelState`, `>=`). A `bg-foreground` marker sits at the threshold position, 56.3% of the −80…0 dB bar. |
| AC-5 | Below the threshold: MicOff icon and "Too quiet — move closer or speak up" (red text). At or above: CircleCheck icon and "Good — clear enough to transcribe" (green text). Before the first reading: "Listening to the room…". The status line has `role="status"` and is polite, so it changes only when the state changes. `role="meter"` has `aria-label="Room sound level"`, `aria-valuenow`, and an `aria-valuetext` such as "−52 dB, too quiet (optimal level −35 dB)". |
| AC-6 | The hold time is unchanged (1 s green → auto start, with the "Sound level OK — recording" notice). "Start anyway" starts recording straight away; it is disabled only until the first reading. "Cancel" closes the check and stops the microphone. |
| AC-7 | Uses the existing `micErrorMessage` toasts: "Microphone access was blocked…" and "No microphone found…". The check does not open and no recording starts. |
| AC-8 | Checked at 390 and 1280 px, light and dark, with no horizontal scroll. Under reduced motion the bar transition is off (`motion-reduce:transition-none`) and the listening spinner does not spin. The state is shown as text and an icon as well as colour. |
| AC-9 | Unit tests cover levels below, at and above −35. Typecheck, `bun test src` (429 pass), Prettier, ESLint on the changed files, and `bun run build` all pass. |

Developer verification ran in Playwright Chromium against `vite dev`. Supabase was mocked: the
browser requests were intercepted, the server functions pointed at a local mock, `.env` was moved
aside during the run, and no live Supabase request was made. The fake microphone played
generated WAVs, a quiet one at about −72 dBFS and a loud one at about −18 dBFS, on the AI
engine. 35/35 checks passed: no checkbox or slider, old preferences removed, check opens on
Start, red plus "Too quiet" plus icon, marker at 56.3%, meter aria value, no auto start while
red, Cancel, Start anyway, quiet warning after 15 s, green plus "Good", auto start after the hold
with the notice, permission denied, no microphone, no horizontal scroll at 390/1280 in light and
dark, and the reduced-motion transition off.

Chrome's automatic gain control raises a moderately quiet input over time. A −55 dBFS file
climbed to about −37 dBFS within ~10 s, so the quiet test file is −72 dBFS.

### Change request: AC-10 (sound check as a pop-up dialog)

- `src/components/SoundCheck.tsx`: `SoundCheckPanel` is now `SoundCheckDialog`, built on the
  existing shadcn `Dialog` (Radix). It uses the app's dialog styling, motion, dimmed overlay and
  close button. The title is "Sound check" and the description is "Recording starts once the bar
  stays green for a moment." Inside are the same red/green bar, marker, status line with icon,
  dB value, and Start anyway / Cancel in a `DialogFooter`.
  - Desktop (≥ 640 px): centred, `max-w-md`.
  - Phones: a full-width bottom sheet (`bottom-0`, rounded top corners, safe-area padding) that
    slides up from the bottom.
  - Under reduced motion, the dialog's open/close animations are off.
- Esc, the close button (×) and clicking the overlay all call `onCancel`, through
  `onOpenChange(false)`. Radix traps focus inside the dialog. `onCloseAutoFocus` sends focus back
  to the record button (`recordButtonRef` in `AudioTranscriber`).
- `src/components/AudioTranscriber.tsx`: the inline panel is replaced by
  `<SoundCheckDialog open={checking} …/>`. When recording auto-starts (or on Start anyway),
  `beginFromCheck` → `closeCheck` sets `checking` to false, so the dialog closes itself.

Playwright re-run with the same mocks (no live Supabase, `.env` moved aside): **57/57 checks
passed**. That is all the earlier checks plus these AC-10 checks:

- the dialog has the accessible name "Sound check" and is not inside the transcribe panel;
- the overlay is shown;
- the dialog is centred at 1280 px;
- it is a full-width bottom sheet at 390 px, light and dark;
- Tab stays inside the dialog;
- Esc cancels and returns focus to the record button;
- the close button cancels and returns focus to the record button;
- the dialog closes itself on auto-start;
- the dialog has no animation under reduced motion.

Typecheck, `bun test src` (429 pass), Prettier, ESLint on the changed files, and the build all
pass.

Screenshots in `evidence/` (full page, showing the dimmed background):

- `dev-dialog-red-1280-light.png`, `dev-dialog-green-1280-light.png`
- `dev-dialog-red-1280-dark.png`, `dev-dialog-green-1280-dark.png`
- `dev-dialog-red-390-light.png`, `dev-dialog-green-390-light.png`
- `dev-dialog-red-390-dark.png`, `dev-dialog-green-390-dark.png`
- `dev-idle-1280-light.png`
- `dev-cancelled.png`
- `dev-start-anyway-recording.png`
- `dev-quiet-warning.png`
- `dev-green-autostarted.png`
- `dev-permission-denied.png`
- `dev-no-microphone.png`

The earlier inline-panel screenshots were removed.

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
| 2026-12-08T16:26:21Z | Developer | Build complete | Fixed OPTIMAL_SPEECH_DBFS=-35 (ITU-T P.56, Google audio guidance); checkbox+slider removed; check always opens; red/green bar with marker; 35/35 Playwright checks, 429 unit tests, typecheck/build pass |
| 2026-12-08T19:29:40Z | Requirement analyst | Change request | AC-10: sound check as a pop-up dialog |
| 2026-12-08T19:34:07Z | Developer | Change request built | AC-10: sound check is a shadcn Dialog (centred desktop, bottom sheet on phones, dimmed); Esc/close = Cancel; focus trapped and returned to record button; closes on auto start; 57/57 Playwright checks, 429 unit tests, typecheck/build pass |

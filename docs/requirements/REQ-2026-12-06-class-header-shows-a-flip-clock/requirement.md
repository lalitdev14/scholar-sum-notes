# REQ-2026-12-06-class-header-shows-a-flip-clock: Class header shows a flip clock

| Field        | Value                                          |
| ------------ | ---------------------------------------------- |
| ID           | REQ-2026-12-06-class-header-shows-a-flip-clock |
| Status       | In test                                        |
| Requested by | Product owner                                  |
| Created      | 2026-12-06                                     |
| Branch       | `claude/flip-clock`                            |
| PR           | (added in step 6)                              |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> remove next class countdown from here , keep the current clock with similar flip clock

## 2. Problem / goal

The centred class timer currently shows "12:40 PM" as plain text plus a flip **countdown to the
next class** ("1 day 12:39:39 · Next: Tue 1:20 am"). The product owner wants the **next-class
countdown removed** and the **current time shown as a flip clock** in the same style.

## 5. Acceptance criteria

| ID   | Criterion                                                                                                                                                                                                                                                                           |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | The current time is shown as compact split-flap digits (HH:MM:SS) with AM/PM in the student's 12/24-hour preference (AM/PM as a small flap or label), ticking every second; only changed digits flip.                                                                               |
| AC-2 | Outside class there is no countdown to the next class and no "Next: …" label (label removed at product owner's request); only the flip clock is shown. After the term: the flip clock plus "No more classes this term"; with no saved times: the flip clock plus "Set class times". |
| AC-3 | During class the flip clock stays, and the time remaining is shown as before (flip "MM:SS left" + progress bar, red in the last 5 minutes), so students still see time left in class.                                                                                               |
| AC-4 | Stays centred in the header on md+ and centred on its own line on phones; fits without overflow at 390 px; light/dark; reduced motion (no flip animation); screen readers get the time at most once a minute.                                                                       |
| AC-5 | Home "Next lecture" card unchanged; typecheck, tests and build pass.                                                                                                                                                                                                                |

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

- `src/lib/class-timer.ts`: new `clockParts(now, locale?, tz)` → `{ digits: "HH:MM:SS", period: "AM" | "PM" | null }`
  (New York time, 12/24-hour from the locale, two-digit hours so the flaps keep their width; midnight
  "12" on 12-hour and "00" on 24-hour). Unit tests in `class-timer.test.ts` (PM, 24-hour, midnight, noon).
- `src/components/ClassTimer.tsx`: the plain "12:40 PM" text and clock icon are replaced by a
  `SplitFlap size="sm"` clock plus a small "AM/PM" label; the next-class countdown flaps, days group and
  "Next: …" label are removed. During class a divider then the "MM:SS left" flaps + progress bar remain.

| AC   | How it is met                                                                                                                                                                                                                                                          |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | Clock flaps HH:MM:SS + AM/PM label (none on 24-hour locales, e.g. en-GB "15:00:07"); driven by the shared 1 s `useNow`; SplitFlap flips only digits whose value changed (harness: 1 s tick flips 1 digit, minute rollover flips 3).                                    |
| AC-2 | Outside class: only the flip clock (no countdown, no "Next:" label — removed at product owner's request). Term over: clock + "No more classes this term". No saved times: clock + "Set class times" button.                                                            |
| AC-3 | During class: clock, then "MM:SS left" flaps + progress bar; red flaps/label/bar in the last 5 minutes (checked at 4 min left).                                                                                                                                        |
| AC-4 | Timer centred on the header at 1280 (0 px off) and on its own centred line at 390; no horizontal overflow at 1280/768/390 in light and dark; reduced motion → no digit flips; screen-reader live region still minute-level ("Time 6:51 PM. 4 minutes left in class."). |
| AC-5 | Home card untouched (`NextLectureCard`/`SplitFlap` unchanged). `bun run typecheck`, `bun test src` (305 pass), `bun run build` pass; prettier/eslint clean on changed files.                                                                                           |

Developer check: Playwright harness with mocked Supabase and a fake clock, 335/335 checks passed;
screenshots `evidence/dev-clock-{1280,768,390}-{light,dark}-{during,before,no-times,term-over}.png`.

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

| Time (UTC)           | Role                | Action                      | Details                                                                                                  |
| -------------------- | ------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------- |
| 2026-12-06T17:41:27Z | Requirement analyst | Requirement created         | Class header shows a flip clock                                                                          |
| 2026-12-06T17:41:27Z | Requirement analyst | Requirement ready for build | 5 ACs; flip current time; no next-class countdown                                                        |
| 2026-12-06T17:41:27Z | Product owner       | Steps 3-5 waived            | Develop and raise PR directly (standing instruction)                                                     |
| 2026-12-06T17:42:50Z | Product owner       | Scope change                | Remove the 'Next: …' label too; outside class only the flip clock                                        |
| 2026-12-06T17:47:01Z | Developer           | AC-2 updated                | Next label removed outside class at product owner's request                                              |
| 2026-12-06T17:47:01Z | Developer           | Build complete              | Flip clock in header; countdown + Next label removed; 335/335 harness checks; typecheck/tests/build pass |

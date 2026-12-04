# REQ-2026-12-04-class-timer-uses-flip-digits: Class timer uses flip digits

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-04-class-timer-uses-flip-digits            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-04          |
| Branch       | `claude/timer-flip` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> timer should be flip timer as we have on dashboard

## 2. Problem / goal

The class page timer (REQ-2026-12-04-class-timer-on-the-class-page, #104) shows plain text
("3:12 PM · 43 min left"). The product owner wants it to be a **flip timer like the home
"Next lecture" card** (split-flap digits).

## 3. Scope

**In scope:** visual of the class page timer using the existing `SplitFlap` component, in a
compact size suitable for the header. Same states and logic as #104.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | During class, time remaining is shown as split-flap digits (HH:MM:SS, or MM:SS under an hour) with a small "left" label, plus the existing progress bar; only changed digits flip, same as the home card. |
| AC-2 | Before the next meeting, the time until it is shown as split-flap digits (with a days group from 24 h on, like the home card), with "Next: Mon 4:55 pm" as a small label. |
| AC-3 | The current time stays visible as small plain text next to the flaps. With no saved times, the timer shows the current time only plus "Set class times" (no flaps). |
| AC-4 | The flaps are a compact size that fits the class header on desktop and on its own line on phones (390 px) without overflow; last-5-minutes red accent applies to the flaps/label. |
| AC-5 | Reduced motion: digits change without flipping; screen-reader text unchanged (polite, at most once a minute); light/dark correct. |
| AC-6 | Typecheck, tests and build pass; no regressions in the home Next lecture card (shared `SplitFlap`), laser, header. |

## 6. Design / technical notes

Add a `size="sm"` (or similar) variant to `src/components/SplitFlap.tsx` without changing the
default used on home; update `src/components/ClassTimer.tsx`. Reuse `countdownParts` from
`next-lecture.ts`.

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
| 2026-12-04T20:11:13Z | Requirement analyst | Requirement created | Class timer uses flip digits |
| 2026-12-04T20:11:13Z | Requirement analyst | Requirement ready for build | 6 ACs; compact SplitFlap in class timer |
| 2026-12-04T20:11:13Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |

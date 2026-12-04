# REQ-2026-12-04-class-timer-on-the-class-page: Class timer on the class page

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-04-class-timer-on-the-class-page            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-04          |
| Branch       | `claude/class-timer` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> add timer in this , which will show the time and how much time remaining in class (class page header)

## 2. Problem / goal

While taking notes in a class (class page: "Fundamental algorithm · Your times · Mon
4:55–6:55 pm"), students want to see **the current time and how much time is left in the
class**, without leaving the page. The product owner asked for a timer in the class page header.

## 3. Scope

**In scope**

- A compact **class timer** in the class page header, next to the class's times
  (e.g. "Your times · Mon 4:55–6:55 pm").
- **During this class's meeting** (now between start and end, New York time, respecting
  term dates and skipped holidays): current time + time remaining, e.g.
  `3:12 pm · 43 min left` with a thin progress bar showing how far through the class we are;
  the last 5 minutes get an accent colour ("5 min left").
- **Not during class**: current time + when this class meets next, e.g.
  `2:58 pm · Next: Mon 4:55 pm (in 2 d 1 h)`; within an hour: "Starts in 23 min".
- **No saved times**: current time only, with a small "Set class times" link (opens the section
  picker).
- Updates every second (time remaining shown in minutes; seconds in the final minute).
- Uses the class's saved schedule (NYU section, manual times or Albert import) and the existing
  next-lecture logic; New York time like the rest of the app (time shown in the student's
  locale format).

**Out of scope**

- Stopwatch/Pomodoro, alarms, sounds (reminders already exist).

## 4. User stories

- As a student in class, I want to see how much time is left, so I can pace my notes.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | The class page header shows the timer next to the class times on desktop; on phones it shows on its own line under the title without overflow. |
| AC-2 | During the class's meeting it shows the current time and "N min left", plus a progress bar (elapsed ÷ duration); in the last 5 minutes it uses an accent colour; in the final minute it shows seconds ("45 s left"); at the end it switches to the next meeting. |
| AC-3 | Outside class it shows the current time and the next meeting of this class ("Next: Mon 4:55 pm · in 2 d 1 h", or "Starts in 23 min" within an hour); holidays/skip dates and term dates are respected; after the term: "No more classes this term". |
| AC-4 | With no saved times: current time and a "Set class times" link that opens the section picker. |
| AC-5 | Accessible: the visible clock updates each second but screen readers get a polite update at most once a minute; reduced motion: progress bar without animation. |
| AC-6 | Light/dark, 390 px; uses theme tokens; unit tests for the timer state (during / before / after / none, last-5-minutes, final minute, DST); typecheck, tests and build pass; no regressions in the header, countdown card, laser/handwriting. |

## 6. Design / technical notes

- Pure `src/lib/class-timer.ts` (state from schedule + now) reusing `findNextLecture` /
  meeting helpers (+ tests); `src/components/ClassTimer.tsx`; mount in
  `src/routes/_authenticated/class.$classId.tsx` header. Single shared 1 s tick.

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
| 2026-12-04T19:59:48Z | Requirement analyst | Requirement created | Class timer on the class page |
| 2026-12-04T19:59:48Z | Requirement analyst | Requirement ready for build | 6 ACs; header clock + time left / next meeting |
| 2026-12-04T19:59:48Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |

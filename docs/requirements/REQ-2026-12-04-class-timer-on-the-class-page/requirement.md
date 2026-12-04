# REQ-2026-12-04-class-timer-on-the-class-page: Class timer on the class page

| Field        | Value                                        |
| ------------ | -------------------------------------------- |
| ID           | REQ-2026-12-04-class-timer-on-the-class-page |
| Status       | In test                                      |
| Requested by | Product owner                                |
| Created      | 2026-12-04                                   |
| Branch       | `claude/class-timer`                         |
| PR           | (added in step 6)                            |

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

| ID   | Criterion                                                                                                                                                                                                                                                        |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | The class page header shows the timer next to the class times on desktop; on phones it shows on its own line under the title without overflow.                                                                                                                   |
| AC-2 | During the class's meeting it shows the current time and "N min left", plus a progress bar (elapsed ÷ duration); in the last 5 minutes it uses an accent colour; in the final minute it shows seconds ("45 s left"); at the end it switches to the next meeting. |
| AC-3 | Outside class it shows the current time and the next meeting of this class ("Next: Mon 4:55 pm · in 2 d 1 h", or "Starts in 23 min" within an hour); holidays/skip dates and term dates are respected; after the term: "No more classes this term".              |
| AC-4 | With no saved times: current time and a "Set class times" link that opens the section picker.                                                                                                                                                                    |
| AC-5 | Accessible: the visible clock updates each second but screen readers get a polite update at most once a minute; reduced motion: progress bar without animation.                                                                                                  |
| AC-6 | Light/dark, 390 px; uses theme tokens; unit tests for the timer state (during / before / after / none, last-5-minutes, final minute, DST); typecheck, tests and build pass; no regressions in the header, countdown card, laser/handwriting.                     |

## 6. Design / technical notes

- Pure `src/lib/class-timer.ts` (state from schedule + now) reusing `findNextLecture` /
  meeting helpers (+ tests); `src/components/ClassTimer.tsx`; mount in
  `src/routes/_authenticated/class.$classId.tsx` header. Single shared 1 s tick.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

Commit `7fb7eb2` on `claude/class-timer`.

- `src/lib/class-timer.ts` (new): pure `classTimerState(item, now)` → `none` / `ended` /
  `during` (remaining s, progress, `lastMinutes` ≤ 5 min, label "N min left" or "N s left") /
  `before` ("Starts in 23 min" within the hour, else "Next: Mon 4:55 pm · in 2 d 1 h"). Built on
  `findNextLecture` (term dates, skip dates, 9-day window, New York time, DST) and
  `formatLectureTime` (adds the date when > 6 days away). `formatClock` = New York time in the
  reader's locale. 14 bun tests in `class-timer.test.ts` (during / before / after / none,
  last 5 minutes, final minute, end → next meeting, skip dates, before term, DST).
- `src/hooks/use-now.ts` (new): one shared 1 s clock (`useSyncExternalStore`); the home
  "Next lecture" card now uses it too.
- `src/components/ClassTimer.tsx` (new) mounted in the class page header after the class-times
  button; `ClassSectionButton` accepts optional controlled `open` / `onOpenChange` so the
  timer's "Set class times" link opens the same picker.
- Header: from `lg` the header no longer wraps the Summarize button; the title block wraps the
  timer onto a second line instead when space is short.

| AC   | How                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | Inline after "Your times · …" on desktop (second line of the title block when narrow); `basis-full` below `sm` puts it on its own line on phones; no horizontal overflow at 390 px.                                                                               |
| AC-2 | During class: clock · "N min left", progress bar (`role=progressbar`, elapsed ÷ duration); `text-destructive`/`bg-destructive` in the last 5 min; "45 s left" in the final minute; at the end the state moves to the next meeting (verified with the fake clock). |
| AC-3 | Outside class: "Next: Mon 4:55 pm · in 2 d 1 h" / "Starts in 23 min"; skip and term dates via `findNextLecture`; "No more classes this term" after the term.                                                                                                      |
| AC-4 | No saved times: clock + "Set class times" button that opens the section picker.                                                                                                                                                                                   |
| AC-5 | Visible text is `aria-hidden`; a separate `aria-live=polite` region with minute-level wording updates at most once a minute (or when the state changes); bar uses `motion-reduce:transition-none`.                                                                |
| AC-6 | Theme tokens only (foreground, muted, primary, destructive); light/dark and 390 px screenshots; typecheck, `bun test src` (283 pass), build and prettier pass; laser check (14/14) and home countdown card re-checked.                                            |

Developer evidence (Playwright on the build with mocked Supabase and `page.clock.install`,
55/55 checks): `evidence/dev-timer-during-{desktop,mobile}-{light,dark}.png` (6:51 pm, 4 min
left, accent + bar), `dev-timer-final-minute.png`, `dev-timer-before-desktop-light.png`,
`dev-timer-before-mobile-dark.png`, `dev-timer-soon.png`, `dev-timer-no-times-desktop-light.png`,
`dev-timer-no-times-mobile-dark.png`.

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

| Time (UTC)           | Role                | Action                      | Details                                              |
| -------------------- | ------------------- | --------------------------- | ---------------------------------------------------- |
| 2026-12-04T19:59:48Z | Requirement analyst | Requirement created         | Class timer on the class page                        |
| 2026-12-04T19:59:48Z | Requirement analyst | Requirement ready for build | 6 ACs; header clock + time left / next meeting       |
| 2026-12-04T19:59:48Z | Product owner       | Steps 3-5 waived            | Develop and raise PR directly (standing instruction) |
| 2026-12-04T20:07:31Z | Developer | Build complete | ClassTimer in class header; class-timer.ts + 14 tests; typecheck/tests/build pass; 55/55 Playwright checks; status In test |

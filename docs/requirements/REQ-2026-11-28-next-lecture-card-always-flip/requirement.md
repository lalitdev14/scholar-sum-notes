# REQ-2026-11-28-next-lecture-card-always-flip: Next lecture card always shows the flip countdown

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-11-28-next-lecture-card-always-flip            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-11-28          |
| Branch       | `claude/countdown-always-flip` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> both are different (the preview's split-flap countdown vs the live card, which shows 'Mon 4:55 pm' when the lecture is more than 24 h away)

## 2. Problem / goal

The approved motion preview (item 21) showed the "Next lecture" card as a split-flap countdown
("Algorithms starts in 00:23:09"). The built card (REQ-2026-11-26-next-lecture-countdown-from-nyu-section,
AC-6) only shows the flip digits when the lecture is within 24 hours; otherwise it shows plain
text ("Mon 4:55 pm"). Most of the week students see the plain text, so the product owner
reports the live card is different from the preview. The card should always show the
split-flap countdown, like the preview.

## 3. Scope

**In scope:** the home page "Next lecture" card's upcoming and "happening now" states.
**Out of scope:** how sections/times are picked; invite and "none" states; room numbers
(not available).

## 4. User stories

- As a student, I want to always see a ticking countdown to my next lecture, so that the home
  page shows at a glance how long I have.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Whenever there is an upcoming lecture, the card shows "<Class> starts in" with split-flap digits that tick every second, whatever the time until the lecture. |
| AC-2 | Under 24 h the digits are HH:MM:SS (as today). From 24 h on, a days group is added in front (e.g. flap digits "2" + "days", then HH:MM:SS); "1 day" singular. |
| AC-3 | The day and time of the lecture stay visible as a line under the digits, e.g. "Mon 4:55 pm · CS-101 · Your times · Mon 4:55–6:55 pm" (existing detail text). |
| AC-4 | "Happening now" shows "ends in" with flip digits; invite and "none" states unchanged. |
| AC-5 | Each digit flips only when it changes; with reduced motion digits change without flipping; screen-reader text is in words and updates at most once a minute. |
| AC-6 | Looks right in light and dark theme and at 390 px with no horizontal scroll (the days group may wrap above the clock on narrow screens). |
| AC-7 | Countdown values are correct in New York time across day boundaries and DST (unit-tested); typecheck, tests and build pass; no regressions in sections/manual times. |

## 6. Design / technical notes

`src/components/NextLectureCard.tsx`, `src/components/SplitFlap.tsx`, `src/lib/next-lecture.ts`
(+ tests). Visual reference: preview item 21 in
`/tmp/claude-0/-home-user/328e09d0-a29b-5026-9567-d9ce9f1dde90/scratchpad/motion-preview.html`.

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
| 2026-11-28T22:09:52Z | Requirement analyst | Requirement created | Next lecture card always shows the flip countdown |
| 2026-11-28T22:10:26Z | Requirement analyst | Requirement ready for build | 7 ACs; always show flip countdown incl. days |
| 2026-11-28T22:11:18Z | Test master | Test cases written | 14 cases covering AC-1..AC-7 |

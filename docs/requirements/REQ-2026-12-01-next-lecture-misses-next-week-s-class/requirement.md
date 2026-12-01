# REQ-2026-12-01-next-lecture-misses-next-week-s-class: Next lecture misses next week's class

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-next-lecture-misses-next-week-s-class            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/next-lecture-week-gap` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> my existing class schedule is gone (home card says 'No upcoming lectures' on Monday 11:36 pm after the Monday-only class ended)

## 2. Problem / goal

On Monday 30 Nov at 11:36 pm the home "Next lecture" card said **"No upcoming lectures — Your
sections have no more lectures this term"** for a student whose only class meets Mondays
4:55–6:55 pm (term runs into December). The student thought their schedule was gone. The data
is fine: `findNextLecture` (`src/lib/next-lecture.ts`) only looks 8 days ahead starting from
*yesterday* (yesterday … today+6), so once this week's only meeting has ended, the same weekday
next week (today+7) is never checked and the card falls into the "none" state.

## 3. Scope

**In scope:** the look-ahead window in `findNextLecture` (and anything else using the same
window, e.g. reminders' due calculation if it shares it), plus unit tests.
**Out of scope:** UI changes.

## 4. User stories

- As a student with a once-a-week class, I want the card to show next week's lecture right
  after this week's one ends.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | For a class meeting only on Mondays 4:55–6:55 pm (term until mid-December), at Monday 11:36 pm New York time the card shows the countdown to next Monday 4:55 pm (status later), not "No upcoming lectures". |
| AC-2 | The next lecture is found for every possible "now" across a whole week for weekly classes on any single weekday (unit test sweeping the week in 15-min steps), including just after the class ends and around midnight. |
| AC-3 | Term start/end dates, holidays/skip dates where present, DST and "happening now" behave as before (existing tests still pass). |
| AC-4 | "No upcoming lectures" appears only when there is genuinely no meeting left in the term. |
| AC-5 | Typecheck, tests and build pass. |

## 6. Design / technical notes

Loop at least 9 days from yesterday (yesterday … today+7), or better, until the first match
within 8 days after today. Add regression tests in `src/lib/next-lecture.test.ts`.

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
| 2026-12-01T04:37:31Z | Requirement analyst | Requirement created | Next lecture misses next week's class |
| 2026-12-01T04:37:55Z | Requirement analyst | Requirement ready for build | Bug: 8-day window from yesterday misses next week's same weekday |

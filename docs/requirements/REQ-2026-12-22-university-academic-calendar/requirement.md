# REQ-2026-12-22-university-academic-calendar: University academic calendar

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-university-academic-calendar            |
| Status       | In build          |
| Requested by | Product owner     |
| Created      | 2026-12-22          |
| Branch       | `claude/academic-calendar` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> for the calendar settings add university calendar to the backend which will check for holidays and when the sem ends, my final exam ended for this subject yesterday and it still showing next class

## 2. Problem / goal

The next-lecture countdown and class reminders only know each class's weekly meeting times. Optional section `start_date`/`end_date` and `skip_dates` exist, but manually added times ("Your times") usually have no end date, and nothing knows the university's calendar. After the semester ends the app keeps counting down to a lecture that won't happen. The product owner's final exam for "Fundamental algorithm" ended on 2026-12-21, yet on 2026-12-22 the card still shows "starts in 6 days — Mon, Dec 28 4:55 pm" (see `evidence/request-next-lecture-after-finals.png`). Holidays and breaks (e.g. Thanksgiving, spring break) aren't skipped unless the student imported them from Albert.

Afterwards the backend knows each university's academic calendar: term dates, last day of classes, final exam period, holidays and no-class days. The countdown, class timer and push reminders respect it, and a student can mark their own final exam as done for a class.

## 3. Scope

**In scope**

- **Database:** a new idempotent migration with `university_calendar_events`:
  - `id`, `university_id` → universities, `term` (e.g. "Fall 2026")
  - `kind`: `term_start`, `classes_end`, `finals_start`, `finals_end`, `term_end`, `holiday`, `no_classes`, `reading_day`, `classes_follow`
  - `classes_follow` is a substitution day, e.g. "Tuesday classes meet on Monday". It has a `follows_weekday` (0–6) column.
  - `start_date`, optional `end_date` (for ranges such as breaks), `label`, `source_url`, `updated_at`, `updated_by`.
  - **Access:** readable by any signed-in user (it's public calendar information). Writes only through admin server functions with the service role.
- **Seed data for NYU (New York University):**
  - Fall 2026 and Spring 2027 dates from NYU's official academic calendar (the Office of the Registrar's academic calendar pages). Fetch and verify them; do not invent dates.
  - Each row stores `source_url`.
  - If a date can't be verified from the official source, leave it out and list it in the build summary for the admin to enter.
  - The seed is idempotent (upsert on university + term + kind + start_date).
- **Next-lecture logic** (`src/lib/next-lecture.ts` and its callers: dashboard countdown card, class timer, push reminders tick):
  - **No meetings on holiday / no-class / reading days.**
  - **Substitution days:** on a `classes_follow` day, the classes of `follows_weekday` meet instead of the usual weekday's classes.
  - **End of classes:** after the term's `classes_end` date, no regular class meetings are shown for sections in that term, or for sections with no term whose dates fall in that term window.
  - **Term window:** a section's effective end is the earliest of its own `end_date`, the term's `classes_end`, and the student's own "final done" date. Its effective start is the later of its own `start_date` and `term_start`.
  - **Time zone:** keep using the university's local time (America/New_York for NYU).
- **"Final exam done" per class, for students:**
  - On the class page and on the next-lecture card's menu: "My final for this class is done" / "This class is over for me", with an optional date (default today).
  - Stored per user and class: a new column on enrollments, or a small table `class_completion (user_id, class_id, completed_on)` with RLS limited to the student's own rows.
  - It stops the countdown, class timer and reminders for that class after that date.
  - **Undo** is available.
- **Between terms:** when no upcoming lecture exists because the term is over, the next-lecture card shows "Semester's over — no more classes for <subject>" (or "No upcoming lectures this term" for all classes), with an "Add next term's classes" link, instead of a countdown into the break.
- **Admin portal:** a new section "Academic calendar".
  - List events by university and term.
  - Add, edit and delete events, through step-up for writes with an audit log entry, using the existing admin gate and university scope.
  - "Copy from last year" helper is out of scope.
- **Reminders:** the server push tick (`/api/reminders/tick`) uses the same calendar-aware logic, so no reminders are sent on holidays, after classes end, or after a student marks the class done.
- **Albert .ics import** keeps working. Imported `skip_dates` still apply on top of the calendar.

**Out of scope**

- Automatic scraping of the registrar on a schedule (one-time seed, with admins maintaining it afterwards).
- Calendars for universities other than NYU (the table supports them; no seed).
- Final exam times per course from the registrar.

## 4. User stories

- As a student, I want the countdown to stop when the semester's classes end, so that it doesn't show lectures that won't happen.
- As a student, I want holidays and breaks skipped automatically, so that the next-lecture time is right.
- As a student, I want to mark my final as done for a class, so that the class stops counting down and reminding me.
- As an admin, I want to maintain the university calendar in the admin portal, so that dates stay correct every term.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | The migration creates `university_calendar_events` (and the per-student completion storage) idempotently, with RLS: signed-in read for calendar events, own-rows-only for completions, no client writes to calendar events. It is tested on a local Postgres, never the live DB. |
| AC-2  | NYU Fall 2026 and Spring 2027 events are seeded from the official registrar calendar, with `source_url` on every row. Unverifiable dates are omitted and listed in the build summary. The seed is idempotent. |
| AC-3  | On a holiday/no-class/reading day, the next-lecture logic skips that day's meetings (unit-tested, including a multi-day break). |
| AC-4  | On a `classes_follow` day, the substituted weekday's classes are scheduled instead (unit-tested). |
| AC-5  | After the term's `classes_end`, sections in that term (including manual times without end dates) produce no next lecture. With today = 2026-12-22 and Fall 2026 classes over, a Monday 4:55–6:55 pm class shows no countdown (unit-tested with the product owner's case). |
| AC-6  | A student can mark a class as done (with a date) and undo it. After that date the class has no next lecture, no class timer and no reminders. |
| AC-7  | When no class has an upcoming lecture because the term is over, the card shows the "Semester's over" state with an "Add next term's classes" link instead of a countdown. |
| AC-8  | The push reminder tick uses the calendar-aware logic: no reminder on holidays, after classes end, or after a class is marked done (unit-tested). |
| AC-9  | Admins can list, add, edit and delete calendar events per university and term in a new "Academic calendar" admin section. Writes need step-up confirmation and are audit-logged. |
| AC-10 | Albert-imported `skip_dates` and section `start_date`/`end_date` still apply. Existing next-lecture tests still pass. |
| AC-11 | Works at 390 and 1280 px in light and dark. `DEPLOYMENT.md` documents the migration. Typecheck, tests and build pass. |

## 6. Design / technical notes

- Keep calendar logic pure: `src/lib/academic-calendar.ts` builds an "is this date a class day for weekday X" resolver from events, with unit tests. `findNextLecture` takes an optional calendar plus completion info.
- **Loading the calendar:** the client fetches events for the student's university (cached via react-query, refreshed daily). The server tick loads them with the service role.
- **Matching a section to a term:** sections have a `term` column. Manual "Your times" may not have one. In that case, match by the term window containing today (or the meeting date).
- **Offline:** cache calendar events with the offline engine if simple, so the countdown stays right offline.
- **Testing:** unit tests (holiday, break range, substitution day, classes_end, completion, the product owner's exact case). Playwright with a mocked Supabase covers the card after term end, mark done / undo, and the admin calendar section. The local Postgres SQL test should cover RLS and the seed. Never use the live DB.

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
| 2026-12-22T17:55:02Z | Requirement analyst | Requirement created | University academic calendar |
| 2026-12-22T17:55:32Z | Requirement analyst | Requirement written | 11 acceptance criteria |
| 2026-12-22T17:55:32Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

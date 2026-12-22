# REQ-2026-12-22-university-academic-calendar: University academic calendar

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-university-academic-calendar            |
| Status       | PR raised         |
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

Built on `claude/academic-calendar` (from `preprod`).

**Files**

- `supabase/migrations/20261222120000_university_academic_calendar.sql` (new, idempotent):
  `university_calendar_events` (`id`, `university_id` → universities, `term`, `kind` (9 kinds,
  CHECK), `start_date`, `end_date` (≥ start, ≤ 120 days), `follows_weekday` 0 = Monday … 6 =
  Sunday (required for, and only for, `classes_follow`), `label`, `source_url`, `created_at`,
  `updated_at` (trigger), `updated_by`; unique `(university_id, term, kind, start_date)`).
  RLS on; one SELECT policy for `authenticated`; grants: `authenticated` SELECT only, `anon`
  nothing, `service_role` all. `class_completion (user_id, class_id, completed_on)`, PK
  `(user_id, class_id)`, RLS own rows (insert also requires an enrollment in the class), removed
  by a trigger when the enrollment is deleted.
- `supabase/migrations/20261222120100_seed_nyu_academic_calendar.sql` (new, idempotent): makes
  sure NYU exists (`INSERT … ON CONFLICT DO NOTHING`, then looked up by `email_domain = 'nyu.edu'`)
  and upserts 15 events on `(university_id, term, kind, start_date)`, all with `source_url`.
- `src/lib/academic-calendar.ts` (pure, client + server): kinds/labels, `buildAcademicCalendar`
  (term windows, no-class days with ranges expanded, substitution days), `termLabelOf` (NYU
  class search ids `1268` → Fall 2026, `1274` → Spring 2027), `sectionTerm`, `sectionWindow`,
  `classWeekday`, date helpers, `eventFromRow`.
- `src/lib/next-lecture.ts`: `ScheduledClass` gains optional `term`, `savedAt`, `completedOn`;
  `findNextLecture(items, now, tz, calendar?)` uses the effective window and `classWeekday`
  (looks past breaks up to 70 days). Without a calendar the behaviour is unchanged.
- `src/lib/class-timer.ts`, `src/lib/reminders.ts` (`classStartsSoon(…, calendar)`,
  `computeDueReminders({ …, calendarFor })`), `src/lib/reminders.server.ts` (tick loads
  sections' `term`/`updated_at`, profiles' university, `class_completion` and every university's
  calendar with the service role; a profile without a university uses NYU's calendar).
- `src/lib/academic-calendar-client.ts`: `useAcademicCalendar` (profile's university, else NYU;
  React Query, stale/refetch daily), `useMyCompletions`, mark/undo mutations (optimistic).
  Query roots `academic-calendar` and `class-completion` added to the offline cache
  (`offline/persist.ts`), so the countdown stays right offline.
- `src/lib/class-sections.ts`: also reads `updated_at` (the save date places manual times in a
  term).
- `src/components/NextLectureCard.tsx`: calendar + completions; "⋯" menu → "This class is over
  for me"; "Semester's over" state (one class: "Semester's over — no more classes for <subject>";
  several: "Semester's over" + "No upcoming lectures this term") with an **Add next term's
  classes** button (opens the subjects/sections form) instead of a countdown.
- `src/components/ClassDoneDialog.tsx`: date dialog (default today, New York) + toast with Undo;
  `ClassDoneControl` on the class page ("My final for this class is done" / "Class done for you
  · Dec 4 · Undo"). `ClassTimer.tsx`: calendar + completion ("Class done for you").
- Admin: `src/lib/admin-calendar.functions.ts` (`getCalendarAdmin`, `createCalendarEvent`,
  `updateCalendarEvent`, `deleteCalendarEvent`: admin gate, writes `{ stepUp: true }`, university
  scope, zod validation, audit `calendar.event.create|update|delete` with before/after),
  `src/components/admin/AdminCalendarSection.tsx`, nav entry "Academic calendar"
  (`admin-sections.ts`, `routes/admin.tsx`), audit-log labels.
- `src/integrations/supabase/types.ts`: entries for both tables (inserted, file not reformatted).
- Tests: `src/lib/academic-calendar.test.ts` (28 tests). `DEPLOYMENT.md` section 3f.

**Matching a section to a term:** an NYU section uses its term id; manual times / Albert imports /
unknown ids use the term containing the section's start date, else the day the times were saved
(`class_sections.updated_at`), else today; saved between terms → the next term. A section whose
own start date is outside every known term (e.g. a January-term class) keeps its own dates. The
"class done" date is exclusive: no lectures, timer or reminders from that day on.

**Acceptance criteria**

| AC    | How it is met |
| ----- | ------------- |
| AC-1  | Migration as above; tested on a throwaway local PostgreSQL 16 with a stubbed auth schema: all 47 earlier migrations + both new ones applied, new ones run twice (no duplicates), RLS/grants checked (student reads calendar, insert/update/delete refused, anon refused; completions own-rows only, not-enrolled insert refused, unenroll removes it; constraints). 31/31 checks pass — `evidence/dev-sql-test.log`. Never the live DB. |
| AC-2  | 15 NYU rows (table below), every row with `source_url`; idempotent upsert (re-run keeps 15 rows; an existing `NYU`/nyu.edu row is reused, no second university). Unverified dates omitted (list below). |
| AC-3  | `NO_CLASS_KINDS` days return no weekday. Unit tests: Labor Day (Mon Sep 7 → Sep 14), Thanksgiving Thu–Fri (→ Tue Dec 1), Spring Break Mon–Fri Mar 15–19 2027 (→ Mon Mar 22). |
| AC-4  | `classes_follow` → `follows_weekday`. Unit tests: Wed Oct 14 2026 runs Monday classes (Monday class after Fall Break → Oct 14; Wednesday class → Oct 21); Tue Feb 16 2027 after Presidents Day. |
| AC-5  | Effective end = min(own end, term `classes_end`, done − 1). Unit test with the product owner's case: Mon 4:55–6:55 pm "Your times", no end date, now Tue 2026-12-22 12:54 pm New York → `findNextLecture` null (the old logic gave Mon Dec 28, as in the screenshot), class timer `ended`, also in the break (Jan 10) and for an NYU Fall section (`1268`). Browser: card shows "Semester's over — no more classes for Fundamental algorithm". |
| AC-6  | Card menu and class page; date input (default today NY); optimistic update; toast Undo and class-page Undo. Unit tests (done date stops lectures, timer `ended`, other class continues, undo). Browser: mark done Dec 7 → countdown moves to Databases → Undo → back; class page timer `before` → `ended` → Undo → `before`; row stored/removed. |
| AC-7  | `data-status="none"` renders the "Semester's over" state with "Add next term's classes" (opens the subjects form). Browser at 390/1280, light/dark. |
| AC-8  | Tick uses `computeDueReminders({ calendarFor })` with completions. Unit tests: Labor Day none (1 without calendar), Mondays Dec 21/28 none, done date none, substitution day Wed Oct 14 reminded. |
| AC-9  | Admin "Academic calendar": university select (super admin, several universities) + term filter, list, add/edit/delete dialogs; writes go through `useStepUp` + server `{ stepUp: true }`; audit entries. Browser: 15 rows, Fall filter 8, add (saved + audit `aal2`), duplicate refused with a message, edit, delete, a 30-min-old code opens "Confirm it's you" and nothing is deleted. |
| AC-10 | Albert `skip_dates` and section start/end still applied (unit test with both); all existing next-lecture / class-timer / reminder tests pass unchanged. |
| AC-11 | 390 and 1280, light and dark, no horizontal scroll (checked). `DEPLOYMENT.md` 3f. `bun run typecheck`, `bun test src` (485 pass), `bun run build`, prettier + eslint on changed files pass. |

**Seeded NYU dates** — source for every row: NYU Bulletin, University "2026-2027 Academic
Calendar", https://bulletins.nyu.edu/nyu/academic-calendar/ (fetched 2026-12-22; copy in
`evidence/nyu-bulletin-academic-calendar-2026-27.txt`). The page links to the Office of the
Registrar's academic calendar; `www.nyu.edu` itself was not reachable from the build environment
(network policy), and a search summary of the registrar page agreed on classes end Dec 14,
finals Dec 16–22 and Thanksgiving Nov 26–27.

| Term        | Kind           | Date(s)                  | Label (from the source)                                       |
| ----------- | -------------- | ------------------------ | ------------------------------------------------------------- |
| Fall 2026   | term_start     | 2026-09-02               | Fall semester classes begin                                   |
| Fall 2026   | holiday        | 2026-09-07               | Labor Day - No classes scheduled                              |
| Fall 2026   | no_classes     | 2026-10-12               | Fall Break - No classes scheduled                             |
| Fall 2026   | classes_follow | 2026-10-14 (Monday = 0)  | Legislative Day - Classes meet according to a Monday schedule |
| Fall 2026   | holiday        | 2026-11-26 – 2026-11-27  | Thanksgiving Recess - No classes scheduled                    |
| Fall 2026   | classes_end    | 2026-12-14               | Fall semester classes end                                     |
| Fall 2026   | finals_start   | 2026-12-16               | Final exam period (December 16-22, 2026)                      |
| Fall 2026   | finals_end     | 2026-12-22               | Final exam period (December 16-22, 2026)                      |
| Spring 2027 | term_start     | 2027-01-19               | Spring semester classes begin                                 |
| Spring 2027 | holiday        | 2027-02-15               | Presidents Day - No classes scheduled                         |
| Spring 2027 | classes_follow | 2027-02-16 (Monday = 0)  | Legislative Day - Classes meet according to a Monday schedule |
| Spring 2027 | no_classes     | 2027-03-15 – 2027-03-19  | Spring Break - No classes scheduled                           |
| Spring 2027 | classes_end    | 2027-05-04               | Spring semester classes end                                   |
| Spring 2027 | finals_start   | 2027-05-06               | Final exam period (May 6-12, 2027)                            |
| Spring 2027 | finals_end     | 2027-05-12               | Final exam period (May 6-12, 2027)                            |

**Omitted (not stated by the source; for an admin to enter if wanted):** `term_end` for both terms
(the source gives no separate term end; the finals end is used as the term's last date),
reading days (e.g. Tue Dec 15 2026 and Wed May 5 2027 sit between classes end and finals but are
not labelled in the source; no classes are shown after classes end anyway), January term 2027
(Jan 4–15) and MLK Day (Jan 18 2027) — outside Fall/Spring scope, and seeding the January term
would place no-term manual times in it — and Summer 2027. School-specific calendars (Stern,
Tandon, Langone) that differ from the University calendar are not seeded.

**Developer verification** (no live database): SQL on a local PostgreSQL (31/31,
`evidence/dev-sql-test.log`); built app with the browser pointed at
`https://lectureloop-e2e-mock.supabase.co` (intercepted by Playwright and answered by a local
in-memory Supabase mock, which also served the server functions), every other host blocked:
**64/64 Playwright checks pass** (`evidence/dev-ui-test.log`). Screenshots: `evidence/dev-*.png`
(semester over 390/1280 light/dark and one class; countdown, card menu, mark-done dialog, toast
with Undo; class page done state 390/1280 light/dark; admin calendar 390/1280 light/dark, add,
substitution day form, delete confirm, step-up prompt). The reminder tick's database loading
(`reminders.server.ts`) is covered by typecheck; its rules by unit tests.

**Deploy steps:** see `DEPLOYMENT.md` → "3f. University academic calendar": run the two
migrations in the Supabase SQL editor (in order) before merging into `preprod`, check 15 rows; no
new env vars. Afterwards admins maintain the calendar in the admin portal.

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
| 2026-12-22T18:15:48Z | Developer | Build complete | Calendar table + NYU Fall 2026/Spring 2027 seed (15 rows, bulletins.nyu.edu), calendar-aware countdown/timer/reminders, class done + undo, Semester's over card, admin Academic calendar; SQL 31/31, UI 64/64, 485 unit tests |

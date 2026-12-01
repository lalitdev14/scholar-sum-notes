# REQ-2026-12-01-import-nyu-albert-class-calendar-file: Import NYU Albert class calendar file

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-import-nyu-albert-class-calendar-file            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/albert-ics-import` |
| PR           | https://github.com/lalitdev14/scholar-sum-notes/pull/94 |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> it should support this file (an NYU Albert 'Class Calendar' .ics export: one VEVENT per class meeting pattern with weekly RRULE, EXDATE holidays, room LOCATION, SUMMARY title, no course code)

## 2. Problem / goal

NYU's student portal (Albert) lets students export their **Class Calendar** as an `.ics` file.
The product owner shared a real example (Fall 2026, GRAD) and asked that **students can upload
this file** so LectureLoop learns their whole schedule in one step, instead of picking each NYU
section or typing times. The file has, per meeting pattern, a `VEVENT` with:
`SUMMARY` (course title, e.g. "Fundamental Algorithms"), `DTSTART`/`DTEND` with
`TZID=America/New_York`, `RRULE:FREQ=WEEKLY;UNTIL=…;BYDAY=MO`, several `EXDATE` lines (holidays
and breaks with no class), `LOCATION` (building and room). It has **no course code**. A course
can have several VEVENTs (e.g. "Fundamental Algorithms" lecture Monday 4:55–6:55 pm and
recitation Friday 2:45–3:35 pm). The header also contains a malformed `X-WR-CALDESC` with an
embedded VTIMEZONE that a parser must tolerate.

## 3. Scope

**In scope**

- An **"Import from Albert (.ics)"** option for students: in the "Your subjects this semester"
  dialog and in the section picker / home "Next lecture" invite. Upload by file picker or drag
  and drop (`.ics` only, ≤ 1 MB), parsed in the browser (the file is not uploaded/stored).
- A preview listing each course found (grouped by `SUMMARY`): its meetings (day, time, room),
  term dates, and skipped dates (holidays), and what will happen:
  - matched to a class the student already has (by title, case/space-insensitive), or
  - matched to an NYU course found by searching NYU class search with the title for the
    file's term (top result in the student's school first, like the subjects dialog), with the
    option to pick a different result or skip the course.
- On **Import**: enroll in / create the class (as the subjects dialog does today), and save the
  class schedule from the file for that student (replacing any NYU section or manual times),
  combining all VEVENTs of the course (lecture + recitation), with term dates, rooms and
  skipped dates.
- Skipped dates (EXDATE) and rooms are respected/shown everywhere schedules are used: the
  home "Next lecture" countdown (skips holidays; shows the room, e.g. "Warren Weaver 109"),
  the "Coming up" list, Google Calendar sync (EXDATE on the Google event, location set), and
  push reminders (no reminder on skipped dates).

**Out of scope**

- Uploading other calendars (Google/Outlook exports); non-weekly rules; storing the file.

## 4. User stories

- As a student, I want to upload my Albert class calendar, so that all my classes, times and
  rooms are set up at once.
- As a student, I want holidays in that file respected, so that the countdown and reminders
  don't fire on days without class.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | Students see "Import from Albert (.ics)" in the subjects dialog and from the section picker / Next-lecture invite, with a short hint where to get the file (Albert → Student Center → Class Calendar → Download). File picker and drag-and-drop both work; non-.ics or > 1 MB files show a clear error. |
| AC-2  | Parsing (in the browser, unit-tested with a fixture shaped like the owner's file) reads every VEVENT's SUMMARY, DTSTART/DTEND (New York time), weekly RRULE (BYDAY, UNTIL), EXDATEs and LOCATION; handles folded lines, CRLF/LF, and ignores the malformed X-WR-CALDESC header; invalid or empty files show "We couldn't find classes in this file". |
| AC-3  | The preview groups meetings by course title (the sample shows 3 courses: Foundations of Finance; Fundamental Algorithms with 2 meetings; Database Systems) with days, times, rooms, term dates and the number of skipped dates. |
| AC-4  | Each course is matched to an existing class of the student by title, otherwise to an NYU course found by title search for the file's term (own school first); the student can change the match from the search results or skip the course. If NYU search fails, the course can still be imported by entering the course code by hand. |
| AC-5  | Import enrols the student in each chosen class (creating it if needed, as the subjects dialog does) and saves its schedule from the file (all meetings combined, term start/end, rooms, skipped dates), replacing any previous NYU section/manual times for that class. A toast says "Imported N classes". |
| AC-6  | The home countdown and "Coming up" skip skipped dates and show the meeting's room (e.g. "Mon 4:55 pm · Warren Weaver 109"). |
| AC-7  | Google Calendar sync adds the skipped dates as EXDATEs and the room as the event location; push reminders are not sent on skipped dates. |
| AC-8  | The saved class shows "From Albert · Mon 4:55–6:55 pm, Fri 2:45–3:35 pm" wherever the section label appears; the student can still change it later via the section picker (NYU section or manual times). |
| AC-9  | The uploaded file is not stored or sent to the server (only the resulting schedule is saved); works with keyboard and screen readers, light/dark, 390 px. |
| AC-10 | Typecheck, unit tests (parser incl. EXDATE/UNTIL/multiple VEVENTs/malformed header, grouping, title matching, skipped-date handling in next-lecture and reminders, RRULE+EXDATE for Google) and build pass; no regressions in sections, manual times, countdown, Google sync, reminders. |

## 6. Design / technical notes

- Fixture: create a synthetic `src/lib/__fixtures__/albert-class-calendar.ics` with the **same
  structure** as the owner's file (do not commit the owner's real file — it is personal data;
  a copy for reference is at `/tmp/claude-0/-home-user/328e09d0-a29b-5026-9567-d9ce9f1dde90/scratchpad/ics/albert-sample.ics`).
- Parser: small hand-written ICS parser in `src/lib/ics.ts` (no new dependency).
- Data: extend `class_sections` with additive columns, migration
  `supabase/migrations/20261201120000_class_sections_skip_dates.sql`:
  `skip_dates date[] NOT NULL DEFAULT '{}'`, and allow `schedule_type = 'ALBERT'`,
  `section_no = 'Albert'`; rooms per meeting stored in `meetings` items as optional
  `location` (jsonb already). Update types.ts. **Owner runs it before merge.**
- Term from the file: the UNTIL/DTSTART dates map to an NYU term id (e.g. Fall 2026); reuse the
  terms list from `getNyuTerms`.
- Update `next-lecture.ts`, the countdown card, "Coming up" merge, `google-calendar.ts`
  (EXDATE + location), `reminders.ts` (skip dates) — all with tests.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

**Scope change during build (coordinator, for the product owner):** Google Calendar sync is
being removed from preprod on a separate branch, so **no Google Calendar code was changed**
(`src/lib/google-calendar*.ts`, `GoogleCalendarCard`, refresh routes untouched). The Google
parts of AC-6/AC-7 (EXDATE/location on Google events, Google "Coming up" list) were dropped.
Kept: upload/parse/preview/match/import, skip dates + rooms in the schedule, home countdown
(skips holidays, shows room) and class push reminders skipping holidays.

**New files**

- `src/lib/ics.ts` — small hand-written iCalendar reader (no new dependency): CRLF/LF/CR,
  folded lines, quoted params, text unescaping, nested VALARM skipped, Albert's malformed
  `X-WR-CALDESC` (VTIMEZONE text on one line with `BEGIN:VEVENT` glued to its end) tolerated;
  DTSTART/DTEND/EXDATE/UNTIL converted to New York wall-clock (TZID, `Z` and floating times).
- `src/lib/albert-import.ts` — pure helpers: file check (`.ics`, ≤ 1 MB), grouping VEVENTs by
  title (`normTitle`: case/space/punctuation-insensitive), meetings with rooms, term dates
  (earliest DTSTART → latest UNTIL), skipped dates (EXDATEs on that event's own meeting
  weekdays within its dates, so a recitation's Monday EXDATE never cancels the Monday lecture),
  term mapping (calendar name "Class Calendar - Fall 2026", else start month → NYU term via
  `getNyuTerms`), existing-class match, NYU match (own school first, exact title preferred),
  hand-typed code validation, `buildAlbertSection` (`section_no 'Albert'`, `schedule_type
  'ALBERT'`), `albertLabel` ("From Albert · Mon 4:55–6:55 pm, Fri 2:45–3:35 pm"), `shortRoom`
  ("251 Mercer St (Warren Weaver) Room 109" → "Warren Weaver 109").
- `src/components/AlbertImportDialog.tsx` — the dialog + `AlbertImportButton`.
- `src/lib/class-enroll.ts` — `addCourse` moved out of the subjects dialog (unchanged
  behaviour) plus `addCourseWithId` returning the class id.
- `src/lib/__fixtures__/albert-class-calendar.ics` — synthetic fixture with the owner's file
  structure (CRLF, malformed header with glued first VEVENT, TZID=America/New_York, weekly
  RRULE with UNTIL/BYDAY, multiple EXDATEs, 2 VEVENTs for Fundamental Algorithms, LOCATION, no
  course code; fake UIDs/organizer/rooms). The owner's real file is **not** committed.
- `supabase/migrations/20261201120000_class_sections_skip_dates.sql` — additive:
  `skip_dates date[] NOT NULL DEFAULT '{}'` + `CHECK (cardinality(skip_dates) <= 100)`.
  Existing checks already allow `'Albert'`/`'ALBERT'` (≤ 20 chars), rooms go in `meetings[]`
  jsonb as optional `location`, so no constraint is changed. **Owner must run it before
  merge** (loading/saving sections and the reminder tick now read/write `skip_dates`).

**Changed files**

- `src/integrations/supabase/types.ts` — `class_sections.skip_dates`.
- `src/lib/meeting-times.ts` — `Meeting.location?`; `asMeetings` keeps a non-blank room.
- `src/lib/class-sections.ts` — `SavedSection.skipDates`, `loadMySections` reads
  `skip_dates`; `saveSection` writes `skip_dates` (`[]` for NYU/manual, so picking another
  section later replaces the Albert schedule cleanly). After merging preprod (#92, Google
  Calendar sync removed) `saveSection`/`deleteSection` return `void` and no longer sync to
  Google; no Google code or types remain on this branch.
- `src/lib/next-lecture.ts` — `ScheduledClass.skipDates`, `NextLecture.location`; skipped
  dates are passed over. The base window is 9 days (yesterday … today+7, same fix as PR #93),
  so a once-a-week class is still found after this week's meeting has ended; it extends (up
  to 70 days) only when skipped dates hide every meeting (a break).
- `src/components/NextLectureCard.tsx` — passes skip dates, shows "Mon 4:55 pm · Warren Weaver
  109 · From Albert · …", Albert label instead of "Section Albert", and an "Import from Albert
  (.ics)" button + hint in the invite.
- `src/lib/reminders.ts` / `reminders.server.ts` — `ReminderClass.skipDates`; no class
  reminder on a skipped date; the tick reads `skip_dates`.
- `src/components/SectionPicker.tsx` — label "From Albert · …"; "Import from Albert (.ics)"
  link next to "Enter times manually" (opens the import over the picker).
- `src/components/SemesterSubjectsDialog.tsx` — Albert panel with hint and button at the top;
  uses `class-enroll.ts`.

**Acceptance criteria**

- AC-1: button in the subjects dialog (`albert-import-panel` / `albert-import-open`), section
  picker (`section-albert-import`) and Next-lecture invite (`next-lecture-albert-import`), with
  the hint "In Albert: Student Center → Class Calendar → Download (.ics)". Drop zone
  (`albert-dropzone`) + "Choose file" (`albert-choose-file`, hidden `albert-file-input`).
  Wrong type → "Choose an .ics file — the Class Calendar download from Albert."; > 1 MB →
  "This file is larger than 1 MB. Choose your Albert .ics file." (`albert-error`, role=alert).
- AC-2: `ics.ts` + `ics.test.ts`; empty/invalid/no weekly events → "We couldn't find classes
  in this file".
- AC-3: preview (`albert-preview`, `albert-course` ×3 for the sample) with meetings
  (`albert-meeting`: "Mon 4:55–6:55 pm · Warren Weaver 109"), term dates and
  `albert-skip-count` ("2 skipped dates (Oct 12, Nov 27)").
- AC-4: per-course "Match" select (`albert-match`): "Your classes" (title match), NYU results
  for the file's term (own school first, top 10), "Enter course code…", "Skip this course".
  NYU search failure (or no results) defaults to "Enter course code" with an input
  (`albert-code-input`, validated) so the course can still be imported.
  **Fix after test (TC-11):** suggestions and result order also prefer the student's level:
  graduate vs undergraduate from the file name (Albert's `…_Class_Calendar_GRAD_…` /
  `…_UGRD_…`), else the saved program (`nyu_program`: MS/MA/MBA/MPA/PhD/LLM/Graduate →
  graduate; BA/BS/BFA/Minor/Undergraduate → undergraduate), else none. Order: own school at
  that level (code suffix starting G, e.g. -GA/-GB/-GY, or U, e.g. -UA), rest of own school,
  other schools at that level, the rest. A graduate Courant student's "Database Systems" now
  suggests CSCI-GA 2433, not CSCI-UA 60. The preview heading shows "· graduate courses first"
  (`albert-level`; dialog `data-level`). Helpers `levelFromFileName`, `levelFromProgram`,
  `preferredLevel`, `codeLevel` in `albert-import.ts`, unit-tested.
- AC-5: Import (`albert-import-submit`, "Import N classes") enrols/creates each class (same code
  path as the subjects dialog), saves one `class_sections` row per class with all meetings,
  rooms, term start/end, skip dates (upsert replaces NYU/manual times); toast "Imported N
  classes" (singular "Imported 1 class").
- AC-6: countdown skips skipped dates and shows the room. ("Coming up" not changed — Google
  scope removed.)
- AC-7: class push reminders are not sent on skipped dates. (Google EXDATE/location dropped.)
- AC-8: `sectionLabel`/countdown show "From Albert · Mon 4:55–6:55 pm, Fri 2:45–3:35 pm"; the
  section picker still lets the student choose an NYU section or manual times (which clears
  the skip dates).
- AC-9: file read with `File.text()` in the browser and never sent; only the schedule is
  saved. Labelled controls, `aria-describedby` status per course, role=alert errors, theme
  tokens (light/dark), wraps at 390 px, no new motion.
  **Fix after test (TC-21):** closing the import (Esc, Cancel or ×) returns focus to the
  "Import from Albert (.ics)" button that opened it, at all four entry points
  (`AlbertImportButton` passes its ref; the dialog focuses it in `onCloseAutoFocus` when it is
  still on screen — after a successful import from the Next-lecture invite the button is gone,
  so the default applies).
- AC-10: `bun run typecheck`, `bun test src` (168 pass after the preprod merge removed the
  Google tests), `bun run build` pass; prettier/eslint clean on changed files.

**Tester notes**

- Test ids: see AC list above, plus `albert-import-dialog` (`data-stage` upload|preview),
  `albert-file-name`, `albert-course-title`, `albert-course-dates`, `albert-match-status`,
  `albert-course[data-choice]` (`existing:<id>` / `nyu:<code>` / `code` / `skip` / `pending`).
- Use the fixture `src/lib/__fixtures__/albert-class-calendar.ics` (Fall 2026). Mock NYU class
  search with `NYU_CLASS_SEARCH_URL` (FOSE `?page=fose&route=search`), and Supabase as in
  earlier REQs (needs `class_sections.skip_dates`). Make the NYU mock fail to test the
  hand-typed code path.
- Reminder skip: unit tests in `reminders.test.ts`, or the tick with `REMINDERS_TEST_MODE=1`
  and a section whose `skip_dates` contains today.

## 8. Test summary (tester)

| Total | Pass | Fail | Blocked | Not run | Evidence             |
| ----- | ---- | ---- | ------- | ------- | -------------------- |
| 24    | 21   | 2    | 0       | 1       | `test-evidence.xlsx` |

Environment: local production build of `claude/albert-ics-import` (built with mock `VITE_*`
values), real server functions with `NYU_CLASS_SEARCH_URL` pointed at a local mock FOSE class
search, in-memory mock Supabase (auth/REST/storage) shared by browser and server, mock push
service with the reminder tick in `REMINDERS_TEST_MODE`, Playwright Chromium (fake clock in New
York times, London time zone for TC-08, 390 px light/dark for TC-22). Synthetic Albert-style
`.ics` files plus the repo fixture; never the live Supabase or the owner's file. Tested build:
commit `71e7b8e`, i.e. **before** `origin/preprod` (Google Calendar removal) was merged into the
branch as `ce5a86f` during the test run; the merged code was not re-tested.

**Fail**

- **TC-11** (AC-4, own school first): for a graduate CS student (app school Courant, the
  closest to "GRAD"), "Database Systems" is matched to the undergraduate **CSCI-UA 60** (first
  result) instead of **CSCI-GA 2433**. The app's "own school" is the NYU school, and CSCI-UA and
  CSCI-GA are both Courant, so nothing prefers the graduate course. Own-school ranking itself
  works when the results belong to different schools (control: Stern student → INFO-GB 2335).
  The student can still change the match by hand (TC-12). Product decision needed: prefer the
  file's career/level (e.g. -GA for a GRAD calendar) or accept as is.
- **TC-21** (AC-9, keyboard): Esc closes the import dialog but focus goes to `<body>`, not back
  to the "Import from Albert (.ics)" opener (all 4 entry scenarios checked). Likely cause: the
  dialog is opened from a plain button without a Radix `DialogTrigger`, so Radix has no trigger
  to restore focus to. Everything else (tab order, focus ring, file chooser by Enter, labelled
  Match comboboxes, skip by keyboard, `role="alert"` errors, toast in the `aria-live` region)
  passes.

**Not run — out of scope after the product owner removed Google Calendar sync**

- TC-18 (Google EXDATE/location) entirely. Also the Google parts of TC-16, TC-17, TC-22
  ("Coming up" list), TC-23 (Google RRULE+EXDATE unit tests) and TC-24 (Google sync); those cases
  were judged on their in-scope parts. Note for information: the "Coming up" list (part of the
  Google Calendar card being removed) still shows the skipped Mon Oct 12 lecture on this branch.

Other notes: in the section picker the Albert hint is in the import dialog the link opens, not
next to the link (TC-02, passed).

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
| 2026-12-01T04:22:25Z | Requirement analyst | Requirement created | Import NYU Albert class calendar file |
| 2026-12-01T04:22:55Z | Requirement analyst | Requirement ready for build | 10 ACs; student uploads Albert .ics; skip dates + rooms through countdown, Google sync, reminders; additive migration |
| 2026-12-01T04:24:40Z | Test master | Test cases written | 24 cases covering AC-1..AC-10 |
| 2026-12-01T04:33:14Z | Developer | Build complete | ics parser + Albert import dialog (subjects dialog, section picker, Next-lecture invite); skip dates + rooms in countdown and class reminders; migration 20261201120000_class_sections_skip_dates.sql (owner runs before merge); Google Calendar code untouched per scope change; typecheck, bun test (209 pass), build pass |
| 2026-12-01T04:49:06Z | Tester | Tests executed | 24 cases: 21 pass, 2 fail (TC-11 grad course not preferred for Database Systems; TC-21 focus not returned to opener on Esc), 0 blocked, 1 not run (TC-18 Google, out of scope after Google sync removal); mocks only (local prod build, mock Supabase, mock NYU class search, mock push) |
| 2026-12-01T04:49:06Z | Tester | Evidence generated | test-results.json, 75 screenshots in evidence/, test-evidence.xlsx; status In PM review |
| 2026-12-01T04:51:16Z | Product owner | PR requested before test run finished | Product owner asked for the PR ('generate pr'); tester run in progress, PM review not done; Google Calendar parts dropped after #92 |
| 2026-12-01T04:51:54Z | Release | PR raised | lalitdev14/scholar-sum-notes#94 into preprod (requested by product owner before PM review) |
| 2026-12-01T04:54:02Z | Developer | Fix after test | TC-11: level preference (file name GRAD/UGRD, else nyu_program) in NYU match ranking, unit-tested; TC-21: focus returns to the Import from Albert button on close; section 7 updated; typecheck, bun test (168 pass), build pass |

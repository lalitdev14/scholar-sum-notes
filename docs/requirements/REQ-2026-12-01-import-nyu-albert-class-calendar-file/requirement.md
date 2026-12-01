# REQ-2026-12-01-import-nyu-albert-class-calendar-file: Import NYU Albert class calendar file

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-import-nyu-albert-class-calendar-file            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/albert-ics-import` |
| PR           | (added in step 6) |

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
| 2026-12-01T04:22:25Z | Requirement analyst | Requirement created | Import NYU Albert class calendar file |
| 2026-12-01T04:22:55Z | Requirement analyst | Requirement ready for build | 10 ACs; student uploads Albert .ics; skip dates + rooms through countdown, Google sync, reminders; additive migration |

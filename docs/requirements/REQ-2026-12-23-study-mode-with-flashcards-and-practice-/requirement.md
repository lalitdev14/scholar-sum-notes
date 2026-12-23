# REQ-2026-12-23-study-mode-with-flashcards-and-practice-: Study mode with flashcards and practice tests

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-study-mode-with-flashcards-and-practice-            |
| Status       | PR raised |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/study-mode-with-flashcards-and-practice-` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> take this project and improve this , take this as far as it can possibly go

## 2. Problem / goal

LectureLoop helps students capture notes, but nothing helps them remember what they wrote. The
audit found no flashcards, no practice questions and no review schedule. Study mode closes the
loop: notes -> cards -> short daily reviews -> practice test before the exam. Everything is made
from the student's OWN notes and is private to them.

## 3. Scope

In scope: a Study page, AI-made and hand-made flashcards, spaced review, practice tests, a
"due today" entry on the dashboard and class page.

Out of scope:
- Sharing cards between students, class-wide decks, leaderboards.
- New push notifications.
- Anything that connects to the live database or a real AI service during tests.

## 4. User stories

- As a student, I want flashcards made from my notes so I don't have to write them.
- As a student, I want to be shown each card just before I would forget it.
- As a student, I want a practice test on my notes before an exam.

## 5. Acceptance criteria

- **AC-1 Study page.** `/study` (signed in) lists the student's classes with cards due, total
  cards and "Study now"; opening a class shows its deck. Reachable from the header (desktop and
  mobile), and from a "Study" button on the class page.
- **AC-2 Make cards from notes.** "Make cards from my notes" sends only that student's own saved
  notes for the class (typed notes; handwriting text if already converted) to the configured AI
  model (`resolveTextModel`) and gets 5-20 question/answer cards. The student reviews, edits or
  unticks them before saving. Cards must come from the notes; the prompt says not to add facts
  and treats the notes as material, never as instructions. Near-duplicates of existing cards are
  dropped. Empty notes give "Write and save some notes first."
- **AC-3 Own cards.** Add, edit and delete cards by hand; delete has Undo.
- **AC-4 Review.** One card at a time: show the question, reveal the answer, rate Again / Hard /
  Good / Easy with the next interval shown on each button. Keyboard: Space reveals, 1-4 rate.
  Progress and an end screen (reviewed, next due). Maths renders as in the tutor.
- **AC-5 Schedule.** A pure, unit-tested scheduler (SM-2 style or FSRS; state the choice): Again
  returns the card in the same session, intervals grow with success, ease has a floor, intervals
  are capped (180 days). "Due" follows the student's local day.
- **AC-6 Practice test.** 5 or 10 multiple-choice questions made from the student's notes, four
  options each, one right answer, with an explanation after submitting; score, review of
  mistakes, and "Add missed questions to my cards". Malformed AI questions (not four distinct
  options, bad answer index) are dropped, never shown.
- **AC-7 Cost.** Each AI generation is counted once in the database before the AI call (per
  student and site-wide, see AC-16 and AC-17), refused politely at the limit, with an output token
  cap and an input cap on notes. Reviewing and hand-made cards use no AI.
- **AC-8 Data.** New idempotent migration: `study_cards` and `study_reviews` with RLS so a
  student can only read and write their own rows and only add cards for a class they are enrolled
  in; CHECK limits on text length; removed with the account and with the class.
  `consume_ai_quota` and every existing limit stay exactly as they are.
- **AC-9 Before the migration runs** the rest of the app is unaffected and study mode is off for
  students. An admin on `/study` sees which SQL file to run.
- **AC-10 Offline.** Cards already loaded can be read and reviewed offline; ratings sync when
  back online without being counted twice. Generation says it needs internet.
- **AC-11 Entry points.** The dashboard shows "N cards due" only when N > 0.
- **AC-12** 390 and 1280 px, light and dark, reduced motion, keyboard and screen-reader labels;
  no horizontal scroll. Typecheck, tests and build pass.

Added 2026-12-23, conditions of the owner's approval:

- **AC-13 Off for students by default.** Until a super admin turns it on, students see no Study
  link, no Study button and no "cards due", not even for a moment while the setting loads or right
  after it was turned off. `/study` and `/study/$classId` say "Study mode isn't available yet".
  The server refuses making cards or tests, and the database refuses adding or changing cards and
  rating them, also for hand-made requests.
- **AC-14 Admin preview.** While it is off, admins can use all of study mode on their own notes in
  classes they are enrolled in, and see "Only admins can see this. Turn it on for students in
  Admin."
- **AC-15 Admin settings.** Admin → Study mode: on/off for students; generations per student per
  day (default 3 Free, 10 Pro); generations per day for the whole site (default 200; an empty or
  bad number means the default; "No site-wide limit" is a separate choice); today's use. Only the
  super admin saves, after confirming with password (or code), with an audit log row holding
  before and after. Students can't read or change any of it. `STUDY_ENABLED=false` on the server
  turns study mode off for everyone and always wins. Without the table, study mode is off and the
  page names the SQL file.
- **AC-16 Site-wide limit.** Enforced in one database transaction, so parallel requests can't pass
  it. Only the server can count, and nobody else can read totals. When reached, students see
  "Study mode is resting for today" and lose none of their own tries; reviewing still works.
- **AC-17 Failed tries.** A generation that ends without usable cards or questions is given back
  to the student by the server, at most 3 a day. So one student can cause at most their limit + 3
  AI calls a day. Failed ones stay in the site-wide count.
- **AC-18 Turning off loses nothing.** Cards and reviews stay and return when it is turned on.
  Ratings waiting on a device are kept (also through signing out) and sent later; they never hold
  back notes, slides or anything else, and are not shown as "Syncing".

## 6. Design / technical notes

**Database** (`supabase/migrations/20261223120000_study_mode.sql`, additive, safe to run twice): `study_cards`, `study_reviews`, `record_study_review()`, `study_settings` (one row, off), `study_usage` (per student and day), `study_usage_days` (site total), and the functions `study_open()`, `study_access()`, `study_charge()`, `study_refund()`. `consume_ai_quota` is not touched. One optional environment setting: `STUDY_ENABLED`.

**Off switch and limits:**

- `study_open()` is part of the row rules for adding and changing cards and of `record_study_review()`, so the database refuses even when the page is bypassed. Reading and deleting one's own cards stays allowed: "remove class and delete my data" must work.
- `study_charge()` locks the day's site row, then checks the switch, the student's limit and the site limit, and counts both, so parallel requests take turns. Only the service role can run it, or read the settings and counters.
- The server gives a try back only for a generation it started itself. If the server stops halfway, the try stays counted.
- One counted generation is exactly one AI call: the automatic retry was removed.
- Admins count as Pro with 5x (50 a day), as with every other AI limit, and count towards the site total.
- Pages show nothing of study mode until the server has answered since the page was loaded. If the last known answer was "on", links keep their place unseen, so the header doesn't jump. Offline, the last known answer is used.
- `STUDY_ENABLED` is known to the server, not to the database: it hides the pages and stops all AI use, while a hand-made request could still save or rate the student's own cards (no cost).
- A refused rating stays in the device queue, marked by the refusal. After the first refusal in a round the others wait too, without asking for each.

**Scheduler** (`src/lib/study-schedule.ts`): SM-2 style, chosen over FSRS because it needs no training data, can be explained in a sentence and can be written identically in SQL. Integer maths only (ease in thousandths, 1.3 to 3.0, start 2.5). First success: Hard 1, Good 2, Easy 4 days. After that Hard x1.2, Good x ease, Easy x ease x1.3, each at least a day longer than the button before it, at most 180 days. Again: due the same day, ease -0.2. A due day is a plain local date, so clock changes don't affect it.

**Replayed, late and two-device ratings:**

- Every rating gets its id on the device, and that id is the primary key of `study_reviews`. Sending it again stores nothing.
- The browser never sends a schedule. On each new review the database locks the card and replays all of its reviews in the order they were made (`reviewed_at`, then `id`). The result is the same whatever order they arrive in.
- A success on a card that isn't due yet changes nothing, so rating the same card on two devices on one day counts once.
- A device clock in the future is set back to the server's time, and the local day must be within a day of the UTC date.
- Students can't write the schedule columns (column-level grants).

**AI:** notes are sent as reference material only, up to 40,000 characters (longer notes are sampled evenly and the page says so); output is capped at 8,000 tokens. The use is counted in the database before the model call. Every card and question is checked with zod and dropped if malformed; if nothing usable is left the student sees an error.

**Other decisions:** Delete is a soft delete so Undo keeps the schedule (removed for good after a day). Adding, editing and deleting cards needs internet; reading and reviewing does not. Unsaved suggestions and a test in progress are kept in memory only, so a page reload loses them.

**Existing screens touched:** the header (the extra link did not fit: links now show from 1024 px and the menu button below that; the university chip shows from 1400 px, or 1536 px on a class page, and stays in the account menu), the class page's title row (stacks below 1024 px), the dashboard, and the offline outbox.

**Risks:** the migration must run for Study to work; until then it is off. Pre-prod shares the live database, so the switch in Admin is the same one for both sites. The rules exist twice (TypeScript and SQL) and must be changed together; the SQL test compares them on 300 random histories.

## 7. Build summary (developer)

| AC | How it is met |
| --- | --- |
| AC-1 | `/study` and `/study/$classId`; "Study" in the header and phone menu; "Study" button on the class page |
| AC-2 | "Make cards from my notes": own typed notes and handwriting only, then an edit/untick screen; near-duplicates and bad cards dropped |
| AC-3 | Add, edit and delete dialogs, Undo on delete |
| AC-4 | `ReviewSession`: Space and 1 to 4, next interval on each button, progress, end screen, maths as in the tutor |
| AC-5 | `study-schedule.ts` with unit tests (time zones, clock changes, cap, ease floor) |
| AC-6 | `PracticeTest`: 5 or 10 questions, score, explanations, "Add missed questions to my cards" |
| AC-7 | Counted in the database before the AI call; input and output capped |
| AC-8 | Migration with RLS, column grants, CHECK limits and cascades |
| AC-9 | A missing table is recognised: off for students, admins see the file to run, everything else is unchanged |
| AC-10 | Cards are kept on the device; ratings go through the existing outbox |
| AC-11 | "N cards due" on the dashboard, only when N is above 0 |
| AC-12 | Checked at 390, 768 and 1280 px, light and dark, reduced motion; header also at 1024 to 1536 px with Study shown and hidden |
| AC-13 | `useStudyAccess` / `StudyGate` in the pages, `assertStudyOpen` on the server, `study_open()` in the database |
| AC-14 | State "preview" for admins, with the note on every study page |
| AC-15 | `AdminStudySection`, `getStudySettings` / `updateStudySettings`, `study_settings` |
| AC-16 | `study_charge()` |
| AC-17 | `withStudyCharge()` and `study_refund()` |
| AC-18 | `isParked` in the offline queue |

Developer checks:

- Unit tests: 740 pass, 0 fail.
- SQL on a throwaway PostgreSQL 16: 60 checks pass and 42 of 42 forbidden actions refused (`evidence/dev-sql-test.log`), including 30 to 40 requests at once at the student and site limits.
- Browser on the built app with a mock Supabase and mock AI: 107 pass, 0 fail; the search and combined suite: 79 pass, 0 fail. Screenshots: `evidence/dev-*.png`.
- Header with Study shown and hidden: on the class page the logo was cut off at 1024 px and "Feedback" ran under the class code at 1536 px. Fixed: up to 1151 px the account button shows only the picture, and the university chip is left out on class pages while Study is shown.
- Not tested: a real AI model, the live database, a real screen reader, Safari and Firefox.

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
| 2026-12-23T01:19:24Z | Requirement analyst | Requirement created | Study mode with flashcards and practice tests |
| 2026-12-23T01:19:24Z | Requirement analyst | Requirement written | From the 2026-12-23 project audit |
| 2026-12-23T01:19:24Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
| 2026-12-23T01:43:46Z | Developer | Build complete | AC-1 to AC-12 built. 672 unit tests, 35 SQL checks (20/20 forbidden actions refused), 62 browser checks pass on mocks. Not tested with a real AI model or the live database. |
| 2026-12-23T04:11:20Z | Developer | Off switch, admin preview and limits built | Study mode is off for students until a super admin turns it on; admin preview; Admin > Study mode; atomic site-wide and per-student limits; failed tries given back (3 a day); kill switch STUDY_ENABLED; offline ratings kept while off. AC-13 to AC-18 added, AC-7 and AC-9 updated. |
| 2026-12-23T04:11:20Z | Developer | Checks | Typecheck, lint (0 errors), build and 740 unit tests pass; SQL on throwaway PostgreSQL: 60 checks pass, 42 of 42 forbidden actions refused; browser with mocks: study 107 pass, search 79 pass. |
| 2026-12-23T04:11:20Z | Developer | Header crowding fixed | Class page header with Study shown was cut off at 1024 px and overlapped at 1536 px; checked again at 390 to 1536 px with Study shown and hidden. |
| 2026-12-23T16:34:44Z | Developer | Merged and rechecked (main session) | Combined with the typing fix, search and foundations; 835 unit, 107 study, 79 search, 119 notes browser checks and 60 SQL checks pass |

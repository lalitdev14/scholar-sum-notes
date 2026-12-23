# REQ-2026-12-23-study-mode-with-flashcards-and-practice-: Study mode with flashcards and practice tests

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-study-mode-with-flashcards-and-practice-            |
| Status       | In test           |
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
- **AC-7 Cost.** Each AI generation is charged once in the database via a new `study` feature in
  `consume_ai_quota` (10 a day), refused politely at the limit, with an output token cap and an
  input cap on notes. Reviewing and hand-made cards use no AI.
- **AC-8 Data.** New idempotent migration: `study_cards` and `study_reviews` with RLS so a
  student can only read and write their own rows and only add cards for a class they are enrolled
  in; CHECK limits on text length; removed with the account and with the class. Extending
  `consume_ai_quota` keeps every existing limit exactly as it is in the newest definition.
- **AC-9 Before the migration runs** the rest of the app is unaffected and `/study` says it is
  being set up, instead of an error.
- **AC-10 Offline.** Cards already loaded can be read and reviewed offline; ratings sync when
  back online without being counted twice. Generation says it needs internet.
- **AC-11 Entry points.** The dashboard shows "N cards due" only when N > 0.
- **AC-12** 390 and 1280 px, light and dark, reduced motion, keyboard and screen-reader labels;
  no horizontal scroll. Typecheck, tests and build pass.

## 6. Design / technical notes

**Database** (`supabase/migrations/20261223120000_study_mode.sql`, additive, safe to run twice): `study_cards`, `study_reviews`, `record_study_review()`, and one new `study` limit (10 a day, admins 5x like every other limit) in `consume_ai_quota`. No new environment settings.

**Scheduler** (`src/lib/study-schedule.ts`): SM-2 style, chosen over FSRS because it needs no training data, can be explained in a sentence and can be written identically in SQL. Integer maths only (ease in thousandths, 1.3 to 3.0, start 2.5). First success: Hard 1, Good 2, Easy 4 days. After that Hard x1.2, Good x ease, Easy x ease x1.3, each at least a day longer than the button before it, at most 180 days. Again: due the same day, ease -0.2. A due day is a plain local date, so clock changes don't affect it.

**Replayed, late and two-device ratings:**

- Every rating gets its id on the device, and that id is the primary key of `study_reviews`. Sending it again stores nothing.
- The browser never sends a schedule. On each new review the database locks the card and replays all of its reviews in the order they were made (`reviewed_at`, then `id`). The result is the same whatever order they arrive in.
- A success on a card that isn't due yet changes nothing, so rating the same card on two devices on one day counts once.
- A device clock in the future is set back to the server's time, and the local day must be within a day of the UTC date.
- Students can't write the schedule columns (column-level grants).

**AI:** notes are sent as reference material only, up to 40,000 characters (longer notes are sampled evenly and the page says so); output is capped at 8,000 tokens. The limit is charged in the database before the model call and is not given back if the AI fails, as with summaries. Every card and question is checked with zod and dropped if malformed; if nothing usable is left the student sees an error.

**Other decisions:** Delete is a soft delete so Undo keeps the schedule (removed for good after a day). Adding, editing and deleting cards needs internet; reading and reviewing does not. Unsaved suggestions and a test in progress are kept in memory only, so a page reload loses them.

**Existing screens touched:** the header (the extra link did not fit: links now show from 1024 px and the menu button below that; the university chip shows from 1400 px, or 1536 px on a class page, and stays in the account menu), the class page's title row (stacks below 1024 px), the dashboard, and the offline outbox.

**Risks:** the migration must run for Study to work; until then only `/study` shows a "being set up" message. The rules exist twice (TypeScript and SQL) and must be changed together; the SQL test compares them on 300 random histories.

## 7. Build summary (developer)

| AC | How it is met |
| --- | --- |
| AC-1 | `/study` and `/study/$classId`; "Study" in the header and phone menu; "Study" button on the class page |
| AC-2 | "Make cards from my notes": own typed notes and handwriting only, then an edit/untick screen; near-duplicates and bad cards dropped |
| AC-3 | Add, edit and delete dialogs, Undo on delete |
| AC-4 | `ReviewSession`: Space and 1 to 4, next interval on each button, progress, end screen, maths as in the tutor |
| AC-5 | `study-schedule.ts` with unit tests (time zones, clock changes, cap, ease floor) |
| AC-6 | `PracticeTest`: 5 or 10 questions, score, explanations, "Add missed questions to my cards" |
| AC-7 | `study` limit charged before the AI call; input and output capped |
| AC-8 | Migration with RLS, column grants, CHECK limits and cascades |
| AC-9 | A missing table is recognised: `/study` explains, everything else is unchanged |
| AC-10 | Cards are kept on the device; ratings go through the existing outbox |
| AC-11 | "N cards due" on the dashboard, only when N is above 0 |
| AC-12 | Checked at 390, 768 and 1280 px, light and dark, reduced motion |

Developer checks:

- Unit tests: 672 pass, 0 fail (32 new).
- SQL on a throwaway PostgreSQL 16: 35 checks pass and 20 of 20 forbidden actions refused (`evidence/dev-sql-test.log`). It found and fixed a deadlock when one card's ratings arrived in parallel.
- Browser on the built app with a mock Supabase and mock AI: 62 pass, 0 fail. Screenshots: `evidence/dev-*.png`.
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

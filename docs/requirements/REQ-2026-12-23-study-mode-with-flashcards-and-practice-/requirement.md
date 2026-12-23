# REQ-2026-12-23-study-mode-with-flashcards-and-practice-: Study mode with flashcards and practice tests

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-study-mode-with-flashcards-and-practice-            |
| Status       | Ready for build   |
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

Pages and files affected, data or database changes (migrations), environment settings, risks.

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
| 2026-12-23T01:19:24Z | Requirement analyst | Requirement created | Study mode with flashcards and practice tests |
| 2026-12-23T01:19:24Z | Requirement analyst | Requirement written | From the 2026-12-23 project audit |
| 2026-12-23T01:19:24Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

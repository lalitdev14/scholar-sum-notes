# REQ-2026-12-23-typed-notes-are-never-lost: Typed notes are never lost

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-typed-notes-are-never-lost            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/typed-notes-are-never-lost` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> take this project and improve this , take this as far as it can possibly go

## 2. Problem / goal

Found in the 2026-12-23 audit. In `class.$classId.tsx` an effect copies the server's note into the
editor every time the `my-note` query brings a changed row. After any save, and when an AI summary
finishes, the row changes, so text typed since then is silently replaced. A summary takes many
seconds, so a student who keeps typing during it loses that text. Edits made online are also only
saved when the student presses Save.

## 3. Scope

In scope: the typed-notes editor on the class page: refreshes, autosave, leaving the page.

Out of scope:
- Handwriting and recordings.
- Real-time editing on two devices at once; new tables or migrations.
- Anything that connects to the live database during tests.

## 4. User stories

- As a student, I never want to lose something I typed, whatever the app is doing.

## 5. Acceptance criteria

- **AC-1** Text typed while a save, a summary or any refresh is running stays in the editor, with
  the cursor where it was. First written as a failing browser test that shows the bug.
- **AC-2** With no unsaved edits, a newer copy from the server (another device) still appears.
- **AC-3** With unsaved edits and a different newer server copy, the student's text stays and a
  short notice offers the other copy; neither is dropped silently.
- **AC-4 Autosave.** Online edits save by themselves about 3 seconds after typing stops, and at
  least every 30 seconds while typing. No toast; the status shows Saving / Saved / not saved. The
  Save button and Ctrl/Cmd+S work as before.
- **AC-5** One save at a time; a slower earlier save can never overwrite later text. A first save
  can't create two notes for one class.
- **AC-6** Clearing the editor is not autosaved over existing notes.
- **AC-7** Leaving the class page or closing the tab with unsaved edits keeps them (saved, or on
  the device and synced next time).
- **AC-8** A failed autosave falls back to the existing on-device copy and retries; signing out or
  switching class never saves one class's text into another.
- **AC-9** Offline behaviour, summaries, transcript insertion, version restore and export are
  unchanged. Typecheck, tests and build pass; 390 and 1280 px.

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
| 2026-12-23T01:35:40Z | Requirement analyst | Requirement created | Typed notes are never lost |
| 2026-12-23T01:35:41Z | Requirement analyst | Requirement written | From the 2026-12-23 project audit |
| 2026-12-23T01:35:41Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

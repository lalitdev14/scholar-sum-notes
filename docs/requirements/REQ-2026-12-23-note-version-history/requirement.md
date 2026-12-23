# REQ-2026-12-23-note-version-history: Note version history

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-note-version-history            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/note-version-history` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> take this project and improve this , take this as far as it can possibly go

## 2. Problem / goal

`saveNote` overwrites the note in place. If a student clears a page, pastes over it, or a stale
device syncs an old copy, the earlier text is gone; only an admin restoring a nightly backup can
get it back. Students should be able to recover their own work in seconds.

## 3. Scope

In scope: automatic versions of typed notes, a history panel, restore.

Out of scope:
- Versions of handwriting pages, recordings or slides.
- Side-by-side diff editing or collaboration.
- Anything that connects to the live database during tests.

## 4. User stories

- As a student, I want to see earlier versions of my notes and bring one back.

## 5. Acceptance criteria

- **AC-1 Automatic.** A database trigger keeps the PREVIOUS content when a note's content changes,
  whichever way it was saved (online, offline sync, another device). Summary-only updates create
  no version.
- **AC-2 Sensible spacing.** At most one version per note every 10 minutes, except that a large
  loss (new text under half the length of the old, old over 200 characters) is always kept.
- **AC-3 Limits.** The newest 50 versions per note are kept; older ones are pruned by the trigger.
- **AC-4 History panel.** "Version history" on the class page's notes opens a list (date and
  time, words, change in words) with a read-only preview rendered with the existing safe note
  renderer.
- **AC-5 Restore.** "Restore this version" asks to confirm, puts the text into the editor and
  saves it through the normal save path; the replaced text becomes a version itself, so a restore
  can be undone. Unsaved edits are saved first.
- **AC-6 Private.** RLS: students read only their own versions; nobody can insert, change or
  delete versions from the browser. Admins get no access to contents. Deleted with the note.
- **AC-7** The trigger never blocks saving a note: if keeping a version fails, the save succeeds.
- **AC-8 Before the migration runs**, saving works as now and the panel says history isn't
  available yet. Offline it says it needs internet.
- **AC-9** 390 and 1280 px, light and dark, keyboard; typecheck, tests and build pass.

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
| 2026-12-23T01:19:26Z | Requirement analyst | Requirement created | Note version history |
| 2026-12-23T01:19:27Z | Requirement analyst | Requirement written | From the 2026-12-23 project audit |
| 2026-12-23T01:19:27Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

# REQ-2026-12-23-note-version-history: Note version history

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-note-version-history            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/note-history` |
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

**Database** (`supabase/migrations/20261223130000_note_versions.sql`, no environment settings):

- `note_versions`: `note_id` (deleted with the note), `user_id`, `content`, `words`, `saved_at`
  (when that text was last saved as the note, shown in the list), `created_at` (when it was
  replaced; used for spacing, order and pruning).
- `keep_note_version()`, an `AFTER UPDATE` trigger on `notes` that runs only when `content`
  changed. It can't alter the save. Every error is caught (including a statement timeout) and
  logged as a warning with the error code only; it waits at most 1 second for a lock.
- `note_visible_text()`: the text without editor tags, for word counts and the large-loss rule.
  `visibleNoteText()` in `src/lib/note-versions.ts` follows the same rules.

**App:** `NoteHistoryButton` (in the class page's notes toolbar) loads `NoteHistoryPanel` when
first opened. The class route only gains the button and `restoreVersion()`.

Decisions:

- **Restores are a second exception to the 10-minute rule.** AC-5 needs the replaced text to
  become a version, but AC-2 alone would skip it when a version was kept minutes earlier. When
  the new text equals one of the note's versions, the trigger always keeps the old text.
- The large-loss rule measures visible text, so pasting a short, heavily styled text over long
  notes still counts as a loss.
- An empty note isn't kept as a version: there is nothing to restore, and it would use up the
  10-minute slot.
- The service role has no access either, so admin portal code can't read versions.
- Restore is off while edits still wait to sync: queued edits are merged into one upload, so
  the replaced text would never reach the database.

Known limit: a note that already has 50 versions, with unsaved edits, restored to its very
oldest version: saving the edits can prune that version first, so the edits may not be kept as a
version. The restore itself works.

## 7. Build summary (developer)

- **AC-1** Trigger on `notes`, so every way of saving is covered; summary-only updates are skipped.
- **AC-2** 10-minute spacing, large-loss rule, and the restore exception described above.
- **AC-3** The trigger deletes everything after the newest 50 of that note.
- **AC-4** "Version history" next to Save and Delete: date and time, words and change from the
  version before; preview with `SafeNoteHtml`, the renderer My notes uses for typed notes.
- **AC-5** Confirm, save unsaved edits, put the text in the editor, save with `saveTypedNotes`.
  If the edits can't be saved to the server, nothing is restored and they stay in the editor.
- **AC-6** RLS select-own policy; `SELECT` is the only grant, to `authenticated`.
- **AC-7** Tested with a failing constraint, a missing column, function and table, a locked table
  and a statement timeout: the note saved every time.
- **AC-8** A missing table shows "isn't available yet"; offline shows "Needs internet".
- **AC-9** Checked at 390 and 1280 px, light and dark, and with the keyboard only.

A code file that fails to load normally reloads the page. For this panel it shows a message
instead (`loadWithoutReload` in `src/lib/stale-deploy.ts`), so unsaved notes aren't lost.

Developer checks: 61 SQL checks on a throwaway PostgreSQL 16 (`evidence/dev-sql-test.log`), 54
browser checks on the built app with a mock Supabase (`evidence/dev-ui-test.log`), unit tests in
`src/lib/note-versions.test.ts`.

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
| 2026-12-23T01:33:28Z | Developer | Build complete | Migration with trigger, history panel and restore; 61 SQL and 54 browser checks pass; typecheck, unit tests, lint and build pass |

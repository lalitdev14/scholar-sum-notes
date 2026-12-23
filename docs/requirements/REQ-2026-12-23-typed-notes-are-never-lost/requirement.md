# REQ-2026-12-23-typed-notes-are-never-lost: Typed notes are never lost

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-typed-notes-are-never-lost            |
| Status       | In build |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/never-lose-notes` |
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
- **AC-3 Copies sync by themselves** (changed after the user saw the first version: "it should be
  synced , no need to show this pop up"). When the server has another copy, the two are merged
  automatically: no notice, no choice, no toast, no "Conflict copy" heading. Edits in different
  places are combined; if the same passage was changed on both sides, both versions of that
  passage stay, one after the other. No text either side typed is dropped, nothing is duplicated.
- **AC-3b Open pages stay in step.** Another tab in the same browser shows a saved change within
  about 2 seconds, another device within about 20 seconds while the page is visible, and at once
  when the page is looked at again. The cursor, selection and scroll position stay put.
- **AC-3c** Two open copies always settle on the same text and then stop saving.
- **AC-3d** Notes synced after being offline are merged in the same way.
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

No migration and no new settings. Built on `claude/note-history` (PR #132).

- `src/lib/typed-notes.ts`: the decisions, pure: what to do with a copy from the server (ignore,
  build on it, show it, offer it) and when to autosave.
- `src/lib/typed-notes-saver.ts` (`NoteSaver`): holds one class's text and saves it, one save at a
  time. There is one per student and class, outside the page, so it works the same whether
  changing class remounts the page or not.
- `src/lib/typed-notes-client.ts`, `src/hooks/use-typed-notes.ts`: connect it to the server, the
  offline queue, closing the tab and signing out. `src/components/NoteSaveStatus.tsx`: the status
  and the notice.
- `saveNote` writes only over the copy the text is based on (`updated_at`). Otherwise it writes
  nothing and returns the server's copy. Pages opened before this release keep the old behaviour.
- `src/lib/note-id.ts`: a class's first note always gets the same id for a student, so two first
  saves can't make two notes.
- `src/lib/offline/drafts.ts`: text not saved yet is also in local storage (within 0.4 s, and when
  the tab closes). The next time the app opens it joins the offline queue. Sign-out deletes it.
- Offline queue: recognises its own earlier text after a lost answer, and no longer overwrites a
  "Conflict copy" when the student kept typing during the sync.
- `NoteEditor`: outside text goes in at once and changes only the part that differs, so the cursor
  stays. Notes that are only written differently (old format) don't count as edited.

Decisions:

- The Save button and Ctrl/Cmd+S don't wait for a choice when another copy exists: both are kept,
  the other one below under "Conflict copy", as the offline queue already did. Leaving the page
  without choosing does the same.
- "Summarize my notes" stops when the notes could not be saved, instead of using a summary on the
  older text.
- Undo can no longer turn a just opened note into an empty one.

Known limits:

- Text typed in the last 0.4 seconds before the browser or device crashes.
- A tab still open from a student who signed out in another tab: text typed there and not saved
  yet is dropped, because it must not be saved for whoever signs in next.
- "Sign out anyway" after the warning that changes aren't synced deletes them, as before.
- "Keep mine" and "Use the other copy" drop the copy not chosen, with 15 seconds to undo; version
  history keeps it only under its own rules.
- If the browser refuses both local storage and IndexedDB, only autosave protects the text.

## 7. Build summary (developer)

- **AC-1** A refresh with text we already know never touches the editor. The browser test failed
  for a slow save and a slow summary before the fix and passes now (`evidence/dev-ui-test.log`).
- **AC-2** With nothing unsaved, a newer copy is shown.
- **AC-3** A notice offers Keep both, Keep mine and Use the other copy. Nothing is written until
  the student chooses, saves or leaves.
- **AC-4** 3 seconds after typing stops, at most 30 seconds while typing; no toast; the status
  next to "Your notes" says Saving, Saved, Not saved yet or Not saved · will retry.
- **AC-5** Saves wait for each other, the server refuses a late one, and first saves share an id.
- **AC-6** Cleared notes aren't autosaved or saved on leaving; the saved text is there next time.
- **AC-7** Leaving saves at once. A closed, reloaded or crashed tab leaves a draft.
- **AC-8** A failed autosave joins the offline queue. Each class has its own saver and editor, and
  nothing is saved once another student is signed in.
- **AC-9** The version history suite passes on this build. Transcripts, handwriting and own slides
  were checked, also at 390 px. Export was not run: its code didn't change.

Developer checks (mock Supabase and mock AI only): 80 browser checks, 9 more on a build that
remounts the page on a class change, 54 version history checks, and 55 new unit tests, one of
which runs 400 random orders of typing, failures, going offline and edits on another device and
looks for lost text. One version history check now waits for the running save to end before it
looks at the Save button; what it checks is unchanged.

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
| 2026-12-23T04:09:25Z | Developer | Bug reproduced | Text typed during a slow save and a slow summary was lost on the code before the fix (evidence/dev-ui-test.log) |
| 2026-12-23T04:09:25Z | Developer | Build complete | AC-1 to AC-9 built; 78 + 9 browser checks, 54 version history checks and the unit tests pass; mocks only |
| 2026-12-23T04:11:19Z | Product owner | Steps 3-5 waived | Standing instruction to develop and raise the PR; main session reviewed the code |
| 2026-12-23T04:22:33Z | Requirement analyst | Change requested by user | Copies must sync automatically, no pop-up: AC-3 rewritten, AC-3b to AC-3d added |

# REQ-2026-12-01-save-button-works-on-the-handwrite-tab: Save button works on the Handwrite tab

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-save-button-works-on-the-handwrite-tab            |
| Status       | PR raised |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/save-handwriting` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> there is a error about write something first (pressing the top Save button while on the Handwrite tab with pen strokes shows 'Write something first.')

## 2. Problem / goal

On a class page, the big orange **Save** button in "Your notes" only saves the **typed** note.
When the student is on the **Handwrite** tab and has written on a slide/notebook page (but typed
nothing), pressing Save shows the error toast **"Write something first."** (from `handleSave` in
`src/routes/_authenticated/class.$classId.tsx`), even though they clearly wrote something. The
handwriting has its own small save icon in the pen toolbar, which students miss.

## 3. Scope

**In scope:** what the top Save button does per tab, and its messages.
**Out of scope:** the notebook's own toolbar, export, typed-note saving logic.

## 4. User stories

- As a student writing with a pen, I want the main Save button to save my handwriting.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | On the Handwrite tab, Save saves the handwriting (all unsaved pages of the open notebook/slide pages, same as the notebook's own save, including offline queueing) and shows the same success toast as that save. It also saves typed notes if there are unsaved typed changes. |
| AC-2 | On the Type tab, Save behaves as today. |
| AC-3 | "Write something first." is never shown when the current tab has content; when nothing at all has been written/typed, the message reads "Nothing to save yet — type or write something first." |
| AC-4 | On the Transcribe tab, Save saves typed notes if changed, otherwise it is disabled with a tooltip "Recordings save from the recorder". |
| AC-5 | Save is disabled (not erroring) when there is nothing unsaved on the current tab; it shows a spinner while saving. Keyboard shortcut (if any) follows the same rules. |
| AC-6 | Works offline (queued) like the existing saves; typecheck, tests and build pass; no regressions in typed notes, handwriting, export. |

## 6. Design / technical notes

Expose a save handle from `HandwritingNotebook` (e.g. `forwardRef`/`useImperativeHandle` with
`saveAll()` and `hasUnsaved`) and call it from the class page's Save when the Handwrite tab is
active. Keep its existing toolbar save working.

## 7. Build summary (developer)

Commit `a6f7495` on `claude/save-handwriting`.

- `src/lib/save-plan.ts` (new, pure): `planSave({tab, typedUnsaved, typedHasText, inkUnsaved, inkHasContent})`
  decides what the top Save does → `{typed, ink, disabled, reason}`. Unit tests in
  `src/lib/save-plan.test.ts` (10 tests).
- `src/components/HandwritingNotebook.tsx`: the `NotebookHandle` ref now also exposes `saveAll()` (the
  existing "Save all": every page with unsaved ink, slide pages from "Write on slide"/"Write on all
  slides" included, same toast, queued on the device offline) and `hasUnsaved()`; new
  `onUnsavedChange` prop. Its own toolbar Save / Save all are unchanged.
- `src/routes/_authenticated/class.$classId.tsx`: notes tabs are now controlled (`notesTab`); the top
  Save calls `handleTopSave`, which follows `planSave`. Typed notes count as unsaved when they have
  text that differs from the saved/queued copy (or the last copy Save saved).

| AC | How it is met |
| -- | ------------- |
| AC-1 | Handwrite tab: Save calls `notebookRef.saveAll()` (toast `Saved N page(s) in "<notebook>"`, offline → queued on the device by the existing page save), then saves typed notes too if they have unsaved changes. |
| AC-2 | Type tab: saves typed notes exactly as before (same online/offline/queue paths and toasts); never touches ink. |
| AC-3 | "Write something first." removed from the Save path. When nothing at all is typed or written, Save is disabled with tooltip "Nothing to save yet — type or write something first." (same text if typed save is ever called empty). With content that is all saved, the tooltip says "All changes saved". |
| AC-4 | Transcribe tab: saves typed notes if changed; otherwise disabled with tooltip "Recordings save from the recorder". |
| AC-5 | Disabled (wrapper span carries the tooltip) when nothing is unsaved on the current tab; while saving it shows a spinning icon + "Saving…" and `aria-busy`. There is no Save keyboard shortcut on the class page, so none to align. |
| AC-6 | Offline uses the existing queued saves (verified: offline draw → Save → `Saved 1 page…`; offline typed → "Saved on this device · will sync"). `bun run typecheck`, `bun test src` (253 pass), `bun run build`, eslint and prettier all pass. Toolbar "Save page" still works (page shows "Saved"). |

Quick Playwright check (built app, mocked Supabase): Type tab empty → Save disabled with the "Nothing to
save yet…" tooltip; Handwrite + stroke → Save enabled → toast `Saved 1 page in "CSCI-GA 2433 notebook ·
Dec 1"`, no "Write something first", one `handwriting_pages` row, Save then disabled ("All changes
saved"); Transcribe → "Recordings save from the recorder"; no page errors. Also: opening a saved
notebook now switches to the Handwrite tab.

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
| 2026-12-01T05:50:09Z | Requirement analyst | Requirement created | Save button works on the Handwrite tab |
| 2026-12-01T05:50:09Z | Requirement analyst | Requirement ready for build | 6 ACs; bug from product owner screenshot |
| 2026-12-01T05:50:09Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |
| 2026-12-01T05:55:37Z | Developer | Build complete | planSave helper + notebook saveAll/hasUnsaved handle; top Save per tab; typecheck/tests/build pass; Playwright smoke OK |
| 2026-12-01T05:56:14Z | Release | Included in release PR | Product owner asked for everything in one prod PR; shipped via claude/release-2026-12-01 → main |

# REQ-2026-12-23-search-across-all-my-notes: Search across all my notes

| Field        | Value                                     |
| ------------ | ----------------------------------------- |
| ID           | REQ-2026-12-23-search-across-all-my-notes |
| Status       | In test                                   |
| Requested by | Product owner                             |
| Created      | 2026-12-23                                |
| Branch       | `claude/search-everything`                |
| PR           | (added in step 6)                         |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> take this project and improve this , take this as far as it can possibly go

## 2. Problem / goal

My notes can be searched only by subject and notebook name. Students remember a term, not which
class it was in. One search box should find any word across their own notes and jump to it.

## 3. Scope

In scope: a search dialog available on every signed-in page: classes, typed notes, AI summaries,
converted handwriting and transcripts where the text is already stored, and quick page links.

Out of scope:

- Searching other students' content or inside slide files.
- AI search. New tables.
- Anything that connects to the live database during tests.

## 4. User stories

- As a student, I want to type a word and see every note of mine that mentions it.

## 5. Acceptance criteria

- **AC-1 Open.** Ctrl/Cmd+K and a search button in the header (desktop and mobile) open the
  dialog; it does not hijack the shortcut while a dialog that uses it is open.
- **AC-2 Results.** From 2 characters, debounced: grouped into Classes, Notes, Summaries,
  Handwriting and Transcripts, with class name and a short excerpt with the match highlighted.
- **AC-3 Go there.** Enter or click opens the right class page and tab.
- **AC-4 Own content only.** Queries run as the signed-in student (RLS) and also filter by their
  user id. `%`, `_`, `\` and filter characters in the search are treated as plain text.
- **AC-5 Fast and bounded.** Results are capped per group, outdated requests are ignored, and
  full note bodies are not sent to the browser for the excerpt.
- **AC-6 Offline.** Searches what is cached on the device and says so.
- **AC-7** Text is rendered as text (no HTML from notes). Loading, empty and error states.
- **AC-8** Keyboard and screen-reader friendly, 390 and 1280 px, light and dark; typecheck, tests
  and build pass. No migration.

## 6. Design / technical notes

- No migration, new table, package or environment setting.
- `src/lib/search.ts`: shared, I/O-free rules (query clean-up, filter escaping, visible text,
  excerpts, highlight ranges, grouping). `search.server.ts` runs the queries,
  `search.functions.ts` is the server function, `search-offline.ts` searches cached reads.
- The database filter only narrows down candidates. A result is shown only when the words a
  student can see match, so markup is never a match and words split by formatting still are.
- UI: `SearchButton.tsx` (header button and shortcut) loads `SearchDialog.tsx` on first use.
- Class page: `?tab=type|write|record|summary` opens a tab once, then leaves the address. The page
  also starts afresh when going straight from one class to another; before, unsaved text of the
  first class could have stayed on screen and been saved to the second.
- Risks: filters cannot use an index, so speed depends on how much one student has stored (it was
  not measured on a real database). Opening a result in another class discards unsaved typing and
  stops a recording, as every other link on the class page already does.

## 7. Build summary (developer)

- **AC-1** Header button (icon; with label and shortcut from 1536 px) on every page that uses the
  signed-in header, and Ctrl+K (Cmd+K on a Mac). Ignored while another dialog is open. The
  separate admin portal has its own header and no search.
- **AC-2** From 2 characters, 250 ms after typing stops. Groups in the order of the requirement,
  plus page links. The typed text is matched as one phrase; case is ignored, accents are not.
  Transcripts also match by title and summaries by key takeaways.
- **AC-3** Notes open Type, summaries Summary, handwriting Handwrite, transcripts Transcribe.
- **AC-4** Uses the student's own database client; every content query also filters by `user_id`,
  and only classes they are enrolled in are searched. `% _ \ *`, commas, quotes and brackets are
  plain text.
- **AC-5** 5 results per group with a "type more" note; at most 100 candidate rows are read per
  search for handwriting and for transcripts. Only excerpts leave the server. Results are tied to
  the text they answer, so late answers are ignored.
- **AC-6** Offline, or when the server can't be reached, cached reads and unsynced typed notes are
  searched and a banner says so.
- **AC-7** Results are React text nodes. Loading, empty and error (with "Try again") states.
- **AC-8** Arrow keys, Enter, Escape, combobox roles and an announced result count.

Checks: typecheck, eslint and prettier (changed files) and build pass; 666 unit tests pass (26
new); 79 browser checks pass on the built app against a mock database. Screenshots:
`evidence/dev-*.png`.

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

| Time (UTC)           | Role                | Action              | Details                                                                                                                          |
| -------------------- | ------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-23T01:19:30Z | Requirement analyst | Requirement created | Search across all my notes                                                                                                       |
| 2026-12-23T01:19:31Z | Requirement analyst | Requirement written | From the 2026-12-23 project audit                                                                                                |
| 2026-12-23T01:19:31Z | Product owner       | Steps 3-5 waived    | Develop-and-PR workflow per user instruction                                                                                     |
| 2026-12-23T01:36:35Z | Developer           | Build complete      | Search dialog, server and offline search, class tab links. 666 unit tests, 79 browser checks on a mock, typecheck and build pass |

# REQ-2026-12-23-search-across-all-my-notes: Search across all my notes

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-search-across-all-my-notes            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/search-across-all-my-notes` |
| PR           | (added in step 6) |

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
| 2026-12-23T01:19:30Z | Requirement analyst | Requirement created | Search across all my notes |
| 2026-12-23T01:19:31Z | Requirement analyst | Requirement written | From the 2026-12-23 project audit |
| 2026-12-23T01:19:31Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

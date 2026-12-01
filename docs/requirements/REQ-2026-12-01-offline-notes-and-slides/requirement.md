# REQ-2026-12-01-offline-notes-and-slides: Offline notes and slides

| Field        | Value                                   |
| ------------ | --------------------------------------- |
| ID           | REQ-2026-12-01-offline-notes-and-slides |
| Status       | PR raised |
| Requested by | Product owner                           |
| Created      | 2026-12-01                              |
| Branch       | `claude/offline-notes`                  |
| PR           | (added in step 6)                       |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> is it possible to make website run without internet , uploading file pdf and taking notes ... add the offline feature as well

## 2. Problem / goal

Students often have no or poor internet in lecture halls and on the subway. Today LectureLoop
needs a connection for everything. The product owner asked for the website to work **without
internet for uploading PDF slides and taking notes**, syncing when the connection returns.

## 3. Scope

**In scope**

- **App works offline after one online visit.** The service worker (`public/sw.js`, already
  used for push) caches the app shell, JS/CSS and fonts, so the signed-in app opens offline,
  including on iPad/iPhone when added to the Home Screen.
- **Signed-in offline.** If the student was signed in, they stay signed in offline; the app
  uses the saved session and cached data. First sign-in still needs internet.
- **Classes and notes offline.** The dashboard, class list and each class's notes, slides list
  and handwriting the student has opened before are cached on the device (IndexedDB) and shown
  offline.
- **Typing notes offline.** Notes save to the device immediately and are queued; when back
  online they upload automatically.
- **Handwriting offline.** Slide/notebook pen strokes save locally and sync later.
- **Adding PDF slides offline.** A PDF picked offline is stored on the device, shown at once in
  the slide viewer, and uploaded (storage + `lecture_slides` row) when back online.
- **Status UI.**
  - An "Offline" indicator in the header while offline.
  - A per-item sync state: "Saved on this device · will sync", "Syncing…", "Synced".
  - A toast "Back online — synced N changes" after reconnecting.
- **Conflicts.** If the server copy changed since the device copy was based on it (e.g. edited
  on another device), keep the latest version as the note and save the other as a
  "Conflict copy (device, <time>)" so nothing is lost.
- **Needs-internet actions.**
  - AI summary, handwriting-to-text, transcription, PowerPoint→PDF conversion, NYU search,
    Albert matching and reminders settings show "Needs internet" (disabled with a tooltip)
    while offline.
  - Summaries the student requests offline are queued and run once online.

**Out of scope**

- Offline first sign-in, offline AI, offline PowerPoint rendering, offline audio recording upload
  (recording itself may already work locally; not changed here).

## 4. User stories

- As a student without internet in class, I want to open my class and take notes, so that I
  don't lose anything.
- As a student, I want to add PDF slides offline and see them right away, so that I can write
  on them.
- As a student, I want everything to sync automatically when I'm back online.

## 5. Acceptance criteria

| ID    | Criterion                                                                                                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1  | After one online visit while signed in, reloading or opening the app offline shows the signed-in app (header, home, dashboard, classes) instead of a browser error page.                                                  |
| AC-2  | A class opened before can be opened offline with its notes, slides list and previously viewed PDF pages and handwriting.                                                                                                  |
| AC-3  | Typing notes offline saves locally at once (survives reload while offline) and shows "Saved on this device · will sync"; when online again they upload automatically and show "Synced".                                   |
| AC-4  | Pen strokes on slides/notebooks offline are kept locally and synced when online.                                                                                                                                          |
| AC-5  | Adding a PDF offline shows it in the slide viewer immediately (writable), marks it "Will upload", and uploads it plus its record when online; the result matches an online upload.                                        |
| AC-6  | An "Offline" indicator appears in the header while offline and disappears when back online; after reconnect a toast reports how many changes were synced. Sync retries with backoff and never duplicates notes or slides. |
| AC-7  | If the same note changed on the server meanwhile, the latest version wins and the other is kept as a clearly named conflict copy; no text is lost.                                                                        |
| AC-8  | Features that need internet are disabled offline with "Needs internet"; a summary requested offline is queued and generated once online.                                                                                  |
| AC-9  | Local data is per user: signing out clears that user's offline data on the device (after warning if unsynced changes exist); another user on the same device never sees it.                                               |
| AC-10 | Works in light/dark, 390 px, iPad Safari (Home Screen) and desktop Chrome; typecheck, unit tests (queue, sync, conflict resolution, cache keys) and build pass; no regressions online.                                    |

## 6. Design / technical notes

- Service worker: precache the built assets (hashed files from the Vite/nitro output) and use
  network-first with cache fallback for navigations; keep the existing push handlers. Bump a
  cache version on deploy so new releases replace old caches.
- Local store: IndexedDB (small wrapper, no heavy dependency unless needed; `idb-keyval` /
  `idb` acceptable) with stores for cached reads, an outbox of pending writes, and PDF blobs.
- Sync engine in `src/lib/offline/` (pure, unit-tested): outbox ordering, idempotency keys,
  retry with backoff, conflict copy creation using `updated_at`.
- Integrate with TanStack Query: persist relevant queries; use `navigator.onLine` + `online`
  /`offline` events and failed-fetch detection.
- Supabase writes from the outbox use the same RLS-protected calls as today; storage uploads use
  the same paths. No database migration expected; if one is needed it must be additive.

## 7. Build summary (developer)

**How it works.** `public/sw.js` now also caches the app: the build writes `/sw-manifest.json`
(every hashed `/assets/*` file plus a version, `vite.config.ts`), the service worker precaches
those files and the `/dashboard` and `/` page shells, serves pages network-first with the saved
copy offline, keeps Google Fonts and signed Storage images, and replaces everything when the
manifest version changes (each deploy). Push reminder handlers are unchanged. The app keeps
per-user data in IndexedDB (`lectureloop-offline:<userId>`, `src/lib/offline/store.ts`): cached
reads (TanStack Query, `persist.ts`), slide files (`files`) and an outbox of writes
(`sync.ts`/`outbox.ts`). `engine.ts` runs the queue in the browser: sends oldest first when
online, retries with exponential backoff (2 s doubling to 5 min, ±20 % jitter), holds back later
writes of the same class after a failure, and coalesces repeated edits of one note into one
upload. Handlers (`handlers.ts`) use the same RLS-protected Supabase calls and storage paths as
the online code; ids and paths are chosen on the device and "already exists" counts as done, so
retries never duplicate. No database migration.

| AC    | How it is met                                                                                                                                                                                                                                                                                                                                                                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1  | Precached app + page shells; `_authenticated` uses the saved session offline (no auth-server call, no 30 s token-refresh wait); home stays signed in offline.                                                                                                                                                                                                                                                |
| AC-2  | Cached reads restored per user on start (class, notes, slide lists, handwriting rows, dashboard); viewed slide PDFs (and PowerPoint PDF copies) kept in IndexedDB (30 most recent); signed handwriting images kept by the service worker; the open notebook's ink was already kept locally.                                                                                                                  |
| AC-3  | Offline, every edit is saved to the outbox after 300 ms and shows "Saved on this device · will sync"; the editor reloads the newest device copy; online the queue sends it and shows "Syncing…" then "Synced". "Save" also queues offline, or when the request fails for lack of connection.                                                                                                                 |
| AC-4  | Handwritten pages saved offline (image, slide background, strokes) go to the outbox with a device-chosen page id and upload (same paths, insert-or-update) when online.                                                                                                                                                                                                                                      |
| AC-5  | A PDF picked offline is stored on the device, listed first and opened in the viewer at once (writable), marked "Will upload"; online it uploads to the same storage path and inserts the `lecture_slides` row with the device-chosen id. PowerPoint offline says it needs internet.                                                                                                                          |
| AC-6  | Header pill "Offline" (with unsynced count) replaces the university chip while offline, "Syncing N…" while sending; toast "Back online — synced N changes"; backoff + idempotent handlers (unit-tested).                                                                                                                                                                                                     |
| AC-7  | `conflict.ts`: if the server copy changed since the device copy's base (`updated_at` and text), the later version stays the note and the other is appended under "Conflict copy (device, <time>)" / "Conflict copy (server, <time>)"; when one text contains the other nothing is duplicated; a retried write adds no second copy.                                                                           |
| AC-8  | Offline: AI summary shows "Needs internet" and queues the request (runs after the notes sync; a Pro/empty-notes refusal becomes a toast); Convert to text, Transcribe, AI slide overview, bookmarks, PowerPoint upload, NYU search (subjects dialog, Enroll/Add class, section picker), Albert import and reminders are disabled with "Needs internet"; deleting notes or synced slides also needs internet. |
| AC-9  | One database per user; sign-out warns when changes are unsynced (cancel keeps you signed in), then deletes the database, the files cache and the in-memory query cache (also on the 30-day inactivity sign-out). Offline sign-out signs out locally.                                                                                                                                                         |
| AC-10 | Theme tokens in both themes, `motion-reduce` on spinners, layout checked at 390 px and 1280 px in light and dark. Typecheck, `bun test src` (206 pass, 33 new), build and prettier pass.                                                                                                                                                                                                                     |

**Verification (developer).** Unit tests in `src/lib/offline/*.test.ts` (outbox ordering and
coalescing, idempotent retries after lost answers, backoff, refused writes, edits during a send,
conflict copies, per-user databases and clearing, cached-read keys/restore). Playwright smoke check
of the production build with mocked Supabase and `context.setOffline` (33 checks, desktop + 390 px,
light + dark, all pass): reload offline shows class page, dashboard and home; type offline → reload
offline → still there → online → uploaded once; PDF offline → shown (2 pages) → online → storage
upload + row with the same path; handwritten page offline → uploaded; summary queued offline →
runs once online; "Back online — synced 3 changes"; no duplicates after further ticks; synced
class and PDF reopen offline; sign-out warning and data deletion. Screenshots: `evidence/dev-*.png`.

**Known limits.**

- The device must have opened the app once online after this release (to install the new service
  worker and cache files); a class, PDF or handwriting image is offline only after it was opened
  online on that device. First sign-in needs internet.
- Offline PDFs only; PowerPoint upload and conversion need internet. Renaming/removing synced
  slides, deleting notes, bookmarks and removing classes need internet.
- Saved handwritten pages appear in the "Saved" list after they sync; until then they stay in the
  open notebook (already kept locally).
- A queued summary counts against the free weekly summaries when it runs; if the plan refuses it,
  the student gets a toast instead of the upgrade dialog.
- Conflict detection covers typed notes (one note per class). Handwritten pages are per page:
  the last saved version wins.
- iPad/iPhone: Safari may evict offline data of sites not added to the Home Screen after weeks
  without use; the Home Screen app keeps it. Not tested on a physical iPad here (Chromium only).
- "Offline" is shown when the browser reports no connection or a request fails for lack of one;
  on a network with no internet the first save may wait for that request to fail before it is
  queued.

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

| Time (UTC)           | Role                | Action                      | Details                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | ------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-01T05:05:44Z | Requirement analyst | Requirement created         | Offline notes and slides                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-12-01T05:05:44Z | Requirement analyst | Requirement ready for build | 10 ACs; offline app shell, notes, handwriting, PDF slides, sync + conflicts                                                                                                                                                                                                                                                                                                                                                     |
| 2026-12-01T05:05:44Z | Product owner       | Steps 3-5 waived            | Product owner: develop and raise PR without the test/PM workflow                                                                                                                                                                                                                                                                                                                                                                |
| 2026-12-01T05:39:58Z | Developer           | Build complete              | Offline app shell (SW precache from sw-manifest.json), per-user IndexedDB cache + outbox sync engine (backoff, idempotent ids, conflict copies), offline notes/handwriting/PDF slides, Offline header pill + sync labels + reconnect toast, Needs-internet gating, sign-out clearing. typecheck, bun test src (206 pass), build, prettier pass; Playwright offline smoke 33/33 desktop+390px light+dark. Status set to In test. |
| 2026-12-01T05:42:12Z | Release | Merged preprod | Resolved header conflict with profile/photo; profile Sign out now clears offline data too |

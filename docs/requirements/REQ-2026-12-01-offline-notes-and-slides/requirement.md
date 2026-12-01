# REQ-2026-12-01-offline-notes-and-slides: Offline notes and slides

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-offline-notes-and-slides            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/offline-notes` |
| PR           | (added in step 6) |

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

| ID    | Criterion |
| ----- | --------- |
| AC-1  | After one online visit while signed in, reloading or opening the app offline shows the signed-in app (header, home, dashboard, classes) instead of a browser error page. |
| AC-2  | A class opened before can be opened offline with its notes, slides list and previously viewed PDF pages and handwriting. |
| AC-3  | Typing notes offline saves locally at once (survives reload while offline) and shows "Saved on this device · will sync"; when online again they upload automatically and show "Synced". |
| AC-4  | Pen strokes on slides/notebooks offline are kept locally and synced when online. |
| AC-5  | Adding a PDF offline shows it in the slide viewer immediately (writable), marks it "Will upload", and uploads it plus its record when online; the result matches an online upload. |
| AC-6  | An "Offline" indicator appears in the header while offline and disappears when back online; after reconnect a toast reports how many changes were synced. Sync retries with backoff and never duplicates notes or slides. |
| AC-7  | If the same note changed on the server meanwhile, the latest version wins and the other is kept as a clearly named conflict copy; no text is lost. |
| AC-8  | Features that need internet are disabled offline with "Needs internet"; a summary requested offline is queued and generated once online. |
| AC-9  | Local data is per user: signing out clears that user's offline data on the device (after warning if unsynced changes exist); another user on the same device never sees it. |
| AC-10 | Works in light/dark, 390 px, iPad Safari (Home Screen) and desktop Chrome; typecheck, unit tests (queue, sync, conflict resolution, cache keys) and build pass; no regressions online. |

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
| 2026-12-01T05:05:44Z | Requirement analyst | Requirement created | Offline notes and slides |
| 2026-12-01T05:05:44Z | Requirement analyst | Requirement ready for build | 10 ACs; offline app shell, notes, handwriting, PDF slides, sync + conflicts |
| 2026-12-01T05:05:44Z | Product owner | Steps 3-5 waived | Product owner: develop and raise PR without the test/PM workflow |

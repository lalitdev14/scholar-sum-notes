# REQ-2026-12-22-shared-class-slides-with-duplicate-check: Shared class slides with duplicate check

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-shared-class-slides-with-duplicate-check            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-22          |
| Branch       | `claude/shared-class-slides` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> add a option for admin and user of class to add lecture slide of one class that will be available to all the students, add check of duplicate match content and then allow to upload

## 2. Problem / goal

Today lecture slides are private. Each student uploads their own copy (`public.lecture_slides`, RLS `user_id = auth.uid()`). Every student in a class has to find and upload the same deck, and many copies of the same file pile up. The product owner wants admins, and students enrolled in a class, to share a lecture deck with **all students of that class**. Before upload, a duplicate check prevents the same (or nearly the same) deck being shared twice.

## 3. Scope

**In scope**

- **Shared class slides:** a new kind of deck, owned by the class rather than a student.
  - **Who can share:** admins (any class within their admin scope) and students **enrolled** in that class.
  - **Who can see:** every student enrolled in the class, plus admins in scope. Nobody else.
  - **Where they show:** on the class page next to the student's private decks, with a "Class" badge. A tooltip says who shared it: "Shared by a classmate" for a student (the uploader's name is hidden from other students for privacy), or "Shared by LectureLoop" for an admin. Admins see the uploader's name and email.
  - **What students can do with them:** view, page through, laser pointer, pen/highlighter (the same viewer). Annotations stay personal or ephemeral, as for private decks where the viewer supports them; bookmarks on shared decks are out of scope.
  - **Who can delete:** the uploader, or an admin. Deleting removes the file from storage too.
  - **Private decks are unchanged.** A student can still upload private decks as today.
- **Share flow** on the class page: "Share slides with class". Pick a PDF or PPTX, the same types and 50 MB limit as now. Then:
  1. A **confirmation checkbox** is required: "I have the right to share these slides with my class (e.g. they were provided by the professor)."
  2. A **title** (prefilled from the file name, ≤ 120 chars) and an optional lecture date.
  3. A **duplicate check runs before uploading**:
     - **Exact match:** the file's SHA-256, computed in the browser and re-verified on the server, equals a shared deck already in this class. The upload is **blocked**: "These slides are already shared in this class: <title>, shared <date>", with an "Open it" button.
     - **Content match:** the extracted text of the deck is compared with the shared decks in this class. PDF text comes via the pdf.js already used by the viewer; PPTX text comes via the existing pptx helpers.
       - The comparison uses normalised words with shingles (e.g. 5-word shingles, Jaccard or MinHash), plus per-page text hashes.
       - **≥ 90% similar:** blocked as a duplicate, showing which deck it matches and the similarity percentage.
       - **70–90% similar:** a warning, "Looks similar to <title> (82% match) — is this an updated version?", with **Upload anyway** or **Cancel**.
       - **< 70%:** the upload goes ahead.
     - **Decks with almost no text** (e.g. scanned images): the text check is skipped, the exact hash check still applies, and a note says "Couldn't check the content of this file — only exact copies are detected".
  4. Upload with a progress bar, then the deck appears for everyone in the class.
- **Server-side enforcement:** a server function issues the upload slot only after checking enrolment or admin scope, plus the exact-hash check. A finalise step verifies the stored file's SHA-256 matches the claimed hash, re-checks for duplicates (race-safe with a unique `(class_id, content_sha256)` constraint), and inserts the row. The text fingerprint is computed in the browser and stored. This is an accepted limitation: the exact-hash check is the hard guarantee.
- **Limits:** at most 10 shared uploads per user per day. Admins are not limited.
- **Report:**
  - Students can "Report" a shared deck: wrong class, inappropriate, or copyright.
  - Admins see reports in a new "Shared slides" area of the admin portal Classes section (or a new section). There they can list shared decks per class, open, delete (audit-logged) and dismiss reports.
- **Admin upload:** admins can share slides to any class in scope from the admin portal, with the same duplicate check.
- **Database:** a new idempotent migration.
  - **`class_shared_slides`:** id, class_id → classes ON DELETE CASCADE, uploaded_by, uploader_is_admin, title, lecture_date, file_path (unique), file_name, content_type, size_bytes, content_sha256, text_fingerprint (compact form, e.g. MinHash signature array or shingle hash sample), page_count, created_at. UNIQUE (class_id, content_sha256).
  - **`class_shared_slide_reports`.**
  - **Access rules (RLS):** select for enrolled students and admins; insert and delete only through server functions (service role); report insert by enrolled students.
  - **Storage:** shared files live under `shared/<class_id>/…` in the `lecture-slides` bucket. Read access is granted to enrolled students via a policy or signed URLs from a server function (signed URLs preferred). There is no direct client write to `shared/`.
- **Offline:** the offline engine may cache shared decks the same way as private decks if that's simple; otherwise shared decks are online-only, with a clear note.

**Out of scope**

- Professor accounts and verification of professor identity.
- Version history or "replace" for shared decks (upload a new one instead).
- Bookmarks and synced annotations on shared decks.
- Cross-class duplicate detection.

## 4. User stories

- As a student, I want to share the professor's slides with my class, so that everyone has them without each uploading a copy.
- As a student, I want shared slides to appear on my class page automatically, so that I can take notes next to them straight away.
- As a student or admin, I want the app to tell me the slides are already shared, so that the class doesn't end up with duplicates.
- As an admin, I want to upload slides for a class and remove inappropriate or reported decks, so that the shared library stays clean.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | An enrolled student or an admin in scope can share a PDF/PPTX (≤ 50 MB) with a class after ticking the rights confirmation. Non-enrolled students cannot (server-enforced). |
| AC-2  | Shared decks appear for every enrolled student of that class with a "Class" badge, and are invisible to anyone else (RLS + storage access tested). |
| AC-3  | An exact duplicate (same SHA-256 in the same class) is blocked before upload with the existing deck's title, date and an "Open it" button. The server re-verifies the hash, and the unique constraint prevents race duplicates. |
| AC-4  | A content match ≥ 90% is blocked. 70–90% shows a warning with the match percentage and Upload anyway / Cancel. Below 70% uploads normally. Unit tests cover the similarity function (identical, reordered, edited and unrelated decks). |
| AC-5  | Decks with too little extractable text skip the content check, show the "only exact copies are detected" note, and still get the exact-hash check. |
| AC-6  | Students see "Shared by a classmate" or "Shared by LectureLoop". Admins see the uploader's identity. |
| AC-7  | The uploader or an admin can delete a shared deck, which removes the row and the storage object. Admin deletes are audit-logged. |
| AC-8  | Students can report a shared deck with a reason. Admins can list shared decks per class, view reports, delete decks and dismiss reports in the admin portal. Admins can also upload shared decks there, with the same duplicate check. |
| AC-9  | A student is limited to 10 shared uploads per day (server-enforced). Admins are exempt. |
| AC-10 | Private decks keep working exactly as before. |
| AC-11 | The migration is idempotent and tested on a local Postgres (never the live DB). Access rules are tested for enrolled, non-enrolled and admin users. |
| AC-12 | Works at 390 and 1280 px in light and dark. `DEPLOYMENT.md` documents the migration. Typecheck, tests and build pass. |

## 6. Design / technical notes

- **Existing code to reuse:** `LectureSlideViewer.tsx`, `src/lib/pptx-*.ts`, `slide-copy-path.ts`, the offline engine's slide handling, the class page deck tabs, `admin-gate.server.ts` (`assertAdmin`, `adminScope`) and the admin Classes section.
- **Hashing:** SHA-256 via Web Crypto in the browser. On the server, hash the uploaded object (stream it from storage with the service role) before finalising.
- **Fingerprint:** keep it small (e.g. 128-value MinHash over 5-word shingles), stored as `int4[]` or jsonb, and compared on the server for the class's shared decks. The class count is small, so comparing in server code is fine.
- **Testing:** unit tests for normalisation, shingling, MinHash/Jaccard thresholds and hash verification. Playwright with a mocked Supabase covers share, exact duplicate blocked, near duplicate warning, scanned-PDF note, visibility for enrolled versus non-enrolled users, delete, report and admin moderation. Never use the live DB.

## 7. Build summary (developer)

**What changed**

- `supabase/migrations/20261222180000_class_shared_slides.sql` (new, idempotent):
  `class_shared_slides` (UNIQUE `(class_id, content_sha256)`, path must be
  `shared/<class_id>/…`, ≤ 50 MB), `class_shared_slide_reports` (one per student per deck),
  `can_view_class_shared_slides()` (enrolled, super admin, admin in university scope), RLS +
  column grants (browsers can't read `uploaded_by` or the fingerprint, can't insert/update/delete
  decks), report insert for enrolled students only, and restrictive storage policies so no
  browser can write/update/delete under `shared/`.
- `src/lib/slide-similarity.ts`: normalisation, 5-word shingles per page, 128-value MinHash,
  per-page text hashes, similarity = max(MinHash estimate, page-hash Jaccard), thresholds
  (≥ 90 block, 70–89 warn), low-text rule (< 40 words), fingerprint validation.
- `src/lib/slide-hash.ts` (Web Crypto SHA-256 + claim verification), `src/lib/slide-text.ts`
  (page text via pdf.js / JSZip + the existing `textFromSlideXml`), `src/lib/shared-slides.ts`
  (limits, labels, paths, the 10-a-day decision).
- `src/lib/shared-slides.functions.ts` + `shared-slides.server.ts`: list (RLS), start (access,
  limit, exact + content check, signed upload slot), finish (download with service role, type /
  size / SHA-256 re-verification, duplicate re-check, insert, unique-violation handling, refused
  files deleted), signed download URL, uploader delete, report; admin list (uploader name/email,
  reports), admin start/finish (no limit, `uploader_is_admin`), open, delete, dismiss reports —
  admin actions go through `adminScope` and are audit-logged (`shared_slides.upload|delete|dismiss_reports`).
- UI: `ShareSlidesDialog` (rights checkbox, title prefilled ≤ 120, optional lecture date,
  duplicate states with "Open it", "Upload anyway"/"Cancel", low-text note, progress bar),
  `ReportSlidesDialog`, class page ("Share with class" button, empty-state link, shared decks in
  the deck tabs with a "Class" badge, info tooltip, Report or Remove), `LectureSlideViewer`
  `shared` mode (signed URL, no bookmarks, no PDF-copy upload), admin portal section
  **Shared slides** (`AdminSharedSlidesSection`). `types.ts`: the two tables + function added by
  hand. `shared-slides` list query persisted for offline.

**How each AC is met** (developer evidence: `evidence/dev-e2e.log` — 81 Playwright checks, all
pass; `evidence/dev-sql-test.log`; screenshots `evidence/dev-*.png`)

| AC    | How |
| ----- | --- |
| AC-1  | Share dialog needs the rights checkbox (button disabled until ticked); PDF and PPTX checked by name + magic bytes and ≤ 50 MB in the browser and again on the server. `start`/`finish` refuse non-enrolled students ("Join this class to share slides with it.") — tested by replaying the server call with a non-enrolled token. |
| AC-2  | RLS select via `can_view_class_shared_slides`; list read with the student's own session; files only through signed URLs issued after an RLS read. SQL test: enrolled sees, non-enrolled sees 0 rows, admins by scope, anon denied, storage `shared/` not readable/writable by browsers. E2E: classmate sees the deck with "Class" badge; non-enrolled sees none and gets no signed link. |
| AC-3  | Browser SHA-256 → exact match blocked before any upload slot ("These slides are already shared in this class: <title>, shared <date>" + "Open it"). Server re-hashes the stored file (mismatch refused and file deleted — e2e), re-checks duplicates, and `UNIQUE (class_id, content_sha256)` handles races (SQL test + 23505 handling). |
| AC-4  | `closestDeck` over the class's stored fingerprints; ≥ 90 % blocked, 70–89 % warning with % and Upload anyway / Cancel, < 70 % uploads. Unit tests: identical, reformatted, reordered, small edit (block), 2/20 slides rewritten (warn), half new and unrelated (ok). E2E: re-export 100 % blocked, updated deck 87 % warned. |
| AC-5  | < 40 words → no fingerprint stored, content check skipped, note "Couldn't check the content of this file — only exact copies are detected"; exact check still blocks the same scan (e2e). |
| AC-6  | Students: "Shared by a classmate" / "Shared by LectureLoop" (uploader sees "Shared by you"); `uploaded_by` is not granted to browsers. Admin list shows name · email ("Admin upload · …" for admin decks). |
| AC-7  | Uploader delete (`deleteMySharedSlide`, checks `uploaded_by`) and admin delete remove the storage files and the row (reports cascade); admin delete audit-logged. A classmate's delete is refused by the server (e2e). |
| AC-8  | Report dialog (wrong class / inappropriate / copyright + details), saved with the student's session under RLS, one per student. Admin → Shared slides: per-class filter, "Reported only", open (signed URL), delete, dismiss reports (audit-logged), "Share slides with a class" with the same duplicate check. |
| AC-9  | Server counts the uploader's shares in the last 24 h at start and finish; the 11th is refused with "You can share up to 10 slide decks a day. Try again tomorrow."; admins exempt (e2e with 10 seeded for both). |
| AC-10 | Private upload/rename/remove/bookmarks code paths unchanged; e2e: private upload goes to `<uid>/<class>/…` + `lecture_slides`, no Class badge, rename/remove/bookmark present; SQL test: private insert still allowed. |
| AC-11 | Migration applied after all 48 earlier migrations on a throwaway local PostgreSQL 16 with stubbed auth/storage, re-run twice (once with data); RLS for enrolled, non-enrolled, admin in/out of university scope, super admin, anon. Local DB deleted afterwards. |
| AC-12 | Screenshots at 390 and 1280 px, light and dark (class page, share dialog, admin list); no horizontal scroll (checked). `DEPLOYMENT.md` § 3g documents the migration and the flow. `bun run typecheck`, `bun test src` (497 pass), `bun run build`, prettier + eslint on changed files pass. |

**Decisions / limitations**

- In the student app every account (admins included) shares as an enrolled student; admin powers
  (any class in scope, no limit, "Shared by LectureLoop", delete any, see identities) are in the
  admin portal behind the existing admin gate (aal2).
- The text fingerprint is computed in the browser (accepted in § 3); the SHA-256 is the
  server-verified guarantee. Content similarity is only checked within the class.
- Shared PowerPoint decks are shown with the built-in PowerPoint view (no exact PDF copy, since
  browsers can't write under `shared/`). Shared decks have no bookmarks (out of scope).
- Shared decks opened once are kept on the device for offline use; sharing needs internet.
- An upload slot that is issued but never finished leaves an orphan file under `shared/`.

**Deploy steps**

1. Supabase SQL editor: run `supabase/migrations/20261222180000_class_shared_slides.sql` (safe
   for the live code, safe to re-run) **before** merging into `preprod`.
2. Merge into `preprod`; test on https://lectureloop-preprod.vercel.app (share, duplicate,
   report, admin → Shared slides). No new environment variables.
3. Release PR `preprod` → `main`.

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
| 2026-12-22T17:53:29Z | Requirement analyst | Requirement created | Shared class slides with duplicate check |
| 2026-12-22T17:54:03Z | Requirement analyst | Requirement written | 12 acceptance criteria |
| 2026-12-22T17:54:03Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
| 2026-12-22T18:22:50Z | Developer | Build complete | Migration 20261222180000 (tested on local PG, idempotent, RLS); share flow with SHA-256 + MinHash duplicate check, reports, admin Shared slides; 81 e2e checks + unit tests pass; status In test |
| 2026-12-22T22:21:29Z | Developer | Merged academic calendar branch | Resolved admin section and DEPLOYMENT.md overlaps; 525 tests and build pass |

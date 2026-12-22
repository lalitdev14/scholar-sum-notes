# REQ-2026-12-22-shared-class-slides-with-duplicate-check: Shared class slides with duplicate check

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-shared-class-slides-with-duplicate-check            |
| Status       | In build          |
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
| 2026-12-22T17:53:29Z | Requirement analyst | Requirement created | Shared class slides with duplicate check |
| 2026-12-22T17:54:03Z | Requirement analyst | Requirement written | 12 acceptance criteria |
| 2026-12-22T17:54:03Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

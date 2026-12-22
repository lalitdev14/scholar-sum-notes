# REQ-2026-12-22-admin-class-roster-and-duplicate-cleanup: Admin class roster and duplicate cleanup

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-admin-class-roster-and-duplicate-cleanup            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-22          |
| Branch       | `claude/admin-class-roster` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> add a option for admin to see the class and student in that class, if any class is duplicate and dont have student can be dropped by admin

## 2. Problem / goal

Admin → Classes lists every class with a student count and can filter to empty classes and
delete them (soft delete, restorable from Deleted classes). Admins cannot see **who** is in a
class, and nothing points out **duplicate** classes (the same course created more than once, for
example "CS-101 Fundamental Algorithms" and "cs101 fundamental algorithm"). Duplicates with no
students clutter the catalogue and confuse students choosing a class.

## 3. Scope

In scope:
- A class roster view in Admin → Classes: open a class to see its enrolled students.
- Duplicate detection across the classes in the admin's scope, with a "Duplicates" filter.
- Dropping duplicate classes that have no students (single and bulk), using the existing
  soft-delete + restore flow.

Out of scope:
- Merging classes or moving students/notes between classes.
- Deleting classes that still have students through the duplicate flow (the existing delete
  stays as it is).
- Removing individual students from a class.

## 4. User stories

- As an admin, I want to open a class and see the students enrolled in it.
- As an admin, I want to see which classes look like duplicates of each other.
- As an admin, I want to drop duplicate classes that have no students, safely and with undo.

## 5. Acceptance criteria

- **AC-1 Roster.** Each class row has a "Students (N)" button. It opens a panel (dialog on
  desktop, sheet on phones) listing enrolled students: name, email, university, date joined the
  class, and whether they have notes in that class (count). Sorted by name, searchable, paged or
  virtualised for large classes. Empty classes show "No students enrolled".
- **AC-2 Scope and privacy.** The roster is loaded by an admin-gated server function (existing
  `assertAdmin`/`adminScope`): super admins see every class; university admins only classes in
  their scope. Students' note contents are never returned, only counts. Browsers get no new
  direct table access.
- **AC-3 Duplicate detection.** Classes are grouped as duplicates when, within the same
  university and term (term ignored when either is blank), their normalised course code matches
  (case, spaces, dashes and dots ignored, e.g. "CS-101" = "cs 101" = "CS101"), or, when codes are
  missing or differ only by section suffix, their normalised titles match (case, punctuation,
  extra spaces and a trailing plural "s" ignored). The logic is a pure, unit-tested function.
- **AC-4 Duplicates view.** A "Duplicates" filter (next to All / With students / Empty) shows
  duplicate groups together, each row with code, title, professor, term, university, students,
  notes, created date, and a "Duplicate of …" hint. A summary line says e.g. "4 duplicate groups,
  6 empty duplicates can be dropped".
- **AC-5 Drop empty duplicates.** In each group, classes with **0 students** get a "Drop" action;
  a group bulk action "Drop empty duplicates" and a top-level "Drop all empty duplicates" drop
  every 0-student class in the groups, but never the last class in a group (if all copies are
  empty, the oldest one, or the one with the most notes/slides, is kept and labelled "Keep").
  Classes with students show "Has students – can't drop here".
- **AC-6 Safety.** Dropping uses the existing soft delete (restorable in Deleted classes, with an
  Undo toast), requires step-up like the existing delete, re-checks on the server that each class
  still has 0 students and is still a duplicate at the moment of dropping (refuses and reports
  any that changed), and writes audit rows (`class.drop_duplicate`).
- **AC-7** Confirmation dialog lists the classes to be dropped and the one kept per group.
- **AC-8** Works at 390 and 1280 px, light and dark, no horizontal scroll; typecheck, tests and
  build pass. No migration unless strictly needed (prefer none).

## 6. Design / technical notes

- **No migration.** Uses existing `classes` (soft delete via `deleted_at`/`deleted_by`),
  `enrollments`, `notes` (only `class_id`/`user_id` columns read), `lecture_slides`, `profiles`,
  `universities`, `admin_audit_log`, and `auth.admin` for emails. No new env vars.
- New pure module `src/lib/class-duplicates.ts` (+ `class-duplicates.test.ts`).
- New server functions `src/lib/admin-classes.functions.ts`: `getClassRoster`,
  `getClassDuplicates`, `dropDuplicateClasses` (all behind the admin gate; drop needs step-up).
- New UI `src/components/admin/ClassRosterPanel.tsx`, `ClassDuplicatesView.tsx`; changed
  `src/components/admin/AdminClassesSection.tsx`.
- University is compared strictly: an unassigned class (no university) is only a duplicate of
  other unassigned classes, never of a university's class.
- Risk: the roster of a very large class reads the user list (1000 per page) for emails; small
  classes look up each student.

## 7. Build summary (developer)

Built by the Developer agent on `claude/admin-class-roster` (from `preprod`).

- **AC-1 Roster.** Every class row in Admin → Classes has a "Students (N)" button that opens
  `ClassRosterPanel`: a dialog on desktop, a bottom sheet below 768 px. Lists name, email,
  university, date joined the class and a notes-count badge, sorted by name (then email),
  searchable (name/email/university), paged 50 at a time with "Show more". Empty classes show
  "No students enrolled". The roster also opens from the students count in the Duplicates view.
- **AC-2 Scope and privacy.** `getClassRoster` goes through `adminScope` (role, aal, session
  age). University admins get only classes of their university or unassigned ones (others are
  refused with "This class belongs to another university."), and only their own university's
  students; others are counted ("N students from other universities … not shown"). Notes are
  read with `select("user_id")` only, so no content or summary leaves the server. No new browser
  table access; everything goes through server functions using the service role.
- **AC-3 Detection.** `findDuplicateGroups` in `src/lib/class-duplicates.ts`: same university
  (unassigned = its own bucket) and term (lower-cased, blank on either side matches), then
  normalised code match (case, spaces, dashes, dots, underscores, slashes ignored) or, when a code
  is missing (blank/"N/A"/"TBD"/"none") or the codes share a base course code (section suffix
  stripped: "CS101-002" → "cs101"), a normalised title match (case, punctuation, accents, extra
  spaces, "&"="and", trailing plural "s" ignored). Groups are connected components (union-find,
  bucketed so 4000 classes take a few ms). 36 unit tests.
- **AC-4 Duplicates view.** New filter options: All classes, With students, Empty (no students),
  Duplicates (plus the existing Added by students, No notes yet). Duplicates shows each group
  together with code, title, professor, term, university, students, notes, slides, created date
  and a "Duplicate of …" hint, plus a summary line ("4 duplicate groups, 6 empty duplicates can be
  dropped") from `duplicateSummary`. Search filters groups.
- **AC-5 Drop.** 0-student copies get "Drop"; each group has "Drop empty duplicates (k)" and the
  summary has "Drop all empty duplicates (n)". When a group has a copy with students, every empty
  copy can go; when all copies are empty, `chooseKeeper` keeps the one with most notes + slides,
  then the oldest (then smallest id), labelled "Keep" and never offered. Classes with students
  show "Has students – can't drop here".
- **AC-6 Safety.** `dropDuplicateClasses` requires step-up (`{ stepUp: true }`, same as delete;
  the client uses `useStepUp`), recomputes the groups from current data and uses
  `planDuplicateDrop` to refuse classes that are gone, no longer duplicates, now have students
  or are the kept copy. Allowed ones are soft-deleted (`deleted_at`/`deleted_by`, so they appear in
  Recently deleted and restore as before); a post-update re-check puts back any class a student
  joined meanwhile. Refusals come back with reasons and are shown in a warning toast. One audit
  row `class.drop_duplicate` per dropped class (target "code subject", details: kept copy, group,
  notes, slides). Success toast has Undo (calls `restoreClasses`).
- **AC-7 Confirmation.** Dialog lists, per group, the classes to drop and the classes kept
  (with student counts), then "Drop N classes".
- **AC-8.** Checked at 390 and 1280 px in light and dark (classes list, roster, duplicates,
  confirmation): no horizontal scroll. `bun run typecheck`, `bun test src` (635 pass),
  `bun run build`, prettier and eslint on changed files pass. No migration.

Developer test run: Playwright against the built app with a mock Supabase (browser URL
`https://lectureloop-e2e-mock.supabase.co` intercepted, server `SUPABASE_URL` on localhost, all
other hosts blocked): 75 checks pass, covering roster contents/search/empty/paging, university
admin scope (and a tampered request refused), filters, summary and hints, Keep labels, drop
single (with step-up and audit row) and Undo, drop group and restore from Recently deleted, a
refusal when a student enrolled after the page loaded, a student enrolling during the drop, drop
all, and layout. Screenshots: `evidence/dev-*.png`.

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
| 2026-12-22T22:51:58Z | Requirement analyst | Requirement created | Admin class roster and duplicate cleanup |
| 2026-12-22T22:52:17Z | Requirement analyst | Requirement written | 8 ACs |
| 2026-12-22T22:52:17Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
| 2026-12-22T23:09:46Z | Developer | Build complete | Roster + duplicate detection/drop in Admin > Classes (AC-1..AC-8); no migration; typecheck, 635 unit tests, build, lint pass; e2e on mock Supabase 75/75; evidence/dev-*.png |

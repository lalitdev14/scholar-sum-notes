# REQ-2026-12-22-admin-class-roster-and-duplicate-cleanup: Admin class roster and duplicate cleanup

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-admin-class-roster-and-duplicate-cleanup            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-22          |
| Branch       | `claude/admin-class-roster-and-duplicate-cleanup` |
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
| 2026-12-22T22:51:58Z | Requirement analyst | Requirement created | Admin class roster and duplicate cleanup |
| 2026-12-22T22:52:17Z | Requirement analyst | Requirement written | 8 ACs |
| 2026-12-22T22:52:17Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

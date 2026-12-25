# REQ-2026-12-24-class-greetings-follow-the-calendar: Class greetings follow the calendar

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-24-class-greetings-follow-the-calendar            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-24          |
| Branch       | `claude/greeting-follows-calendar` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> sync the class specific greetings with calender, its still showing database class greeting

## 2. Problem / goal

The line under the Home greeting still named classes that had finished, because classes without saved times were not checked against the university calendar.

## 3. Scope

**In scope:** which classes and days the line may mention.

**Out of scope:** the greeting itself, the Next lecture card, reminders.

## 4. User stories

- As a student, I want the line to match the university calendar, so it never talks about a class that is over.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | A finished class, or one marked done, is never named, with or without saved times |
| AC-2 | In finals week the lines are about finals |
| AC-3 | Between semesters the lines are about the break and the next term's first day |
| AC-4 | On a university day off the line can name it, and no class is said to meet |
| AC-5 | Substitution days follow the substituted weekday |

## 6. Design / technical notes

`classPhase` in `academic-calendar.ts`: upcoming, running, finals or over. Without saved times, the day the class was added decides its term. No database change.

## 7. Build summary (developer)

See the pull request.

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
| 2026-12-24T16:58:13Z | Requirement analyst | Requirement created | Class greetings follow the calendar |
| 2026-12-24T17:00:14Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

# REQ-2026-12-24-tidier-lower-half-of-home: Tidier lower half of Home

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-24-tidier-lower-half-of-home            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-24          |
| Branch       | `claude/tidier-home` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> optimize this space and why we have a add new note down here ?

## 2. Problem / goal

The lower half of Home was loose and repeated itself: New note only opened an existing class, and the reminders card had two ways to turn reminders on.

## 3. Scope

**In scope:** the part of Home from Next lecture down to How it works.

**Out of scope:** the lecture card itself, How it works, when reminders are sent.

## 4. User stories

- As a student, I want the rest of Home at a glance, without buttons that do the same thing.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | There is no New note button on Home |
| AC-2 | Reminders are one row with one button; when on, it offers a test and Turn off |
| AC-3 | A student with reminders on another device can turn them off on all devices |
| AC-4 | My subjects and Dashboard are two matching tiles, side by side from tablet width |
| AC-5 | Nothing is too wide from 320 px up |

## 6. Design / technical notes

The account-wide reminder setting stays; "Turn off on all devices" sets it and turning reminders on clears it. No database change.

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
| 2026-12-24T09:48:10Z | Requirement analyst | Requirement created | Tidier lower half of Home |
| 2026-12-24T09:51:15Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

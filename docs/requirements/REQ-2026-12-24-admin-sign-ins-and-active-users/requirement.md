# REQ-2026-12-24-admin-sign-ins-and-active-users: Admin sign-ins and active users

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-24-admin-sign-ins-and-active-users            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-24          |
| Branch       | `claude/admin-sign-ins` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> show the daily login details to admin, how many active users are there, when they last sign in

## 2. Problem / goal

Admins cannot see how many people use LectureLoop each day. The last sign-in alone misleads, because students stay signed in for weeks.

## 3. Scope

**In scope:** an admin page with totals, a day-by-day table and each account's last sign-in and last activity; recording first and last use per day.

**Out of scope:** which pages people open, IP addresses, devices, history from before this is live.

## 4. User stories

- As an admin, I want to see how many people were active each day, who they were, and when each account last signed in.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Admin → Sign-ins shows active now, today, in 7 and 30 days, and signed in today |
| AC-2 | Every account shows its last sign-in and last activity, in New York time |
| AC-3 | Choosing a day shows who was active, first and last use, and the sign-in time |
| AC-4 | University admins only see their own university's accounts; students see nothing |
| AC-5 | Before the SQL has run, sign-ins still show and the page names the file |
| AC-6 | Recording never slows or breaks the app, and the privacy policy mentions it |

## 6. Design / technical notes

One row per person per New York day in `user_activity_days`, written only by `record_activity()` (at most every 5 minutes), kept 30 days, read only by the admin server.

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
| 2026-12-24T17:16:48Z | Requirement analyst | Requirement created | Admin sign-ins and active users |
| 2026-12-24T17:22:02Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |
| 2026-12-25T07:51:11Z | Product owner | Bug reported | i cant see myself active |
| 2026-12-25T07:51:11Z | Developer | Fixed | The viewer's visit is saved before the list is read; failed saves retry after 15 seconds and are shown on the page |

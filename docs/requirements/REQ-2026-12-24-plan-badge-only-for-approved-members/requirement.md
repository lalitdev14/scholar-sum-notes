# REQ-2026-12-24-plan-badge-only-for-approved-members: Plan badge only for approved members

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-24-plan-badge-only-for-approved-members            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-24          |
| Branch       | `claude/badge-approved-only` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> pro plan label is not working properly: test account showed a Pro Plus label without admin approval and the super user account got the Pro badge. Only approved users should get the Pro and Pro Plus badge

## 2. Problem / goal

The badge followed who has Pro features, so accounts on the free week and all admins had it. After switching accounts in one browser, an open tab could also keep the previous account's plan.

## 3. Scope

**In scope:** the badge beside the logo; clearing the previous account's data in a tab when another account signs in.

**Out of scope:** what the trial and admins can use (unchanged).

## 4. User stories

- As the owner, I want only members an admin approved to have the badge.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Pro and PRO+ badges show only for accounts an admin gave that plan |
| AC-2 | A waiting request, the free week and an admin without a plan show Beta |
| AC-3 | An approval or its removal shows on the next page load |
| AC-4 | Another account signing in on the same device never sees the previous one's badge |

## 6. Design / technical notes

`useApprovedTier()` reads the account's own `user_plans` row, which only the server writes, and is kept per account. No database change.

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
| 2026-12-24T09:38:44Z | Requirement analyst | Requirement created | Plan badge only for approved members |
| 2026-12-24T09:42:14Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

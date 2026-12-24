# REQ-2026-12-24-pro-label-in-the-header: Pro label in the header

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-24-pro-label-in-the-header            |
| Status       | PR raised |
| Requested by | Product owner     |
| Created      | 2026-12-24          |
| Branch       | `claude/pro-label` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> give a pro label to anyone who is on pro or pro plus, on lectureloop; and remove beta for them

Follow-ups: "make pro plus golden", "sparkling golden", "take the 3rd one and increase the + size" (the 3rd one: "PRO+").

## 2. Problem / goal

Members can't see that they are on Pro. Show their plan beside the logo instead of Beta.

## 3. Scope

**In scope:** the header and phone menu on every signed-in page.
**Out of scope:** the admin portal's own header, signed-out pages.

## 4. User stories

- As a member, I want to see my plan by the logo, so that I know it is active.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Pro members, trial accounts and admins see "Pro"; Pro Plus members see "Pro+" with a large plus; none of them sees Beta, not even while the page loads. |
| AC-2 | Free students and signed-out visitors still see Beta. |
| AC-3 | Pro Plus is sparkling gold: it sparkles when a page opens and on hover, then rests. It stays still for people who ask for reduced motion. |
| AC-4 | It fits from 1440 to 320 px without covering anything. Screen readers hear the full plan name. |

## 6. Design / technical notes

`src/components/PlanTag.tsx`, used by `AuthenticatedHeader.tsx`; gold in `src/styles.css`. No SQL.

## 7. Build summary (developer)

Checked with made-up data in Chromium: 152 label checks pass and 1 fails (a Free student's class
page is 25 px too wide at 320 px; the version before this change does the same). The Study (106),
trial (61) and Pro Plus (81) suites passed on the build before the gold styling.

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
| 2026-12-24T08:01:50Z | Requirement analyst | Requirement created | Pro label in the header |
| 2026-12-24T08:08:43Z | Requirement analyst | Requirement written | Includes the gold and sparkle follow-ups |
| 2026-12-24T08:08:43Z | Developer | Built and tested by the main session | No separate developer agent: small header change |
| 2026-12-24T08:08:43Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

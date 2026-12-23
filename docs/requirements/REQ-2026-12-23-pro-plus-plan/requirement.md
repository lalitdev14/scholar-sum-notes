# REQ-2026-12-23-pro-plus-plan: Pro Plus plan

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-pro-plus-plan            |
| Status       | Ready for build |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/pro-plus-plan` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> add a third tier in pro plan of 9.99

## 2. Problem / goal

There are two plans, Free and Pro ($4.99). Students who use the tutor and Study mode heavily have
nothing above Pro. Add a third plan, **Pro Plus, $9.99 per month**. The product owner chose the name
and what it includes ("Tutor and Study only").

## 3. Scope

| Limit | Free | Pro | Pro Plus |
| ----- | ---- | --- | -------- |
| AI summaries | 3 a week | 20 a day | 20 a day (same as Pro) |
| Tutor messages | 20 a day | 200 a day | 600 a day |
| Tutor AI allowance (tokens) | 40,000 a day | 300,000 a day | 900,000 a day |
| AI card sets or practice tests | 3 cards a day | 10 a day | 30 a day |
| Handwriting, transcription, everything else | unchanged | unchanged | same as Pro |

**In scope:** Plans page, Profile, asking for the plan, admin approval and plan changes, the tutor and
Study limits with their admin settings, one SQL file, the plan features sheet.

**Out of scope:** online payment, a different AI model, any change to what Free, Pro or the trial get.

## 4. User stories

- As a student, I want a higher plan, so that heavy tutor and Study days don't hit the Pro limit.
- As an admin, I want to see which plan a student asked for and give, change or remove it.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | The Plans page shows three cards: Free, Pro $4.99 and Pro Plus $9.99 per month. They fit at 1440, 1024, 820 and 390 px without sideways scroll. Every other place that names plans or prices agrees. |
| AC-2 | The Pro Plus card says it includes everything in Pro, and lists its tutor and Study limits from the current settings. Lines for the tutor or Study are hidden while that feature is off, as today. It doesn't promise more summaries, handwriting or transcription. |
| AC-3 | A signed-in Free, trial or Pro student can ask for Pro Plus; a Free or trial student can still ask for Pro. One request can wait at a time, and the page shows which plan it is for. A student already on a plan sees that. |
| AC-4 | The trial still gives Pro, not Pro Plus. Admins' own access doesn't get worse. |
| AC-5 | Admin: each request says which plan it is for, and approving gives that plan. Members are listed with their plan, and an admin can move a member between Pro and Pro Plus or to Free. Declining a Pro student's Pro Plus request leaves them on Pro. Every change is in the audit log. The existing step-up and university scope rules still apply. |
| AC-6 | Tutor: Pro Plus gets 600 messages and 900,000 tokens a day by default, enforced on the server, and editable in the tutor's admin settings beside Free and Pro. Environment overrides follow the existing pattern. |
| AC-7 | Study: Pro Plus gets 30 AI uses a day by default, enforced in the database, editable in Admin - Study mode. |
| AC-8 | Everywhere else Pro Plus counts as Pro: summaries, and every "is this Pro" check. |
| AC-9 | Students can't give themselves a plan or change limits: not through the table, a request, or a function call. |
| AC-10 | **Pre-prod and live share the database, and the live code doesn't know Pro Plus.** After the SQL runs and before the release, the live code must keep working: a Pro Plus student is at least Pro there and never Free, admin approve, decline and remove still work, and settings still save. Prove it against the code on `origin/main`. |
| AC-11 | Before the SQL runs, the new code works as today: no errors, Pro still works, and admins see which file to run. Asking for Pro Plus isn't offered until then. |
| AC-12 | The SQL can be run twice, changes no existing student's plan and no saved setting, and ends with a read-only check whose rows are all ok = true. |
| AC-13 | `docs/plans/LectureLoop-plan-features.xlsx` has a Pro Plus column on every feature and a change log row. |

## 6. Design / technical notes

`plan_info()` decides the plan. One new migration, dated after the existing ones, that replaces the
functions it needs. Site-wide daily limits stay as they are.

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
| 2026-12-23T22:06:04Z | Requirement analyst | Requirement created | Pro Plus plan |
| 2026-12-23T22:06:04Z | Requirement analyst | Requirement written | Product owner chose: name Pro Plus, 3x tutor and Study limits only |

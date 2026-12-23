# REQ-2026-12-23-pro-plus-plan: Pro Plus plan

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-pro-plus-plan            |
| Status       | PR raised |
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

SQL to run: `supabase/migrations/20261223200000_pro_plus.sql` (DEPLOYMENT.md section 3l).

A Pro Plus student is still `plan = 'pro'` in `user_plans`, with `tier = 'pro_plus'` next to it. Code
that only reads `plan`, including the live site, treats them as Pro.

| AC | How it is met |
| -- | ------------- |
| AC-1 | `PlanCards.tsx` shows three cards on Plans: one row from 768 px, one column below. Names and prices come from `plan-constants.ts`. Home page questions, Privacy, Terms and Profile say the same. The "Upgrade to Pro" dialog on the class page still shows Free and Pro only, because Pro Plus gives no more summaries. |
| AC-2 | The Pro Plus card lists "Everything in Pro" and the tutor and Study limits from the current settings. A line is hidden when its feature is off. |
| AC-3 | `JoinPlan.tsx` asks for either plan; the page says which plan a waiting request is for. The database allows one waiting request per student. |
| AC-4 | A trial is Pro without the Pro Plus mark. Admins keep the limits they had. |
| AC-5 | Admin → Pro plans shows the plan on each request and member, and moves members between Free, Pro and Pro Plus. Each change is in the audit log. Password check and university scope are unchanged. |
| AC-6 | 600 messages and 900,000 tokens a day, checked on the server, editable in Admin → Concept tutor or with two environment variables. |
| AC-7 | 30 a day, enforced in the database (`study_access`), editable in Admin → Study mode. |
| AC-8 | `MyPlan.plan` stays "pro" for Pro Plus, so every other Pro check is unchanged. |
| AC-9 | Students cannot write `user_plans` or change a request. A request can only name Pro or Pro Plus. |
| AC-10 | Old code keeps reading `plan`. A trigger clears the mark when someone moves to Free. Live settings saves leave the new limits alone. |
| AC-11 | Before the SQL, Plans says "Pro Plus is coming soon" and Admin names the file. Everything else works as before. |
| AC-12 | The file can be run twice, changes no plan or setting, and ends with 10 checks. |
| AC-13 | The plan sheet has a Pro Plus column for every feature and new change log lines. |

Good to know:

- Approving a Pro Plus request on the live site, before this is released there, gives Pro only.
  Approve those on pre-prod until then.
- Pro Plus never gets less than Pro, even if an admin sets its limit lower.

Developer checks used made-up data, a local PostgreSQL 16 and a mock of Supabase and the AI. The real
Supabase project was not used. Screenshots starting with `dev-` in `evidence/` are from these checks.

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
| 2026-12-23T22:10:37Z | Developer | Build started | Read the requirement, the plan SQL and what origin/main reads and writes |
| 2026-12-23T22:25:09Z | Developer | Build finished | SQL file, app, admin, DEPLOYMENT.md and plan sheet for AC-1 to AC-13 |
| 2026-12-23T22:25:09Z | Developer | Developer checks | Typecheck and build pass, lint 0 errors, 863 unit tests, 171 SQL checks, 256 browser checks incl. the live code after the SQL; made-up data only |
| 2026-12-23T22:29:15Z | Main session | Reviewed and rechecked | Read the SQL and server code; reran 172 SQL, 81 Pro Plus, 11 live-build, 106 Study and 61 trial checks: 0 failures. Plan sheet statuses updated after release 144 |
| 2026-12-23T22:29:15Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

# REQ-2026-12-23-free-card-limit-pro-trial-and-plan-sheet: Free card limit, Pro trial and plan sheet

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-free-card-limit-pro-trial-and-plan-sheet            |
| Status       | PR raised |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/pro-trial-free-cards` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> for free tier only 3 card a day and new user get free pro for a week; keep a track of all the features that a user is getting, pro and free tier in a separate sheet

The owner then chose, from the options offered: **"3 AI cards a day"** (3 AI-made flashcards in
total a day; practice tests with AI are Pro only) and **"New sign-ups only"** for the Pro week.

## 2. Problem / goal

Free students would get 3 AI generations a day in Study mode, each up to 20 cards or a test. The
owner wants a smaller Free allowance and a reason to join Pro, and wants new students to feel what
Pro offers. The owner also needs one sheet that shows what each plan includes.

## 3. Scope

**In scope:** Free daily limit counted in AI-made cards; practice tests Pro only; a 7-day Pro trial
for new accounts; the texts and admin settings that go with them; a plan features sheet.

**Out of scope:** payments; a trial for existing students; changing any other limit.

## 4. User stories

- As a Free student, I can make 3 cards a day with AI and as many as I like by hand.
- As a new student, I get Pro for my first 7 days, see how long is left, and then move to Free
  without losing anything.
- As the owner, I can see and change the Free card limit, and see each plan's features in a sheet.

## 5. Acceptance criteria

| ID | Criterion |
| --- | --- |
| AC-1 | A Free student gets at most 3 AI-made cards per UTC day (default 3), counted in cards, not presses. The AI is asked for no more than the number left, and never more than that are returned. |
| AC-2 | The cards are reserved in the database before the AI call, atomically: parallel requests can never pass the limit. Cards the AI didn't deliver are given back. A failed call is given back under the existing rule (at most 3 give-backs a day), so failures can't be used for endless AI calls. |
| AC-3 | Practice tests with AI are Pro only, enforced on the server and in the database, not only in the page. Free students see the option with a short explanation and a link to Plans. Cards a student already has, reviewing and hand-made cards are unaffected and unlimited. |
| AC-4 | Pro and admins keep today's behaviour: 10 generations a day for Pro, 50 for admins, up to 20 cards each. The site-wide daily limit still counts every AI call. |
| AC-5 | The Study page says how many AI cards are left today for Free, and at the limit says when it resets and that Pro gives more. |
| AC-6 | Admin > Study mode: the Free setting is "AI cards a day" (0 to 100; 0 means AI cards are Pro only). Existing password confirmation, audit log and defaults rules apply. A saved Free value from before keeps its number. |
| AC-7 | Every account created after the migration is run has Pro for 7 days (168 hours) from creation. Accounts created before it never get a trial. The end is worked out from the account's creation time, needs no scheduled job, and can't be changed or repeated from the browser. |
| AC-8 | The trial counts as Pro everywhere: AI summaries, the concept tutor's limits, Study mode, the Plans and Profile pages. There is one database function that decides a person's plan and every check uses it. |
| AC-9 | During the trial the student sees "Pro trial: N days left" on Plans and Profile, and a small dismissible note on the dashboard in the last 2 days. After it they are on Free, with all notes, cards and summaries kept. The student can still ask for Pro during the trial. |
| AC-10 | An admin's choice wins: Pro granted by an admin has no end date; setting a trial account to Free ends its trial. The admin portal's Pro list keeps paid/granted Pro separate from trials and shows how many trials are running. |
| AC-11 | Sign-up itself is untouched: no new trigger on auth.users, and a missing or failing plan check never blocks sign-in or sign-up. |
| AC-12 | One idempotent migration, additive, safe while the current live code is running (that code calls my_plan, consume_summary_quota, study_access and study_charge with their present signatures). It ends with a read-only check that shows ok = true rows. Before it is run, the app works as it does now and an admin sees the right file name. |
| AC-13 | When a database object from another migration is missing, the admin message does not blame the wrong SQL file (this happened with user_plans). |
| AC-14 | Plans page and upgrade dialog list the real limits: summaries, tutor messages, the 7-day trial, and Study mode lines only while Study mode is on for students. Numbers come from the settings or one shared constant, not typed twice. |
| AC-15 | `docs/plans/LectureLoop-plan-features.xlsx` lists every feature and limit for Free, Pro and trial, and CLAUDE.md says to update it whenever a feature or limit changes. (Made by the main session.) |
| AC-16 | 390 and 1280 px, light and dark, keyboard and screen-reader labels. Typecheck, lint, tests and build pass. SQL tested on a throwaway local database, including one where the plans migration was never run first. |

## 6. Design / technical notes

- Trial without a trigger: one settings row holds the start date (set once, when the migration is
  first run; running it again must not move it). In trial = no admin choice in user_plans,
  auth.users.created_at on or after that start, and now() before created_at + 7 days.
- "user_plans" row present = an admin's choice (free or pro). Check this is true of today's writes.
- Effective plan order: admin, admin's choice, trial, free. Mirror it in `planFromUsage` only as far
  as the browser can know; without the migration nobody is on a trial.
- Privileges as in the study migration: security definer, search_path set, no execute for anon or
  authenticated on functions that take a user id.
- Tests use mocks and local databases only.

## 7. Build summary (developer)

New SQL file: `supabase/migrations/20261223150000_pro_trial_free_cards.sql`.

| AC | How it is met |
| --- | --- |
| AC-1, AC-2 | `study_reserve()` takes the cards left (at most 20) under the day's row lock before the AI call; the prompt asks for at most that many and the answer is cut to it. `study_settle()` gives back undelivered cards, and a failed call at most 3 times a day (at most 4 calls for a Free student whose every try fails at the limit of 3). |
| AC-3 | `study_reserve(…, 'test')` answers `pro_only` for Free; the Practice test page explains it and links to Plans. |
| AC-4 | Pro and admins stay on generations (10 / 50); every AI call counts towards the site limit. |
| AC-5 | `AiCardsLeft` on the Study page and on each class's cards. |
| AC-6 | Admin > Study mode: "AI cards a day · Free", 0 to 100. The saved number is not touched. |
| AC-7, AC-8 | `plan_info()` decides the plan (admin, admin's choice, trial, Free); `my_plan()` and `study_access()` ask it, and through them summaries and the tutor. `pro_trial_settings.starts_at` is set on the first run only. |
| AC-9 | `trialLabel()` on Plans and Profile, `TrialNote` on the dashboard, `JoinPro` for asking during the trial. |
| AC-10 | Admin > Pro plans lists running trials apart from Pro members, with their number and "End trial". |
| AC-11 | No trigger; the trial is worked out when a plan is asked for. |
| AC-12 | One transaction, safe to run twice, old functions keep their signatures; 7 check rows at the end. The app falls back to `study_charge` / `study_refund` until it has run. |
| AC-13 | `src/lib/missing-migration.ts` picks the SQL file from the object named in the error. |
| AC-14 | `planFeatures()` with the limits from `getPlanLimits()`; shared constants are checked against the SQL files by unit tests. |
| AC-15 | Sheet in `docs/plans/`, rule in CLAUDE.md. |
| AC-16 | See the browser and SQL logs in `evidence/`. |

Decisions the requirement left open:

- Free cards and Pro generations are counted apart, so a change of plan during a day starts with
  that plan's full limit.
- Suggested cards count when they are made, also if the student doesn't save them.
- Without the plans or study mode file the new SQL file stops, changes nothing and names the file.
- `study_charge` still counts one try for a Free student, because older live code calls it; the new
  app never does once the new file has run.
- An account deleted by an admin and signed up again counts as new and gets a trial.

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
| 2026-12-23T19:22:59Z | Requirement analyst | Requirement created | Free card limit, Pro trial and plan sheet |
| 2026-12-23T19:28:45Z | Requirement analyst | Requirement written | Owner chose 3 AI cards a day (tests Pro only) and a trial for new sign-ups only |
| 2026-12-23T19:57:16Z | Developer | Built | SQL file 20261223150000_pro_trial_free_cards.sql, plan and study mode code, Plans, Profile, dashboard and admin pages, DEPLOYMENT.md section 3k |
| 2026-12-23T19:58:23Z | Developer | Tested | Throwaway Postgres 123 checks, study browser suite 106, new browser suite 61, 852 unit tests: 0 failed. Typecheck and build pass, lint 0 errors. Mock data only |
| 2026-12-23T19:58:23Z | Developer | Handed over | Status set to In test; AC-15 is done by the main session |
| 2026-12-23T20:01:38Z | Requirement analyst | Plan sheet added (AC-15) | docs/plans/LectureLoop-plan-features.xlsx and a CLAUDE.md rule to keep it current |
| 2026-12-23T20:01:38Z | Requirement analyst | Code and SQL reviewed | Reran typecheck, 852 unit tests, build, 123 SQL checks, 106 and 61 browser checks: all pass |
| 2026-12-23T20:01:38Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

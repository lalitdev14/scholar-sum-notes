# REQ-2026-12-01-remove-google-calendar-sync: Remove Google Calendar sync

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-remove-google-calendar-sync            |
| Status       | In PM review      |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/remove-google-calendar` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> i want to revert the changed for connect calender

## 2. Problem / goal

The product owner wants the Google Calendar two-way sync (REQ-2026-11-30-google-calendar-two-way-sync,
PR lalitdev14/scholar-sum-notes#90, merged to preprod, **not released to main**) reverted. Push
reminders (REQ-2026-11-30-class-and-meeting-push-reminders, #91) were built on top of it and must
keep working **for classes**; meeting reminders depended on synced Google events, so they go
away with the sync.

## 3. Scope

**In scope**

- Remove all Google Calendar sync code and UI: Connect/Disconnect/Reconnect/Refresh card and
  "Coming up" Google items, account/mobile menu "Google Calendar" links, `/api/google/calendar/*`
  routes, `google-calendar*.ts`, `crypto.server.ts` (if only used by the sync), hooks from
  `class-sections.ts` / dialog / dashboard into Google, Google-specific toasts, tests, docs
  (DEPLOYMENT.md §3c, `.env.example`) and types for the Google tables.
- Push reminders: classes only. Remove the "Meetings" toggle and meeting reminders, and the
  Google refresh in the reminders tick; update copy ("before each class").
- Keep the home page working as before #90 (Next lecture card, Reminders card, classes).
- Keep the database tables already created (no destructive migration in this change); document
  an optional clean-up SQL the owner may run after deploy to drop the four Google tables and
  the status function.

**Out of scope**

- Changing class reminders, sections, manual times, countdown.

## 4. User stories

- As the product owner, I want the Google Calendar connection removed, so that the app no
  longer asks students for Google Calendar access.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | No "Connect Google Calendar" card, "Coming up" Google items, menu links or Google-related toasts appear anywhere in the app. |
| AC-2 | `/api/google/calendar/callback` and `/api/google/calendar/refresh` no longer exist (404); no server function or client code calls Google Calendar/OAuth. |
| AC-3 | Saving/clearing class times and removing classes work as before and make no Google calls. |
| AC-4 | Push reminders still send 15 and 5 min before classes (unchanged); there is no Meetings toggle or meeting reminder; the tick no longer refreshes Google events; reminder copy mentions classes only. |
| AC-5 | The home page shows the Next lecture card and Reminders card as before, with no empty gap where the Google card was. |
| AC-6 | DEPLOYMENT.md and `.env.example` no longer list Google Calendar setup; an optional clean-up SQL (drop the four Google tables and `my_google_calendar_status()`) is documented, marked "run only after this is deployed". The original migration file stays in history unchanged; nothing destructive runs automatically. |
| AC-7 | Typecheck, unit tests and build pass; no regressions in sections, manual times, countdown, class transition, theme, class reminders. |

## 6. Design / technical notes

- Prefer reverting #90's code (`git revert -m 1 d856d6a` as a starting point) and then
  re-adapting the push-reminders code that depended on it (`src/lib/reminders*.ts`,
  `RemindersCard.tsx`, the tick route, DEPLOYMENT §3d), rather than hand-deleting. Keep #90's
  requirement folder as history, with Status set to "Reverted".
- `TOKEN_ENCRYPTION_KEY` and `GOOGLE_OAUTH_*` env vars become unused (owner may remove them).

## 7. Build summary (developer)

Commit `0328005` on `claude/remove-google-calendar`: `git revert -m 1 d856d6a` (#90), conflicts
resolved against #91, then push reminders re-adapted to classes only.

**Removed:** `GoogleCalendarCard.tsx` ("Coming up" card and its toasts), account-menu and mobile
"Google Calendar" links (the "Reminders" links stay), `src/routes/api/google/calendar/callback.ts`
and `refresh.ts` (and their routeTree entries), `google-calendar.ts`, `google-calendar.server.ts`,
`google-calendar.functions.ts`, `crypto.server.ts` and their tests, the Google hooks added by #90
to `class-sections.ts`, `SectionPicker.tsx`, `SemesterSubjectsDialog.tsx` and `dashboard.tsx`
(restored to their pre-#90 code), and the four Google tables + `my_google_calendar_status` from
`types.ts`.

**Push reminders (classes only):** `reminders.ts` drops `ReminderEvent`, meeting reminders and
`meetingReminderText`; `ReminderSettings` is `{ classes }`. `reminders.server.ts` no longer reads
`calendar_events` or refreshes Google in the tick, and reads/writes only `reminder_settings.classes`
(the `meetings` column stays in the DB, unused). The tick route drops the `refreshGoogle` test
flag; its constant-time secret check (`safeEqual`) moved from `crypto.server.ts` to
`push.server.ts`. `RemindersCard` has only the Classes toggle and says "before each class".

**Kept:** `supabase/migrations/20261130120000_google_calendar.sql` unchanged; #90's requirement
folder (Status "Reverted"); all Google tables in the DB.

| AC   | How it is met |
| ---- | ------------- |
| AC-1 | Card, menu links and Google toasts deleted; no "Google Calendar" text left in `src/components` / routes. |
| AC-2 | Route files and routeTree entries removed (build regenerates the same tree); no Google Calendar/OAuth client or server code; `.output/` has no `googleapis.com/calendar`, `google/calendar` or `calendar.app.created`. |
| AC-3 | `class-sections.ts`, `SectionPicker`, `SemesterSubjectsDialog`, `dashboard` back to pre-#90 code (no Google calls). |
| AC-4 | 15/5-min class logic unchanged; Meetings toggle, meeting reminders and tick Google refresh removed; copy classes-only. |
| AC-5 | `WelcomeHome` renders Next lecture card then Reminders card; the Google card slot is gone (no placeholder). |
| AC-6 | `.env.example` Google block removed; DEPLOYMENT.md env table and §3c rewritten as "removed" with optional clean-up SQL marked "run only after this change is deployed to both preprod and production"; §3d updated. Migration file unchanged; no new migration. |
| AC-7 | `bun run typecheck` OK; `bun test src` 132 pass / 0 fail (reminder tests updated; new `safeEqual` and classes-only test-payload tests); `bun run build` OK; prettier clean on changed code files (DEPLOYMENT.md and types.ts were already not prettier-formatted on preprod). |

**Tester notes:** with `REMINDERS_TEST_MODE=1` the tick takes `{"now":"..."}` only. Existing
`reminder_settings` rows with `meetings=false` have no effect. `/api/google/calendar/*` should
now return the app's 404 page. Test data only; pre-prod shares the live DB, so don't run the
clean-up SQL.

## 8. Test summary (tester)

| Total | Pass | Fail | Blocked | Evidence             |
| ----- | ---- | ---- | ------- | -------------------- |
| 14    | 14   | 0    | 0       | `test-evidence.xlsx` |

Run on 2026-12-01 against a local production build of `claude/remove-google-calendar` @ 46b1be8
(code commit 0328005), built with a mock `VITE_SUPABASE_URL`, served on localhost:8104 with
`REMINDERS_TEST_MODE=1`. Mocks only, never the live Supabase: in-memory Supabase auth/REST mock,
mock push service (real Web Push encryption, payloads decrypted), and `GOOGLE_*_BASE_URL` pointed
at a recording mock Google server. A server-side preload logged and blocked every outbound request
to `*.google.com` / `*.googleapis.com`, and the browser recorded and aborted the same hosts.

- **Google calls:** zero Calendar/OAuth requests in every case, from the browser, the server or the
  mock Google server. The only browser request to a Google host was the existing web-font
  stylesheet (`fonts.googleapis.com`), which is not part of the Calendar sync.
- **AC-1/AC-5 (TC-01–04):** no "Google", "Calendar" or "Coming up" text, no Google menu items and
  no Google toasts on home, class page, class times dialog, dashboard, notes or feedback. Checked
  at 1440 px light and 390 px dark. Next lecture → Reminders gap is 40 px, the same as Reminders →
  dashboard link, with nothing in between. No horizontal scroll at 390 px.
- **AC-2 (TC-05):** GET/POST `/api/google/calendar/callback` and `/refresh` return 404 (the app's
  404 page) signed out and signed in. No redirects and no 5xx.
- **AC-3 (TC-06/07):** saving manual times, clearing times and removing a class work, with the
  normal toasts, and the changes persist after reload. No Google calls.
- **AC-4 (TC-08–10):** pushes are sent at T-15 and T-5 only, with no duplicates. A 52-tick sweep
  with leftover `calendar_events`/`google_calendar_connections` rows sent 2 class pushes, 0
  meeting pushes and made no Google calls; the tick never reads the Google tables. The card shows
  only the Classes toggle and the copy says "before each class".
- **AC-6 (TC-11/12):** `.env.example` and the DEPLOYMENT.md env table have no Google Calendar
  variables. §3c is now "(removed)", with clean-up SQL (4 tables + `my_google_calendar_status()`)
  marked "Run only after this change is deployed to both preprod and production". The migration
  file is byte-identical to preprod and no destructive migration was added. #90's folder has
  Status "Reverted".
- **AC-7 (TC-13/14):** typecheck passes, 132/132 unit tests pass and the build passes. `src/` and
  `.output/` contain no Calendar/OAuth endpoints; the remaining Google URLs are fonts, FCM push and
  the Gemini AI option. Regression checks pass: section pick, manual override, countdown, card →
  class page view transition, theme persistence, and 390 px. No console errors.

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
| 2026-12-01T04:26:46Z | Requirement analyst | Requirement created | Remove Google Calendar sync |
| 2026-12-01T04:27:16Z | Requirement analyst | Requirement ready for build | 7 ACs; revert #90 (not in main); reminders classes-only; tables kept, optional clean-up SQL |
| 2026-12-01T04:28:07Z | Test master | Test cases written | 14 cases covering AC-1..AC-7 |
| 2026-12-01T04:31:24Z | Developer | Build complete | Reverted #90 (d856d6a); reminders classes-only (no Meetings toggle/meeting reminders/Google refresh); migration + #90 folder kept; clean-up SQL in DEPLOYMENT 3c; typecheck, 132 tests, build pass; commit 0328005 |
| 2026-12-01T04:32:11Z | Product owner | PR requested before test run | Product owner asked for the PR ('generate pr'); tester run in progress, PM review not done |
| 2026-12-01T04:43:12Z | Tester | Tests executed | 14 passed, 0 failed, 0 blocked; local prod build (mocks only: Supabase, push, Google); zero Google Calendar/OAuth calls from browser or server; /api/google/calendar/* 404 |
| 2026-12-01T04:43:12Z | Tester | Evidence generated | 42 screenshots in evidence/, test-results.json, test-evidence.xlsx |

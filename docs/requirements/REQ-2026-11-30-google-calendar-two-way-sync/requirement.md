# REQ-2026-11-30-google-calendar-two-way-sync: Google Calendar two-way sync

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-11-30-google-calendar-two-way-sync            |
| Status       | Reverted |
| Requested by | Product owner     |
| Created      | 2026-11-30          |
| Branch       | `claude/google-calendar-sync` |
| PR           | https://github.com/lalitdev14/scholar-sum-notes/pull/90 |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> add a feature to syn google calender to keep track of meetings and classes (product owner chose: two-way)

## 2. Problem / goal

Students keep their meetings in Google Calendar and their classes in LectureLoop (NYU section
or manual times, table `class_sections`). They want one place to keep track of both. The
product owner chose **two-way sync**: LectureLoop classes are added to the student's Google
Calendar, and the student's Google events (meetings) appear in LectureLoop. Synced meetings
also feed the push reminders (REQ-2026-11-30-class-and-meeting-push-reminders).

## 3. Scope

**In scope**

- "Connect Google Calendar" (and Disconnect) in the signed-in app (e.g. account menu /
  settings and the home "Next lecture" card), using a separate Google OAuth consent for the
  Calendar scope (not the sign-in flow), with offline access (refresh token).
- **Classes → Google:** for each enrolled class with saved times, create/update a weekly
  recurring event in a dedicated "LectureLoop classes" calendar in the student's Google account
  (between term start/end dates, New York time). Changing/clearing times or removing a class
  updates/deletes the event. Disconnecting stops syncing (optionally removes the calendar).
- **Google → LectureLoop:** read the student's primary-calendar events for the next 14 days
  (excluding the LectureLoop calendar), store them, and show them on the home page in a
  "Coming up" list merged with classes (time, title, "Google" badge; class items link to the
  class). The "Next lecture" countdown stays classes-only.
- Background refresh: events refresh on page load (if older than ~5 min) and from a
  server-side job (used by the reminders scheduler) so reminders work when the app is closed.
- Security: refresh tokens stored server-side only, encrypted at rest; RLS so students can only
  see their own events/connection status.

**Out of scope**

- Editing Google events from LectureLoop; other calendars than primary; Outlook/Apple.
- Google app verification itself (product owner task; documented).

## 4. User stories

- As a student, I want my classes to appear in my Google Calendar automatically.
- As a student, I want my meetings from Google to show in LectureLoop next to my classes.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | A signed-in student sees "Connect Google Calendar"; it starts Google's consent screen for calendar access (scopes: calendar.events + calendar.readonly or equivalent minimal set) with offline access, and returns to LectureLoop showing "Google Calendar connected · <email>". Cancelling/denying returns with a clear message and nothing stored. |
| AC-2  | After connecting, a "LectureLoop classes" calendar exists in the student's Google account with one weekly recurring event per class with saved times (title "<Subject> (<Code>)", correct days/times in America/New_York, recurrence limited to term dates when known). |
| AC-3  | Setting, changing or clearing a class's times, or removing the class, creates/updates/deletes its Google event within one sync (on save). |
| AC-4  | The student's primary-calendar events for the next 14 days are fetched and shown on the home page in a "Coming up" list merged with upcoming classes in time order; Google items show a "Google" badge; all-day events are shown as "All day"; cancelled events are not shown; LectureLoop's own class events are not duplicated. |
| AC-5  | Events refresh automatically (on home page load if older than ~5 minutes, and via a server-side refresh function callable by the scheduler with a secret), and a manual "Refresh" exists. |
| AC-6  | "Disconnect" revokes the token with Google, deletes stored tokens and synced events, and asks whether to also delete the "LectureLoop classes" calendar. |
| AC-7  | Refresh tokens are never sent to the browser or logs; they are stored encrypted (AES-GCM with a server env key) in a table only the service role can read. Students can read only their own synced events and connection status (RLS). |
| AC-8  | If the token is revoked/expired or Google errors, the app shows "Reconnect Google Calendar" and keeps working; no crash. |
| AC-9  | Works in light/dark theme and at 390 px; typecheck, unit tests (recurrence rule building from meetings, event merging/sorting, encryption round-trip) and build pass. |
| AC-10 | Setup is documented (DEPLOYMENT.md + .env.example): Google Cloud OAuth client, redirect URIs for prod and pre-prod, Calendar API enabled, consent-screen scope and test users / verification note, env vars. |

## 6. Design / technical notes

- **OAuth:** server functions/routes `/api/google/calendar/connect` (redirect to Google with
  `access_type=offline&prompt=consent`, state bound to the user + CSRF) and
  `/api/google/calendar/callback` (exchange code, store tokens). Env: `GOOGLE_OAUTH_CLIENT_ID`,
  `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` (or derived from request origin
  with an allow-list), `TOKEN_ENCRYPTION_KEY` (32-byte base64). Use plain `fetch` to Google
  REST (no `googleapis` dependency needed). CSP `connect-src`/redirects as needed.
- **Migration** `supabase/migrations/20261130120000_google_calendar.sql` (additive):
  `google_calendar_connections` (user_id PK, google_email, encrypted_refresh_token, scopes,
  lc_calendar_id, status, last_synced_at, created_at, updated_at) — RLS enabled with **no**
  policies for authenticated (service role only); a security-definer RPC or server function
  returns the safe status fields. `calendar_events` (id, user_id, google_event_id, title,
  starts_at timestamptz, ends_at, all_day bool, location, html_link, updated_at; unique
  (user_id, google_event_id)) — RLS select own; writes by service role.
  `class_calendar_events` (user_id, class_id, google_event_id) to map classes → events.
  **Pre-prod shares the live DB: the product owner must run it before merge.**
- Classes → Google uses `class_sections.meetings` ([{day 0=Mon, start, end}] minutes, New York)
  → RRULE `FREQ=WEEKLY;BYDAY=..;UNTIL=..` with `timeZone: America/New_York`.
- Files likely: `src/lib/google-calendar.server.ts`, `src/lib/google-calendar.functions.ts`,
  `src/lib/crypto.server.ts`, routes for connect/callback, `src/components/GoogleCalendarCard.tsx`
  / "Coming up" list in `WelcomeHome.tsx`, hooks into `class-sections.ts` save/delete.
- Push reminders (separate requirement) will read `calendar_events` and `class_sections`.

## 7. Build summary (developer)

**New files**

- `supabase/migrations/20261130120000_google_calendar.sql` — additive: `google_calendar_connections`
  (RLS on, no policies, no grants to `authenticated`: service role only; refresh + access tokens
  encrypted), `calendar_events` (RLS select own; server writes), `class_calendar_events`
  (server only; one row per class time slot), function `my_google_calendar_status()` (safe
  fields only). **Product owner must run it in Supabase before merge.**
- `src/lib/crypto.server.ts` — AES-256-GCM `encryptSecret`/`decryptSecret` (`TOKEN_ENCRYPTION_KEY`),
  HMAC-signed expiring OAuth `state`, constant-time compare.
- `src/lib/google-calendar.ts` — pure, client-safe: meetings → RRULE (`FREQ=WEEKLY;BYDAY=…;UNTIL=…Z`,
  0 = Monday, America/New_York), class event bodies (title "<Subject> (<Code>)"), Google event
  parsing (skips cancelled, LectureLoop's own, working-location), "Coming up" occurrences/merge/sort
  and labels.
- `src/lib/google-calendar.server.ts` — plain `fetch` to Google (token, revoke, Calendar v3) with
  `setGoogleHttpFetch()` and base-URL env overrides for mocks; token refresh/caching, "LectureLoop
  classes" calendar (re)creation, per-class create/update/delete, primary events (14 days,
  paginated), disconnect. Exports for the reminders build: `refreshGoogleEventsForUser(userId,
  { maxAgeMs })`, `refreshStaleConnections({ maxAgeMs, limit })`, `listStoredEvents(userId)`.
- `src/lib/google-calendar.functions.ts` — server functions `getGoogleCalendar({refresh:
  "auto"|"force"|"none"})`, `startGoogleCalendarConnect()`, `syncGoogleClass({classId})`,
  `disconnectGoogleCalendar({deleteCalendar})`.
- `src/routes/api/google/calendar/callback.ts` — OAuth redirect target; verifies signed state +
  HttpOnly CSRF cookie, exchanges code, requires both calendar scopes and a refresh token (else
  revokes and stores nothing), stores encrypted tokens, runs first sync, redirects to
  `/?gcal=connected|denied|scopes|expired|error|unavailable#coming-up`.
- `src/routes/api/google/calendar/refresh.ts` — scheduler endpoint `POST` with
  `Authorization: Bearer <CALENDAR_REFRESH_SECRET or REMINDERS_CRON_SECRET>`.
- `src/components/GoogleCalendarCard.tsx` — home "Coming up" card (connect/connected/reconnect,
  Refresh, Disconnect dialog, merged list).
- Tests: `src/lib/google-calendar.test.ts`, `src/lib/crypto.server.test.ts`,
  `src/lib/google-calendar.server.test.ts`.

**Changed files**: `src/lib/class-sections.ts` (`saveSection`/`deleteSection` call
`syncClassToGoogle`, never throws; `GOOGLE_CALENDAR_KEY`), `SemesterSubjectsDialog.tsx` and
`dashboard.tsx` (class removal → event deleted via `deleteSection`; status re-read),
`WelcomeHome.tsx` (card under "Next lecture", which stays classes-only), `AuthenticatedHeader.tsx`
(account menu + mobile menu "Google Calendar" → `/#coming-up`), `types.ts` (hand-updated),
`DEPLOYMENT.md` (section 3c), `.env.example`. No CSP change needed: the browser never calls Google
(top-level redirect to accounts.google.com only; all API calls are server-side).

**How each AC is met**

| AC | How |
| -- | --- |
| AC-1 | "Connect Google Calendar" (`gcal-connect`) → `startGoogleCalendarConnect` returns Google's consent URL (`access_type=offline&prompt=consent`, scopes `openid email …/calendar.app.created …/calendar.events.readonly`) with signed state bound to the user + CSRF cookie. Callback stores tokens and returns to home showing "Google Calendar connected · <email>" (`gcal-connected`, `gcal-email`) + toast. Deny → `?gcal=denied` toast "access was cancelled or denied. Nothing was saved."; unticked calendar scopes → `?gcal=scopes`, token revoked, nothing stored. |
| AC-2 | On connect (and on every sync), the "LectureLoop classes" calendar is created if missing (timeZone America/New_York) and each class with saved times gets one weekly recurring event per time slot (normally one per class): title "<Subject> (<Code>)", start on first meeting day ≥ term start, `RRULE:FREQ=WEEKLY;BYDAY=…;UNTIL=<last day 23:59:59 NY in UTC>`. |
| AC-3 | `saveSection` / `deleteSection` (used by the section picker save/clear, the subjects form, and both class-removal flows) await `syncGoogleClass` → PUT (update), POST (create, also if deleted in Google) or DELETE (cleared / removed / class deleted). |
| AC-4 | Primary calendar only, `singleEvents=true`, now → +14 days; stored in `calendar_events`; shown merged with class occurrences in time order with day headings; `coming-up-google-badge` "Google"; all-day → "All day"; cancelled skipped; events carrying LectureLoop's marker are skipped (and the LC calendar is never read). Class items link to the class. |
| AC-5 | Home load calls `getGoogleCalendar({refresh:"auto"})` → refresh when `last_synced_at` > 5 min (and every 5 min while open); `gcal-refresh` forces refresh + re-sync of all classes; `POST /api/google/calendar/refresh` with the secret, and `refreshGoogleEventsForUser` / `refreshStaleConnections` for the reminders scheduler. |
| AC-6 | `gcal-disconnect` → dialog (`gcal-disconnect-dialog`) with checkbox `gcal-delete-calendar` ("Also delete the "LectureLoop classes" calendar"); confirm (`gcal-disconnect-confirm`) deletes the calendar if ticked, revokes the token at Google, deletes connection, mappings and synced events (local deletion happens even if Google is unreachable). |
| AC-7 | Tokens only in `*.server.ts`, encrypted AES-256-GCM with random IV; table has no grants/policies for `authenticated`; server functions return only email/status/last-synced; no token/code/header is logged (only error names). `calendar_events` RLS select own; status via server function or `my_google_calendar_status()`. |
| AC-8 | `invalid_grant`, 401 after a forced refresh, or 403 permission errors → status `needs_reconnect`; other Google failures → `error`; both show `gcal-reconnect-banner` with "Reconnect Google Calendar" (`gcal-reconnect`). Section saves/removals never fail because of Google; classes list keeps working. |
| AC-9 | Uses home theme tokens (light/dark); rows wrap at 390 px. `bun run typecheck`, `bun test src` (138 pass, incl. RRULE, merge/sort, crypto round-trip, token refresh with mocked fetch) and `bun run build` pass. |
| AC-10 | DEPLOYMENT.md §3c + `.env.example`: Calendar API, consent screen scopes, test users/verification, OAuth client and the four redirect URIs, env vars, migration, scheduler. |

**Env vars** (server-only): `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`,
`TOKEN_ENCRYPTION_KEY` (`openssl rand -base64 32`), optional `CALENDAR_REFRESH_SECRET` (falls back
to `REMINDERS_CRON_SECRET`), optional `GOOGLE_OAUTH_REDIRECT_URI`, `GOOGLE_OAUTH_ALLOWED_ORIGINS`,
`APP_URL`; test-only overrides `GOOGLE_OAUTH_BASE_URL`, `GOOGLE_ACCOUNTS_BASE_URL`,
`GOOGLE_API_BASE_URL`. `SUPABASE_SERVICE_ROLE_KEY` is required. Without the first three the
Connect button is hidden (`data-gcal-state="unavailable"`) and "Coming up" shows classes only.

**Owner setup**: (1) run the migration in Supabase; (2) Google Cloud: enable Calendar API,
consent screen with the four scopes + test users (publish/verify for everyone), Web OAuth client
with redirect URIs `https://lectureloop.org/api/google/calendar/callback`,
`https://www.lectureloop.org/api/google/calendar/callback`,
`https://lectureloop-preprod.vercel.app/api/google/calendar/callback`,
`http://localhost:8080/api/google/calendar/callback`; (3) add the env vars in Vercel (Production +
Preview) and redeploy.

**Tester notes**: Google isn't reachable from the container: point `GOOGLE_OAUTH_BASE_URL`,
`GOOGLE_ACCOUNTS_BASE_URL` and `GOOGLE_API_BASE_URL` at a local mock (consent at
`/o/oauth2/v2/auth`, token at `/token`, revoke at `/revoke`, Calendar at `/calendar/v3/...`), or use
`setGoogleHttpFetch()` in unit tests. Callback: `GET /api/google/calendar/callback?code&state`
(needs cookie `lc_gcal_state` = state nonce). Test ids: `coming-up-card` (`data-gcal-state`
unavailable/disconnected/connected/reconnect), `gcal-invite`, `gcal-connect`, `gcal-connected`,
`gcal-email`, `gcal-refresh`, `gcal-disconnect`, `gcal-disconnect-dialog`, `gcal-delete-calendar`,
`gcal-disconnect-cancel`, `gcal-disconnect-confirm`, `gcal-reconnect-banner`,
`gcal-reconnect-message`, `gcal-reconnect`, `coming-up-list`, `coming-up-day`, `coming-up-item`
(`data-kind` class/google, `data-all-day`), `coming-up-time`, `coming-up-title`,
`coming-up-google-badge`, `coming-up-empty`, `coming-up-show-all`, `menu-google-calendar`,
`mobile-menu-google-calendar`.

**Fix after test (TC-09, TC-11)**

- TC-09: changed class times now update the existing Google event in place. New pure
  `pairSlots()` in `src/lib/google-calendar.ts` keeps identical slots, pairs the remaining old and
  new slots in time order (PUT on the existing event id with new times/RRULE), and only creates or
  deletes events for the difference in slot count. "Different times on different days → one event
  per slot" is unchanged.
- TC-11: (a) a class change that saved but couldn't update Google now shows a warning toast
  "<Saved …>. Couldn't update Google Calendar — we'll retry" (section picker, subjects form, both
  class-removal flows); `saveSection`/`deleteSection` return `"ok" | "failed" | "not_connected"`.
  (b) Failed class syncs are stored in the new server-only table `class_calendar_pending` (added to
  the same migration `20261130120000_google_calendar.sql`, still unrun; types.ts updated);
  `refreshGoogleEventsForUser` (page load and the scheduler/reminders tick) retries pending
  classes before reading events and skips the "fresh" shortcut while any are pending;
  `refreshStaleConnections` also picks students with pending classes; Refresh/Retry re-syncs all.
  (c) A successful events read no longer hides it: status carries `pendingClassSyncs` and
  `message` "Some classes couldn't sync to Google Calendar." until the retries succeed; the card
  shows "Some classes couldn't sync to Google · Retry" (`gcal-pending-note`, `data-pending`,
  `gcal-pending-retry`). Disconnect also clears pending rows.
- Tests: `pairSlots` cases in `google-calendar.test.ts`; new `google-calendar.sync.test.ts` runs the
  class sync against mocked Google and an in-memory Supabase stand-in (create, in-place time change,
  1→2 slots, clear → delete, failed write stays pending through a read refresh and is retried,
  disconnect clears pending). 149 tests pass; typecheck and build pass.

## 8. Test summary (tester)

| Total | Pass | Fail | Blocked | Evidence             |
| ----- | ---- | ---- | ------- | -------------------- |
| 25    | 25   | 0    | 0       | `test-evidence.xlsx` |

**Re-test after fix 7cbd227 (2026-11-30):** TC-09 and TC-11 (failed in the first run) now pass;
regressions TC-05, TC-06, TC-08, TC-10, TC-16, TC-18 re-run and pass; TC-21 re-run on real
PostgreSQL 16 with the updated migration (new `class_calendar_pending`: permission denied for
authenticated/anon on select/insert/delete, service role only). `bun run typecheck` and
`bun test src` (149 pass) pass; production build rebuilt from 7cbd227. Re-run cases carry
`"retest"` in `test-results.json`; the other 16 results are from the first run (e013340).

- **TC-09:** changing Mon/Wed 9:30 → 11:00–12:15 makes one `PUT …/events/ev1` (same id), no
  insert/delete; the event has the new times and the mapping points at the same id. A days-only
  change is also a PUT.
- **TC-11:** with Google writes returning 500 the save succeeds with the toast "Saved your class
  times for Intro to Psychology. Couldn't update Google Calendar — we'll retry"; a
  `class_calendar_pending` row is stored; on the next home loads the events read succeeds but
  `gcal-pending-note` ("Some classes couldn't sync to Google · Retry", `data-pending=1`) stays;
  once Google recovers, a plain page reload (automatic refresh, no button) retries the PUT,
  applies the new times, clears the pending row and hides the note.

Environment: local production build (`node .output/server/index.mjs`, port 8099) with the real
server functions and API routes; Google OAuth + Calendar v3 served by a local mock server
(`GOOGLE_OAUTH_BASE_URL` / `GOOGLE_ACCOUNTS_BASE_URL` / `GOOGLE_API_BASE_URL`); Supabase auth +
REST served by a local in-memory mock shared by the server (service role) and the browser;
Chromium (Playwright), time zone America/New_York, 1280 px and 390 px, light and dark. RLS
(TC-21) was tested on a real local PostgreSQL 16 with the migration applied unchanged on
Supabase-like roles. Test accounts and mock data only.

First run (e013340): 23 pass, 2 fail (TC-09 time change re-created the event; TC-11 Google write
failure not surfaced and not retried automatically) — both fixed in 7cbd227.

Observations (not failures): the Connect button is on the home "Coming up" card under "Next
lecture" (account/mobile menu links to it); the connect start is a server function, not the
`/api/google/calendar/connect` route named in section 6; scopes are `calendar.app.created` +
`calendar.events.readonly` (minimal equivalent); revoke HTTP 400 is treated as already revoked;
no "last synced" time is shown in the UI.

## 9. Product manager verification

| Field       | Value                 |
| ----------- | --------------------- |
| Decision    | Approved              |
| Verified by | Product manager agent |
| Date        | 2026-11-30            |

The feature does what the product owner asked for ("sync Google Calendar to keep track of
meetings and classes", two-way): classes go into a dedicated "LectureLoop classes" calendar and
the student's Google meetings show next to their classes in "Coming up". Evidence: 25/25 test
cases pass (23 in the first run on e013340; TC-09 and TC-11 failed and pass on 7cbd227, with
regressions TC-05/06/08/10/16/18/21 re-run), 149 unit tests, typecheck and build pass. I
reviewed the screenshots for connect, connected card, Coming up (Google badge, All day, Class
items), disconnect dialog, reconnect banner, pending-sync note, and light/dark at 1280 px and
390 px.

Notes per acceptance criterion:

| AC    | Met? | Notes |
| ----- | ---- | ----- |
| AC-1  | Yes  | TC-01–04. Consent opens with `access_type=offline&prompt=consent`, separate from sign-in, and returns to "Google Calendar connected · <email>" with a toast; deny shows "access was cancelled or denied. Nothing was saved." and nothing is stored; tampered state or CSRF is rejected. **Accepted deviations:** (a) connect starts from a server function, not a `/api/google/calendar/connect` route. Section 6 said "server functions/routes", and the server function carries the user's bearer token, so the state is bound to the user. The callback is still a route. (b) The scopes are `calendar.app.created` + `calendar.events.readonly`, not `calendar.events` + `calendar.readonly`. AC-1 allows an "equivalent minimal set", and this set gives LectureLoop less access: it can only write to the calendar it created and can only read other events. The Connect button is on the home card; the account menu and mobile menu link to it, which matches "e.g." in the scope. |
| AC-2  | Yes  | TC-05–07. One "LectureLoop classes" calendar (America/New_York). Event titles are "<Subject> (<Code>)" with a weekly RRULE and UNTIL at the term end, 23:59:59 New York time; there is no UNTIL when the term dates are unknown. A class with different times on different days gets one event per time slot. That is a correct way to show it. |
| AC-3  | Yes  | TC-08–11. Save creates the event; a time change updates the same event (fixed in 7cbd227); clearing times or removing the class deletes the event. A Google failure never blocks the save. It shows a warning toast and is retried automatically. |
| AC-4  | Yes  | TC-12–15. Primary calendar, next 14 days, merged in time order under day headings; "Google" badge vs "Class" badge; all-day events show "All day"; cancelled events are hidden; LectureLoop's own events are not duplicated; class items link to the class; "Next lecture" stays classes-only. |
| AC-5  | Yes  | TC-16–17. Auto refresh on load only when the data is more than 5 minutes old; manual Refresh; the scheduler endpoint returns 401 without the secret and refreshes stale connections with it. No "last synced" time is shown. The AC doesn't ask for one; see follow-up 1. |
| AC-6  | Yes  | TC-18–19. The dialog copy is clear and the "Also delete the "LectureLoop classes" calendar" checkbox is unticked by default. Disconnect revokes the token and deletes the stored tokens, mappings, events and pending rows. Revoke HTTP 400 is treated as already revoked, which is fine. |
| AC-7  | Yes  | TC-20–21. No token in responses, storage, cookies, HTML or logs; tokens are encrypted with AES-256-GCM. On real Postgres, the connections table and `class_calendar_pending` give permission denied to `authenticated`, and students see only their own events. |
| AC-8  | Yes  | TC-11, TC-22. Revoked access shows "Google Calendar access was revoked or has expired. Reconnect to keep syncing."; when Google can't be reached, the card shows "Couldn't reach Google Calendar. Try again, or reconnect."; classes, the countdown and notes keep working, and Reconnect restores the sync. The pending note "Some classes couldn't sync to Google · Retry" is clear. |
| AC-9  | Yes  | TC-23–24. Light/dark at 1280 px and 390 px with no horizontal scroll; long titles wrap. Typecheck, unit tests (RRULE, merge/sort, crypto round-trip, slot pairing, sync with mocks) and build pass. The new pending note was captured in light at 1280 px only. It uses the same theme tokens, so this doesn't block. |
| AC-10 | Yes  | TC-25. DEPLOYMENT.md §3c and `.env.example` cover the Calendar API, consent scopes, test users, verification, the OAuth client, the four redirect URIs, env vars, the migration and the scheduler. |

**Copy:** Clear and consistent. The button and banner text are the same as in the ACs, and
the disconnect dialog says what is removed and that classes and notes stay. No changes needed.

**Release note (product owner, not a code change):** the Google Cloud app is set to _In
production_ but is not verified yet. Until Google verifies it, students see Google's
"unverified app" warning on the consent screen and the 100-user cap applies. The product owner
knows this, and verification itself is out of scope (section 3). Before merge, run the migration,
which now also creates `class_calendar_pending`, and set the env vars in Vercel.

**Follow-ups (do not block the merge):**

1. Consider showing "Updated <n> min ago" next to Refresh so students can tell how fresh the
   meeting list is.
2. DEPLOYMENT.md §3c lists the tables the migration adds but not `class_calendar_pending` (added in
   the fix). Running the whole file creates it anyway; update the sentence when convenient.
3. At 390 px a long email breaks mid-word in "Google Calendar connected · …" (cosmetic).

## 10. Audit trail

Append rows with `node scripts/req/audit.mjs <folder> "<Role>" "<Action>" "<Details>"`.

| Time (UTC) | Role | Action | Details |
| ---------- | ---- | ------ | ------- |
| 2026-11-30T18:14:46Z | Requirement analyst | Requirement created | Google Calendar two-way sync |
| 2026-11-30T18:15:37Z | Requirement analyst | Requirement ready for build | 10 ACs; two-way sync chosen by product owner; migration + Google OAuth setup needed |
| 2026-11-30T18:17:09Z | Test master | Test cases written | 25 cases covering AC-1..AC-10 |
| 2026-11-30T18:28:09Z | Developer | Build complete | Google OAuth (offline, signed state+CSRF cookie), AES-GCM encrypted tokens, LectureLoop classes calendar with weekly RRULE events synced on section save/clear/class removal, 14-day primary events in home Coming up card, refresh endpoint + refreshGoogleEventsForUser, disconnect/reconnect UI; migration 20261130120000_google_calendar.sql; typecheck, 138 tests and build pass |
| 2026-11-30T18:51:32Z | Tester | Tests executed | 25 run on local production build with mocked Google + Supabase (RLS on real local Postgres 16): 23 passed, 2 failed (TC-09 time change re-creates event instead of updating; TC-11 Google write failure not surfaced and not retried by auto refresh) |
| 2026-11-30T18:51:33Z | Tester | Evidence generated | test-evidence.xlsx with 25 results and 73 evidence images in evidence/ |
| 2026-11-30T22:33:27Z | Developer | Fix after test | TC-09: time changes update the existing Google event in place (pairSlots; only slot-count difference creates/deletes). TC-11: warning toast when Google update fails; failed class syncs persisted in new class_calendar_pending table (same unrun migration) and retried by page-load/scheduler refresh; pending note with Retry until synced. 149 tests, typecheck, build pass |
| 2026-11-30T22:38:37Z | Tester | Re-test after fix | 7cbd227: TC-09, TC-11 now Pass; regressions TC-05/06/08/10/16/18 Pass; TC-21 RLS re-run on Postgres 16 incl. class_calendar_pending Pass; totals 25 pass, 0 fail, 0 blocked; 149 unit tests pass |
| 2026-11-30T22:40:10Z | Product manager | Approved | AC-1..AC-10 met on 7cbd227 (25/25 tests, evidence reviewed). Accepted deviations: connect via server function (bearer-token auth), narrower scopes calendar.app.created + calendar.events.readonly. Non-blocking follow-ups: last-synced time, DEPLOYMENT table list missing class_calendar_pending, email wrap at 390px. Owner: Google app unverified warning until verification; run migration before merge |
| 2026-11-30T22:41:08Z | Release | PR raised | lalitdev14/scholar-sum-notes#90 into preprod |
| 2026-12-01T04:30:45Z | Release | Reverted | Reverted by REQ-2026-12-01-remove-google-calendar-sync |

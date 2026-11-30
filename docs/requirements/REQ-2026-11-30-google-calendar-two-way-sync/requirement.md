# REQ-2026-11-30-google-calendar-two-way-sync: Google Calendar two-way sync

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-11-30-google-calendar-two-way-sync            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-11-30          |
| Branch       | `claude/google-calendar-sync` |
| PR           | (added in step 6) |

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
| 2026-11-30T18:14:46Z | Requirement analyst | Requirement created | Google Calendar two-way sync |
| 2026-11-30T18:15:37Z | Requirement analyst | Requirement ready for build | 10 ACs; two-way sync chosen by product owner; migration + Google OAuth setup needed |

# REQ-2026-11-30-class-and-meeting-push-reminders: Class and meeting push reminders

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-11-30-class-and-meeting-push-reminders            |
| Status       | PR raised |
| Requested by | Product owner     |
| Created      | 2026-11-30          |
| Branch       | `claude/push-reminders` |
| PR           | https://github.com/lalitdev14/scholar-sum-notes/pull/91 |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> push notification feature that will remind 15and 5 min before the class (product owner chose: classes + Google meetings, web push)

## 2. Problem / goal

Students want a reminder **15 minutes and 5 minutes before each class**, and (product owner
choice) before their **Google Calendar meetings** too, as push notifications on their phone or
computer, even when LectureLoop isn't open.

## 3. Scope

**In scope**

- Web Push (service worker + VAPID): "Turn on reminders" in the signed-in app asks for
  notification permission and saves the device's push subscription; multiple devices per
  student; "Turn off" removes it; a "Send test notification" button.
- Reminders at T-15 and T-5 minutes for: each class meeting (from `class_sections`: NYU or
  manual times, New York time, within term dates) and each synced Google event with a start
  time (from `calendar_events`, REQ-2026-11-30-google-calendar-two-way-sync; all-day events
  excluded).
- Settings: separate toggles for classes and meetings (both on by default once enabled).
- Notification content: "<Class> starts in 15 min" / "… in 5 min" with time and code;
  meetings: "<Title> starts in 15 min". Clicking opens the class page (classes) or the home
  page (meetings).
- A server-side scheduler endpoint run every minute that finds due reminders, sends them once
  (deduplicated), and removes expired/invalid subscriptions (404/410 from the push service).
- iPhone/iPad: explain that reminders need "Add to Home Screen" (iOS 16.4+), with a web app
  manifest so it can be installed.

**Out of scope**

- Email/SMS reminders; custom reminder times (fixed 15 and 5).

## 4. User stories

- As a student, I want a notification 15 and 5 minutes before my class or meeting, so that I'm
  never late.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | A signed-in student can turn reminders on; the browser permission prompt appears only after they press the button; on allow, the device's push subscription is saved for their account and the UI shows "Reminders on for this device". Deny shows how to enable it in browser settings. |
| AC-2  | Turning reminders off (or signing out on that device) deletes that device's subscription; other devices keep theirs. |
| AC-3  | "Send test notification" delivers a push to the current device within a few seconds. |
| AC-4  | For each class meeting with saved times, a push is sent at 15 min and at 5 min before start (New York time, respecting term dates and DST), to all the student's devices, exactly once per reminder (no duplicates even if the scheduler runs twice). |
| AC-5  | For each synced Google event with a start time in the next 14 days (not all-day, not cancelled), the same 15/5-min reminders are sent when the meetings toggle is on. |
| AC-6  | Notification text: classes "<Subject> starts in 15 min · <h:mm am/pm> · <Code>"; meetings "<Title> starts in 15 min · <time>". Clicking opens the class page or the home page and focuses an existing LectureLoop tab if open. |
| AC-7  | The scheduler endpoint is protected by a secret (rejects calls without it), runs within ~60 s granularity, tolerates being late by up to ~2 minutes (still sends if the start hasn't passed), and deletes subscriptions the push service reports as gone (404/410). |
| AC-8  | Settings: toggles for "Classes" and "Meetings" (saved per student); turning one off stops those reminders. |
| AC-9  | On iOS Safari not installed to the Home Screen, the UI explains how to enable reminders (Add to Home Screen); the app has a valid web app manifest and icons so installation works. |
| AC-10 | VAPID private key and the scheduler secret are server-only env vars; the public key is `VITE_VAPID_PUBLIC_KEY`. Subscriptions are readable only by their owner (RLS) and by the server. |
| AC-11 | Works in light/dark and at 390 px; typecheck, unit tests (due-reminder calculation incl. DST/term dates/dedupe, meetings + classes) and build pass. Setup documented (DEPLOYMENT.md, .env.example), including the Supabase pg_cron + pg_net SQL that calls the endpoint every minute. |

## 6. Design / technical notes

- Builds on `claude/google-calendar-sync` (uses `calendar_events`); its PR follows that one.
- **Migration** `supabase/migrations/20261130130000_push_reminders.sql` (additive):
  `push_subscriptions` (id, user_id, endpoint unique, p256dh, auth, user_agent, created_at,
  last_used_at; RLS own select/insert/delete), `reminder_settings` (user_id PK, classes bool,
  meetings bool; RLS own), `reminder_log` (user_id, kind 'class'|'meeting', ref_id, starts_at,
  offset_min, sent_at; unique (user_id, kind, ref_id, starts_at, offset_min); service role).
  **Product owner runs it before merge.**
- Sending: `web-push` npm package (server only) with `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
  `VAPID_SUBJECT` (mailto: placeholder set by owner), `REMINDERS_CRON_SECRET`.
- Scheduler: server route `POST /api/reminders/tick` (header `Authorization: Bearer <secret>`);
  Vercel Hobby crons are daily only, so use Supabase `pg_cron` + `pg_net` every minute
  (document the SQL; the secret goes into Supabase Vault, not into the repo). The tick also
  refreshes Google events for connected users whose events are older than ~10 min (via the
  calendar sync's server function).
- Service worker `public/sw.js` (push + notificationclick), `public/manifest.webmanifest`,
  icons; register on the client only; CSP `worker-src 'self'`, `manifest-src 'self'`.
- Pure, unit-tested `src/lib/reminders.ts` (due reminders between [now-2min, now+1min] windows).

## 7. Build summary (developer)

**New files**

- `supabase/migrations/20261130130000_push_reminders.sql` — additive: `push_subscriptions`
  (endpoint unique; RLS select/insert/delete own; grants SELECT/INSERT/DELETE to
  `authenticated`), `reminder_settings` (user_id PK, `classes`/`meetings` default true; RLS
  select/insert/update own), `reminder_log` (unique `(user_id, kind, ref_id, starts_at,
  offset_min)`, kind 'class'|'meeting', offset 5|15; RLS on, no policies, no grants: service role
  only). **Product owner must run it in Supabase before merge.**
- `src/lib/reminders.ts` — pure, client-safe: `computeDueReminders({classes, events, settings,
  now})`, `isReminderDue` (reminder time in [now − 2.5 min, now + 30 s] and start not passed),
  `classStartsSoon` (New York days covering now…now+16 min, term dates, DST via
  `zonedTimeToUtc`), notification text, `reminderKey` (dedupe key), `testPayload`.
- `src/lib/push.server.ts` — `web-push` `generateRequestDetails` (aes128gcm + VAPID) sent with
  `fetch`; `setPushSender()` / `setPushHttpFetch()` for tests; `sendPush` never throws, `gone` on
  404/410; endpoint allowlist (FCM, Mozilla, Apple, Windows push hosts; `http://localhost` only
  with `REMINDERS_TEST_MODE=1`).
- `src/lib/reminders.server.ts` — save/delete/count subscriptions, settings, test push,
  `runReminderTick()`: refresh stale Google events (`refreshStaleConnections`, 10 min, max 10,
  20 s budget) → load students with devices + settings + `class_sections` + `classes` (not
  deleted) + `calendar_events` (not all-day, starting within 16 min) → due reminders → insert into
  `reminder_log` with `ignoreDuplicates` and send only the rows this tick inserted → delete 404/410
  devices, set `last_used_at`; if every device failed temporarily the log row is released so the
  next tick retries; trims log rows older than 30 days hourly.
- `src/lib/reminders.functions.ts` — server functions `getReminderStatus({endpoint})`,
  `savePushSubscription`, `deletePushSubscription`, `saveReminderSettings`, `sendTestNotification`
  (all `requireSupabaseAuth`; rows always scoped to the signed-in user).
- `src/routes/api/reminders/tick.ts` — `POST` with `Authorization: Bearer
  <REMINDERS_CRON_SECRET>` (constant-time compare; 401 otherwise, 503 if unset; GET → 405);
  returns counts only. Test mode body `{now, refreshGoogle:false}`.
- `src/lib/push-client.ts` — browser only: support detection (iOS not standalone →
  `ios-needs-install`), SW registration, subscribe (permission asked only on the button press;
  re-subscribes if the VAPID key changed), unsubscribe, `removeDeviceBeforeSignOut`.
- `src/components/RemindersCard.tsx` — home "Reminders" card under "Coming up".
- `public/sw.js` (push → `showNotification` with tag/renotify; `notificationclick` focuses an open
  same-origin tab and asks it to navigate via `postMessage`, else `openWindow`; no caching),
  `public/manifest.webmanifest`, `public/icons/` (icon 192/512, maskable 192/512,
  apple-touch-icon 180, badge 96 — white GraduationCap on NYU violet `#57068c`).
- Tests: `src/lib/reminders.test.ts` (25), `src/lib/push.server.test.ts` (6).

**Changed files**: `__root.tsx` (manifest, apple-touch-icon, theme-color and Apple web-app meta;
registers the SW in the browser; listens for the SW's navigate message), `vite.config.ts` (CSP
`manifest-src 'self'`; `worker-src 'self' blob:` already there), `WelcomeHome.tsx` (card),
`AuthenticatedHeader.tsx` (account menu + mobile menu "Reminders" → `/#reminders`; sign-out
removes this device first), `_authenticated/route.tsx` (inactivity sign-out removes this device
too), `types.ts` (hand-updated), `package.json`/`bun.lock` (`web-push` ^4.0.0, `@types/web-push`),
`DEPLOYMENT.md` (§3d + env table), `.env.example`.

**How each AC is met**

| AC | How |
| -- | --- |
| AC-1 | `reminders-enable` → `Notification.requestPermission()` only in the click handler (nothing on load) → `pushManager.subscribe` with `VITE_VAPID_PUBLIC_KEY` → `savePushSubscription` (endpoint, p256dh, auth, user agent). Shows `reminders-status` "Reminders on for this device". Denied → `reminders-denied` with per-browser steps (Chrome/Edge, Firefox, Safari, iOS Settings). |
| AC-2 | `reminders-disable` → deletes this endpoint for this user and unsubscribes the browser; other devices untouched. Sign-out (menu, mobile menu, inactivity) calls `removeDeviceBeforeSignOut()` first (3 s budget). |
| AC-3 | `reminders-test` → `sendTestNotification({endpoint})` pushes "LectureLoop reminders are on" to this device only (TTL 120 s); toast "Test notification sent". |
| AC-4 | `classStartsSoon` + `isReminderDue` per class meeting (NY wall time per day → instant, so DST is right; days outside `start_date`…`end_date` skipped); sent to every device of the student; `reminder_log` unique key inserted before sending (ON CONFLICT DO NOTHING + returning) so repeated/concurrent ticks don't resend. |
| AC-5 | `calendar_events` with `all_day = false` starting within 16 min (cancelled events are never stored by the sync; the pure function also skips `cancelled`), only when `meetings` is on; Google events are refreshed by the tick when older than 10 min. The sync stores only the next 14 days. |
| AC-6 | Title `<Subject> starts in 15 min · 9:30 am · <Code>` (code omitted if empty) / `<Title> starts in 15 min · 4:00 pm` (New York time); body is a short hint; `url` `/class/<id>` or `/`; SW focuses an existing tab and navigates it (router `history.push`) or opens a new window. |
| AC-7 | Bearer secret check (401/503/405); due window [now−2.5 min, now+30 s] (a tick at 14:14 doesn't send a 14:15 reminder; 2 min late still sends; never after start); 404/410 → subscription deleted, 5xx/network errors kept. |
| AC-8 | `reminders-toggle-classes` / `reminders-toggle-meetings` (Switch) → `saveReminderSettings` upsert into `reminder_settings`; no row = both on; tick filters by them. |
| AC-9 | iOS/iPadOS not standalone → `reminders-ios-guide` (Share → Add to Home Screen, iOS 16.4+); standalone → normal button. Manifest (name, short_name, id, start_url, scope, display standalone, theme/background colors, 192/512 any + maskable icons) + apple-touch-icon linked in the head. |
| AC-10 | `VAPID_PRIVATE_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`, `REMINDERS_CRON_SECRET` read only in `*.server.ts` / server route; browser gets `VITE_VAPID_PUBLIC_KEY`. RLS: subscriptions/settings own rows only; `reminder_log` service role only. |
| AC-11 | Home theme tokens (`home-*`, amber banner with dark variants); rows stack/wrap at 390 px. `bun run typecheck`, `bun test src` (169 pass), `bun run build` pass; prettier/eslint clean on new files. DEPLOYMENT.md §3d documents migration, VAPID generation, Vercel env vars, and pg_cron + pg_net SQL with the secret in Supabase Vault (plus optional pre-prod job with Vercel protection bypass). |

**Env vars**: `VITE_VAPID_PUBLIC_KEY` (browser), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
`VAPID_SUBJECT`, `REMINDERS_CRON_SECRET` (server only); `SUPABASE_SERVICE_ROLE_KEY` required;
`REMINDERS_TEST_MODE=1` for local tests only (fake clock + localhost endpoints). Without VAPID
vars the card shows "Reminders aren't available yet" (`data-reminders-state="unavailable"`) and
the tick sends nothing.

**Owner setup**: (1) run the migration; (2) `npx web-push generate-vapid-keys` and set the five
env vars in Vercel for Production + Preview with the **same** keys, redeploy; (3) in the Supabase
SQL editor: enable `pg_cron` + `pg_net`, `vault.create_secret('<secret>',
'reminders_cron_secret')`, and `cron.schedule('lectureloop-reminders-tick', '* * * * *', …
net.http_post('https://lectureloop.org/api/reminders/tick', Authorization from
vault.decrypted_secrets …))` — exact SQL in DEPLOYMENT.md §3d.

**Tester notes**

- Test ids: `reminders-card` (`data-reminders-state` loading / off / on / denied / ios-install /
  unsupported / unavailable), `reminders-enable`, `reminders-status`, `reminders-test`,
  `reminders-disable`, `reminders-denied`, `reminders-ios-guide`, `reminders-unsupported`,
  `reminders-unavailable`, `reminders-settings`, `reminders-toggle-classes`,
  `reminders-toggle-meetings`, `menu-reminders`, `mobile-menu-reminders`. Home `/#reminders`
  scrolls to the card.
- Local tick with a fake clock: run with `REMINDERS_TEST_MODE=1 REMINDERS_CRON_SECRET=… VAPID_*`
  and `POST /api/reminders/tick` body `{"now":"2026-11-30T14:15:00Z","refreshGoogle":false}`.
  Response: `{now, google, students, due, claimed, sent, failed, removedSubscriptions}`.
- Mock push service: in test mode, subscriptions with `http://localhost:<port>/…` endpoints are
  accepted; the server POSTs the encrypted body there with `Authorization: vapid …`,
  `Content-Encoding: aes128gcm`, `TTL`, `Urgency: high` — reply 201 / 404 / 410 / 500 to test
  cleanup. p256dh must be a real P-256 public key (65 bytes, base64url) and auth 16 random bytes
  (e.g. Node `crypto.createECDH('prime256v1')`), as in `src/lib/push.server.test.ts`. Unit tests
  can use `setPushSender()` / `setPushHttpFetch()`.
- A real Chrome subscription (FCM) needs network access to fcm.googleapis.com; to test
  `notificationclick`, use DevTools → Application → Service workers → Push with a JSON payload
  like `{"title":"X starts in 5 min · 9:30 am","url":"/class/<id>","tag":"t"}`.
- `reminder_log` rows written with a fake clock stay in the shared DB; delete test rows after
  testing (they're keyed by test user ids).

## 8. Test summary (tester)

| Total | Pass | Fail | Blocked | Evidence             |
| ----- | ---- | ---- | ------- | -------------------- |
| 24    | 24   | 0    | 0       | `test-evidence.xlsx` |

Run against a local production build of `claude/push-reminders` (localhost:8101, `REMINDERS_TEST_MODE=1`,
throwaway VAPID keys and test cron secret) with **mocks only**: an in-memory Supabase REST/auth mock shared
by server and browser, a localhost mock push service that records and decrypts each Web Push (replying
201/404/410/500 as needed), and a mock Google OAuth/Calendar API for the meeting sync. No live database,
real push service or real student data was used. Headless Chromium (new headless) with Playwright; the
browser's `PushManager.subscribe` was stubbed to return a localhost subscription with real P-256 keys.
RLS (TC-22) and concurrent dedupe were checked on the migration applied unchanged to a throwaway local
PostgreSQL 16 cluster.

Notes for the PM:

- TC-05/TC-13/TC-15: the OS notification banner and a real click can't be produced headless. Payloads
  were delivered to the real service worker (CDP `ServiceWorker.deliverPushMessage`) and the shown
  notifications read back via `getNotifications()`; the click was dispatched as a `notificationclick`
  inside the service worker, with `focus()` recorded and a refused `openWindow()` replayed by the harness.
- TC-20: Playwright's default context is incognito ("in-incognito" installability warning); a persistent
  profile reports no installability errors.
- Observed (not a failure): a first tick 3 minutes late does not send the T-15 reminder (window is 2.5 min,
  within the "~2 minutes" requirement); the 15- and 5-min notifications of the same class share a tag, so
  the 5-min one replaces the 15-min one in the notification tray.

## 9. Product manager verification

| Field       | Value                 |
| ----------- | --------------------- |
| Decision    | Approved              |
| Verified by | Product manager agent |
| Date        | 2026-11-30            |

Notes per acceptance criterion:

| AC    | Met? | Notes |
| ----- | ---- | ----- |
| AC-1  | Yes  | TC-01/02/03: `requestPermission` 0 calls on load, 1 on press; subscription saved; "Reminders on for this device" shown with Classes/Meetings toggles (TC-01-2). Deny shows clear, actionable steps plus "I've allowed it — check again" (TC-02-2). |
| AC-2  | Yes  | TC-03/04: Turn off removes only that device; sign-out removes that device first, the other device still gets the 9:30 reminder. |
| AC-3  | Yes  | TC-05: push reached the mock push service 51 ms after the click, only to this device; shown by the real service worker. OS banner not capturable headless; SW `getNotifications()` read-back is an acceptable proxy. |
| AC-4  | Yes  | TC-06–10: exactly T-15 (14:15Z) and T-5 (14:25Z) for a 9:30 EST class to both devices; DST fall-back/spring-forward and term dates correct; sequential, overlapping and 5 concurrent ticks send once (unique key verified on real Postgres). |
| AC-5  | Yes  | TC-11/12: Google event reminders at T-15/T-5; all-day, cancelled and beyond-14-day events excluded; sync refreshed by the tick. |
| AC-6  | Yes  | TC-13/14/15: decrypted titles match exactly ("Intro to Psychology starts in 15 min · 9:30 am · PSYCH-UA 1", "Study group starts in 15 min · 4:00 pm"). Click opens the class page / home and focuses + navigates an existing tab (dispatched inside the SW headless — acceptable). The 15- and 5-min notifications share a tag, so the 5-min one replaces the 15-min one with `renotify` (it still alerts): accepted as desired behaviour, avoids a cluttered tray. |
| AC-7  | Yes  | TC-16/17/10: 401 without/wrong secret, 405 on GET; 404/410 subscriptions deleted, 500 kept and retried. Window [now−2.5 min, now+30 s] meets "~2 minutes late"; a first tick 3+ min late skips that T-15 (the T-5 still comes) — accepted, pg_cron runs every minute. |
| AC-8  | Yes  | TC-18: both default on; saved per student across devices; each toggle stops only its reminders. |
| AC-9  | Yes  | TC-19/20: iOS not-installed shows a clear 3-step Add to Home Screen guide (TC-19-1), standalone shows the normal button; manifest + 192/512/maskable/apple-touch icons valid (no installability errors in a persistent profile; the incognito warning is a test-harness artefact). |
| AC-10 | Yes  | TC-21/22: private key, cron secret and service role key absent from client assets; public key via `VITE_VAPID_PUBLIC_KEY`; RLS owner-only on subscriptions/settings, `reminder_log` service-only. |
| AC-11 | Yes  | TC-23/24: light/dark × 1280/390 px, no horizontal scroll, min contrast 4.62; typecheck, 169 unit tests, build pass. DEPLOYMENT.md §3d documents migration, VAPID keys, Vault secret and the pg_cron + pg_net SQL, and clearly states pre-prod and prod must use the **same VAPID keys** and that the single job on lectureloop.org serves devices from both (shared DB; `reminder_log` prevents double sends). |

Copy: clear and consistent throughout. Non-blocking follow-up (no change required for this
release): the test notification body says "…before each class." — could read "…before each
class or meeting." to match the card.

Before merge/release (owner actions, already documented in §3d): run migration
`20261130130000_push_reminders.sql`; set the five VAPID/secret env vars with identical values
in Vercel Production and Preview; create the Vault secret and the one `cron.schedule` job
pointing at lectureloop.org. Until the release PR reaches `main`, that job hits production code
without the endpoint, so schedule it after release (or temporarily point it at pre-prod per §3d).

## 10. Audit trail

Append rows with `node scripts/req/audit.mjs <folder> "<Role>" "<Action>" "<Details>"`.

| Time (UTC) | Role | Action | Details |
| ---------- | ---- | ------ | ------- |
| 2026-11-30T18:14:46Z | Requirement analyst | Requirement created | Class and meeting push reminders |
| 2026-11-30T18:15:37Z | Requirement analyst | Requirement ready for build | 11 ACs; classes + Google meetings via web push chosen by product owner; stacked on google-calendar-sync |
| 2026-11-30T18:17:15Z | Test master | Test cases written | 24 cases covering AC-1..AC-11 |
| 2026-11-30T18:41:06Z | Developer | Build complete | Web Push reminders (sw.js, manifest+icons, Reminders card, server fns, POST /api/reminders/tick with reminder_log dedupe and 404/410 cleanup), migration 20261130130000_push_reminders.sql, DEPLOYMENT.md 3d (VAPID, pg_cron+pg_net with Vault). typecheck, 169 unit tests, build pass |
| 2026-11-30T22:39:29Z | Tester | Tests executed | 24 passed, 0 failed, 0 blocked; local prod build with mocked Supabase, mock push service (decrypted payloads), mock Google; RLS on local Postgres 16 |
| 2026-11-30T22:39:29Z | Tester | Evidence generated | test-results.json, 59 evidence images, test-evidence.xlsx |
| 2026-11-30T22:41:52Z | Product manager | Approved | AC-1..AC-11 met on 24/24 passing tests and evidence; headless proxies for TC-05/13/15/20 accepted; 2.5-min late window and shared 15/5 tag accepted; minor follow-up: test notification body to mention meetings |
| 2026-11-30T22:42:36Z | Release | PR raised | lalitdev14/scholar-sum-notes#91 into preprod (stacked on #90) |

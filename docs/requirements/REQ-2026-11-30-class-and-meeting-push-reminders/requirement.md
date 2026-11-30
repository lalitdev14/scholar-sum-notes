# REQ-2026-11-30-class-and-meeting-push-reminders: Class and meeting push reminders

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-11-30-class-and-meeting-push-reminders            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-11-30          |
| Branch       | `claude/push-reminders` |
| PR           | (added in step 6) |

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
| 2026-11-30T18:14:46Z | Requirement analyst | Requirement created | Class and meeting push reminders |
| 2026-11-30T18:15:37Z | Requirement analyst | Requirement ready for build | 11 ACs; classes + Google meetings via web push chosen by product owner; stacked on google-calendar-sync |
| 2026-11-30T18:17:15Z | Test master | Test cases written | 24 cases covering AC-1..AC-11 |

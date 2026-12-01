# REQ-2026-12-01-push-notifications-show-every-time: Push notifications show every time

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-push-notifications-show-every-time            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/push-unique-tags` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> test notification not coming (gcm-internals shows the pushes are received with no decryption failure, but no banner appears)

## 2. Problem / goal

On the product owner's Mac (Chrome), "Send test notification" says sent and `chrome://gcm-internals`
shows each push **received, with no decryption failure**, but no banner appears. A local DevTools
push (no tag) does show a banner. Every test push uses the same notification `tag: "test"`; on
macOS, Chrome replaces an existing notification with the same tag silently (no new banner), so
after the first one, tests never show. Class reminders share one tag for the 15- and 5-minute
reminders, so the 5-minute one can be silent in the same way.

## 3. Scope

**In scope:** notification tags and display options in `src/lib/reminders.ts` and `public/sw.js`.
**Out of scope:** scheduling, delivery.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Each "Send test notification" uses a unique tag (e.g. `test:<timestamp>`), so every press shows a new banner. |
| AC-2 | The 15- and 5-minute reminders for the same class meeting have different tags (include the offset), so both show a banner; repeated sends of the same reminder still share a tag (no duplicates). |
| AC-3 | The service worker closes an older notification for the same class meeting before showing the 5-minute one (so only one stays on screen), and sets `timestamp`; `renotify` is only used when a tag is reused. |
| AC-4 | Unit tests updated; typecheck, tests and build pass. |

## 6. Design / technical notes

`testPayload()` and the class payload in `src/lib/reminders.ts`; `public/sw.js` push handler
(use `registration.getNotifications({ tag })` to close the 15-minute one; group by a `meetingKey`
in `data`).

## 7. Build summary (developer)

Commit `f61280c` on `claude/push-unique-tags`. Files: `src/lib/reminders.ts`, `src/lib/reminders.test.ts`, `public/sw.js`.

- **AC-1:** `testPayload(now = new Date())` returns `tag: "test:<epoch ms>:<random>"`, so every press has a new tag and shows a new banner.
- **AC-2:** Class reminders use `classReminderTag(classId, startsAt, offsetMin)` = `class:<classId>:<start ISO>:<15|5>`. The 15- and 5-minute tags differ. Repeated sends of the same reminder produce the same tag. The payload also carries `meetingKey` = `class:<classId>:<start ISO>` (`classMeetingKey`). `PushPayload` only gains the optional `meetingKey` field; the existing fields, `reminderKey` and the server's `reminder_log` dedupe are unchanged.
- **AC-3:** The `sw.js` push handler reads the open notifications with `registration.getNotifications()`. It closes any whose `data.meetingKey` matches the incoming one but whose tag is different, so the 5-minute reminder replaces the 15-minute one. It sets `timestamp: Date.now()`. It sets `renotify: true` only when a notification with the same tag is already showing. If `getNotifications` fails, it just shows the notification. `meetingKey` is stored in `notification.data`.
- **AC-4:** New tests under "notification tags (show every time)": tags differ by offset, `meetingKey` is shared, a repeated send keeps the same tag, different meetings and classes get different keys, and test tags are unique. `bun run typecheck` passes, `bun test src` passes (257 pass, 0 fail), `bun run build` succeeds, and prettier and eslint are clean on the changed files.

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
| 2026-12-01T06:43:25Z | Requirement analyst | Requirement created | Push notifications show every time |
| 2026-12-01T06:43:45Z | Requirement analyst | Requirement ready for build | Bug: same tag → macOS Chrome replaces silently |
| 2026-12-01T06:43:45Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |
| 2026-12-01T06:45:01Z | Developer | Build complete | Unique test tag, offset in class tag + meetingKey, SW closes same-meeting notification, timestamp, renotify on reused tag; typecheck/tests/build pass |

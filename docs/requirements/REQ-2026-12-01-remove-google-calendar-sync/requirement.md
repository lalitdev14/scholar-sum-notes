# REQ-2026-12-01-remove-google-calendar-sync: Remove Google Calendar sync

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-remove-google-calendar-sync            |
| Status       | Ready for build   |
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
| 2026-12-01T04:26:46Z | Requirement analyst | Requirement created | Remove Google Calendar sync |
| 2026-12-01T04:27:16Z | Requirement analyst | Requirement ready for build | 7 ACs; revert #90 (not in main); reminders classes-only; tables kept, optional clean-up SQL |

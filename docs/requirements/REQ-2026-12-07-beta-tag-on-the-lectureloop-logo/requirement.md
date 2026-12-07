# REQ-2026-12-07-beta-tag-on-the-lectureloop-logo: Beta tag on the LectureLoop logo

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-07-beta-tag-on-the-lectureloop-logo            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-07          |
| Branch       | `claude/beta-tag` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> Add a beta version tag on the lecture loop logo

## 2. Problem / goal

LectureLoop is still evolving. The product owner wants a **"Beta" tag next to the LectureLoop
logo** so students know it is a beta version.

## 3. Scope

A small shared `BetaTag` component shown next to the "LectureLoop" wordmark in the signed-in
header (desktop and mobile menu), the sign-in page, and the public page headers (about, contact,
plans, legal pages, confirm-email, reset-password). The landing page header gets the same look in
the landing overhaul branch.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | A compact "Beta" pill (uppercase, ~10–11 px, rounded, high-contrast on both the purple app bar and dark/light headers) appears right after the LectureLoop wordmark in every header listed in scope. |
| AC-2 | It doesn't change the logo link (clicking still goes home), has accessible text (the link reads "LectureLoop beta, home"), and has a tooltip "LectureLoop is in beta — features may change". |
| AC-3 | It fits at 390 px without pushing header items onto a new line or overflowing; light/dark correct. |
| AC-4 | Typecheck, tests and build pass. |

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
| 2026-12-07T23:00:27Z | Requirement analyst | Requirement created | Beta tag on the LectureLoop logo |
| 2026-12-07T23:00:27Z | Requirement analyst | Requirement ready for build | 4 ACs; shared BetaTag in headers |
| 2026-12-07T23:00:27Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |

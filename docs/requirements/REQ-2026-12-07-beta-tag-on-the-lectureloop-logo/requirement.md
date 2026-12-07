# REQ-2026-12-07-beta-tag-on-the-lectureloop-logo: Beta tag on the LectureLoop logo

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-07-beta-tag-on-the-lectureloop-logo            |
| Status       | In test           |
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

- New `src/components/BetaTag.tsx`: a compact uppercase "Beta" pill (10 px, semibold, rounded-full)
  with `title="LectureLoop is in beta — features may change"` as its tooltip. Two tones: `onDark`
  (white text, translucent white fill/border) for the purple app bar, the mobile menu panel and the
  dark sign-in header; `default` (theme `primary` text on a tinted fill) for the light/dark public
  headers. Also exports `BETA_LOGO_LABEL = "LectureLoop beta, home"`.
- Added after the wordmark in `AuthenticatedHeader.tsx` (desktop logo link + mobile sheet title),
  `auth.tsx`, `LegalPage.tsx`, `about.tsx` (header), `contact.tsx`, `plans.tsx`, `confirm-email.tsx`
  and `reset-password.tsx`. `LandingBold.tsx` left untouched (landing overhaul branch).
- **AC-1:** pill sits inside each logo link right after the wordmark, verified inline and after the
  wordmark on /auth, /about, /contact, /plans and /dashboard.
- **AC-2:** link targets unchanged (`/` or `/dashboard`); each logo link has
  `aria-label="LectureLoop beta, home"`; the pill carries the tooltip text.
- **AC-3:** pill is `shrink-0`; in the app bar the wordmark still truncates first. Playwright check
  at 1280 and 390 px, light and dark: no horizontal overflow, no wrap; mobile menu shows the tag.
  Screenshots in `evidence/dev-beta-*.png`.
- **AC-4:** `bun run typecheck` clean, `bun test src` 329 pass / 0 fail, `bun run build` OK,
  prettier clean on changed files.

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
| 2026-12-07T23:05:16Z | Developer | Build complete | BetaTag in 8 headers + mobile menu; aria-label + title tooltip; typecheck/tests/build pass; 1280/390 light/dark checked |

# REQ-2026-12-24-campus-picture-hero: Campus picture hero

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-24-campus-picture-hero            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-24          |
| Branch       | `claude/campus-hero` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> [two pictures: day and night campus hero, 'Every lecture, in your words.'] take a look at this, when i switch the mode or it changes dynamically, add this at page after user login

## 2. Problem / goal

The landing page opens with a class countdown, which does not show what LectureLoop is for, and Home after sign-in has no picture. The product owner supplied a day and a night design.

## 3. Scope

**In scope:** the first screen of the landing page, and Home after sign-in.

**Out of scope:** the rest of the landing page.

## 4. User stories

- As a student, I want the picture to match my light or dark theme, so that the page feels right by day and by night.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | The landing page opens with "Every lecture, in your words." and the campus picture, as in the design |
| AC-2 | Home after sign-in shows the campus picture beside the greeting and class card; on phones it comes after the card |
| AC-3 | Light theme shows day and dark theme shows night, on both pages |
| AC-4 | The picture changes without a reload when the theme button is pressed or the device changes its setting |
| AC-5 | Both pages fit from 320px to 1440px wide |

## 6. Design / technical notes

`src/components/CampusPicture.tsx`. Pictures are cut from the supplied screenshots (562 x 386) with see-through backgrounds. No database change. The link reads "See a sample class" because it opens the example on the page.

## 7. Build summary (developer)

See the pull request.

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
| 2026-12-24T08:54:21Z | Requirement analyst | Requirement created | Campus picture hero |
| 2026-12-24T08:57:10Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

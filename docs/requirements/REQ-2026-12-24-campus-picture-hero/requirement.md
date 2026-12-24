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

**In scope:** the first screen of the landing page; Home after sign-in, rebuilt to the product owner's video and notes ("living illustration"); the top bar and logo on every page.

**Out of scope:** the rest of the landing page.

## 4. User stories

- As a student, I want the picture to match my light or dark theme, so that the page feels right by day and by night.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | The landing page opens with "Every lecture, in your words." and the campus picture, as in the design |
| AC-2  | Home shows the date, "Good morning/afternoon/evening, first name.", the last class with Open note, and the campus picture beside them; on phones the picture comes after the class |
| AC-3  | Light theme shows day and dark theme shows night, on both pages, and the dark greeting is "Good evening" |
| AC-4  | Picture and greeting change without a reload when the theme button is pressed or the device changes its setting |
| AC-5  | Leaves drift by day and night; at night stars twinkle and the street lamp glows |
| AC-6  | A pause button stops the movement and is remembered on the device; nothing moves for people who ask for less motion, or once a note is opened |
| AC-7  | The next lecture card has a calendar date, and says "That's a wrap for the semester." with Add classes when no lectures are left |
| AC-8  | "New note" asks which class it is for and opens it |
| AC-9  | The top bar and logo stay as they were (purple bar, graduation cap); the white bar and notebook logo were tried and reverted |
| AC-10 | Both pages fit from 320px to 1440px wide |

## 6. Design / technical notes

`CampusPicture.tsx` (SVG and CSS keyframes over the still picture), `BrandMark.tsx`, `greetings.ts`. The rotating greetings are replaced by the ones in the design. Pictures are cut from the supplied screenshots (562 x 386) with see-through backgrounds. No database change.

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
| 2026-12-24T09:10:24Z | Product owner | Design supplied | Video of Home and notes on the living illustration style; Home and top bar added to scope |
| 2026-12-24T09:28:55Z | Product owner | Change requested | Revert the new top bar; purple bar and earlier logo restored |

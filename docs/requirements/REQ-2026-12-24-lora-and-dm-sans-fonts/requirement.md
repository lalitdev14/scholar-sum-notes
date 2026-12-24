# REQ-2026-12-24-lora-and-dm-sans-fonts: Lora and DM Sans fonts

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-24-lora-and-dm-sans-fonts            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-24          |
| Branch       | `claude/lora-dm-sans` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> Redesign the fonts: landing page headline Lora 700 68px; dashboard greeting Lora 600 52px; subject title Lora 700 24px; notes editor DM Sans 400 16-17px; navigation DM Sans 500 14px; buttons DM Sans 600 14px; secondary information DM Sans 400 13px

## 2. Problem / goal

Headings used two fonts (Space Grotesk and Plus Jakarta Sans), so headings and the logo changed from page to page. After this change, headings are Lora and all other text is DM Sans.

## 3. Scope

**In scope:** every page, including Study, the tutor and the admin portal.

**Out of scope:** maths fonts, the class timer, date and class codes in the fixed-width font, Word and PDF exports, emails.

## 4. User stories

- As a student, I want one consistent look, so that every page feels like the same app.

## 5. Acceptance criteria

Sizes are for a 1440 px wide screen.

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Landing page headline: Lora 700, 68px |
| AC-2 | Dashboard and Home greeting: Lora 600, 52px |
| AC-3 | Class names on cards and the class page: Lora 700, 24px |
| AC-4 | Notes editor: DM Sans 400, 17px (16px on phones) |
| AC-5 | Navigation: DM Sans 500, 14px |
| AC-6 | Buttons: DM Sans 600, 14px |
| AC-7 | Secondary information: DM Sans 400, 13px |
| AC-8 | No page becomes wider than the screen because of the new fonts |

## 6. Design / technical notes

Fonts are set once in `src/styles.css` (`--font-display`, `--font-sans`). No database change. Greetings and headlines are smaller on phones and tablets; the class page title is 20px on phones. The text sizes grow slightly on screens wider than 1440 px, as before.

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
| 2026-12-24T08:30:07Z | Requirement analyst | Requirement created | Lora and DM Sans fonts |
| 2026-12-24T08:38:35Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

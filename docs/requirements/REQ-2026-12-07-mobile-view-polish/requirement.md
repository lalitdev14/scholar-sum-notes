# REQ-2026-12-07-mobile-view-polish: Mobile view polish

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-07-mobile-view-polish            |
| Status       | In build          |
| Requested by | Product owner     |
| Created      | 2026-12-07          |
| Branch       | `claude/mobile-polish` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> Make mobile view more optimal

## 2. Problem / goal

Most students open LectureLoop on their phone, before, during and after class. Several screens were designed desktop-first, so on a phone (about 360–430 px wide) they feel cramped. Typical problems are tight tap targets, wasted space, crowded headers, dialogs that overflow, and toolbars that wrap. Afterwards every signed-in screen and the public pages should feel built for a phone: readable, easy to tap, and with nothing cut off or scrolling sideways.

## 3. Scope

**In scope**

- Signed-in screens:
  - app home (`index` when signed in)
  - dashboard
  - class page (header, flip clock, slides/PDF viewer, notes tabs Type/Handwrite/Transcribe, summary, laser and pen tools, news banner)
  - notes
  - profile
  - feedback
- Dialogs and sheets on these screens: subjects/semester search, class times, Albert `.ics` import, reminders, avatar upload, sound check.
- Public pages: sign-in, about, contact, plans, legal, confirm-email, reset-password.
- The authenticated header and mobile menu.
- Safe-area insets (notch / home bar) for the installed PWA.

**Out of scope**

- The signed-out landing page (`LandingBold.tsx`), which is being rewritten in PR #116.
- The guided tour component (PR #117).
- New features, and any data or database changes.
- Admin page (desktop-only tool).

## 4. User stories

- As a student on my phone, I want each screen to fit the width with comfortable spacing, so that I never scroll sideways or pinch-zoom.
- As a student taking notes in class on my phone, I want the slides and my notes to share the screen sensibly and the tool bars to stay usable, so that I can follow the lecture and write at the same time.
- As a student, I want buttons and controls big enough to tap, so that I don't hit the wrong one.
- As a student using the installed app on an iPhone, I want content to stay clear of the notch and home bar.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | At 360, 390 and 430 px wide, no in-scope page or dialog scrolls horizontally, and no text or control is cut off or overlapping, in light and dark. |
| AC-2 | Interactive controls on in-scope screens have a tap target of at least 40×40 px (44 px for primary actions) on screens below 640 px. |
| AC-3 | The class page on a phone keeps the class title, flip clock and the notes/slides switcher reachable without crowding. Header info wraps cleanly and long titles are truncated or wrapped, never overflowing. |
| AC-4 | The slide/PDF viewer fits the phone width, and pen, highlighter and laser tool bars fit on one row or scroll inside their bar, without wrapping into the content. |
| AC-5 | Dialogs and sheets on phones fit within the viewport (max height with internal scroll), keep their primary action visible, and are not hidden behind the on-screen keyboard where avoidable (e.g. use `dvh` units). |
| AC-6 | Text inputs use at least 16 px font on phones, so iOS Safari does not zoom in on focus. |
| AC-7 | In the installed PWA, the header and bottom-most actions respect `env(safe-area-inset-*)`. |
| AC-8 | Dashboard class cards and the next-lecture countdown stack in a single column with consistent spacing on phones, and the flip digits stay legible without overflowing. |
| AC-9 | Desktop layouts (1024 px and wider) are visually unchanged apart from incidental spacing. |
| AC-10 | Typecheck, unit tests and build pass. |

## 6. Design / technical notes

- Prefer Tailwind responsive classes (`sm:`, `md:`) over new CSS. Keep changes in the components that render each screen.
- Check `index.html`/root meta has `viewport-fit=cover` so safe-area insets work.
- Do not touch `LandingBold.tsx`, `src/components/landing/*` or `GuidedTour.tsx`. If you change elements that have `data-tour` attributes (PR #117), keep them working.
- No database or env changes.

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
| 2026-12-07T23:17:53Z | Requirement analyst | Requirement created | Mobile view polish |
| 2026-12-07T23:18:15Z | Requirement analyst | Requirement written | 10 acceptance criteria |
| 2026-12-07T23:18:15Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

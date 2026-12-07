# REQ-2026-12-07-guided-tour-for-new-users: Guided tour for new users

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-07-guided-tour-for-new-users            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-07          |
| Branch       | `claude/guided-tour` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> Add a guided tour on the website for new users to explore all the main features

## 2. Problem / goal

New students land on an app with many features (subjects from NYU or Albert, notes next to
slides, handwriting and laser, AI summaries, transcription with sound check, countdown and
class timer, reminders, offline, profile) and don't discover most of them. The product owner
asked for a **guided tour for new users to explore all the main features**.

## 3. Scope

**In scope**

- A step-by-step **guided tour** (spotlight + tooltip "coach marks") that starts automatically
  the first time a student signs in (after the subjects form if it opens), and can be replayed
  any time from the account menu ("Take the tour") and the profile page.
- Steps (skipping ones whose element isn't on screen, e.g. no classes yet):
  1. Welcome (what LectureLoop is).
  2. **My subjects** — add classes from NYU search or **Import from Albert**.
  3. **Next lecture** card — countdown from class times; **Reminders** card.
  4. Dashboard / class cards — open a class.
  5. Class page header — **class timer**.
  6. **Your notes** — Type / Handwrite / Transcribe tabs; Save.
  7. **Handwriting** toolbar — pen, highlighter, eraser, **laser**.
  8. **Slides** — add PDF/PowerPoint, write on slide, zoom.
  9. **Summarize my notes** (AI summary).
  10. **Transcribe** — record a lecture, sound check.
  11. **Offline** — works without internet, syncs later.
  12. Profile and theme toggle — done.
- The tour navigates between home, dashboard and a class page as needed (using the student's
  first class, or a short explanation if they have none).
- Controls: Next / Back / Skip tour, step counter ("3 of 12"), Esc to close, keyboard focus
  moves to the tooltip, arrow keys for next/back.
- Completion/skip is remembered per student (auth user metadata `tour_done_at`), so it doesn't
  auto-start again on other devices.

**Out of scope**

- Video tutorials; tours for admin pages.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | A new student (no `tour_done_at`) sees the tour start automatically on first sign-in to home (after the subjects form is closed); existing students don't, unless they choose "Take the tour". |
| AC-2 | The tour covers the steps listed above, spotlighting the real element with a short title and 1–2 sentence explanation; steps whose target isn't available are skipped or shown as a centred card with an explanation. |
| AC-3 | It moves between home, dashboard and the student's first class page when a step needs it, and returns the student where they started when finished or skipped. |
| AC-4 | Next/Back/Skip, step counter, Esc, arrow keys; focus is trapped in the tooltip and returned afterwards; screen readers announce each step. |
| AC-5 | Finishing or skipping saves `tour_done_at` on the account; "Take the tour" in the account menu (desktop + mobile) and on the profile page restarts it any time. |
| AC-6 | Works in light/dark, at 390 px (tooltips reposition to fit, never off-screen) and with reduced motion (no spotlight animation); doesn't break the class card transition, offline mode or other dialogs. |
| AC-7 | No new heavy dependency unless justified (a small custom implementation is preferred); typecheck, unit tests (step filtering/ordering, persistence) and build pass. |

## 6. Design / technical notes

`src/components/GuidedTour.tsx` + `src/lib/tour-steps.ts` (pure step list + filtering); mount in
`__root.tsx` or the authenticated layout; targets via `data-tour="…"` attributes added to the
relevant elements (no behaviour change). Theme tokens, motion tokens.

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
| 2026-12-07T22:58:10Z | Requirement analyst | Requirement created | Guided tour for new users |
| 2026-12-07T22:59:07Z | Requirement analyst | Requirement ready for build | 7 ACs; first-login coach-mark tour, replayable |
| 2026-12-07T22:59:07Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |

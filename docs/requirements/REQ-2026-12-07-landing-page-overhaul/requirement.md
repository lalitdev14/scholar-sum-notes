# REQ-2026-12-07-landing-page-overhaul: Landing page overhaul

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-07-landing-page-overhaul            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-07          |
| Branch       | `claude/landing-overhaul` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> overhaul the main landing page it does not reflect what this website is

## 2. Problem / goal

The public landing page (`src/components/LandingBold.tsx`, signed-out visitors) still describes
an early version: a "Data Structures CS-221" mock, generic steps and three features. It doesn't
reflect what LectureLoop is now. The product owner asked to **overhaul the landing page** so it
shows the real product.

## 3. Scope

**In scope:** a redesigned landing page that accurately shows LectureLoop today:
- **Hero:** "Your own notes for every NYU class — next to the slides, summarized by AI" (or
  similar), primary CTA "Get started free" / "Sign in with your NYU email", secondary "Take a
  look" (scroll to the product tour section).
- **Product preview:** a realistic mock of the class page (subject header with flip class timer,
  notes editor with Type/Handwrite/Transcribe tabs, slides with handwriting and a laser trail,
  AI summary) built from real UI pieces/styles (no fake numbers or testimonials).
- **Feature sections** (each with a short headline, one sentence and a small visual):
  1. Set up your semester in a minute — NYU class search by school, or import your Albert
     class calendar (.ics).
  2. Notes next to the slides — type, or handwrite with Apple Pencil on PDF/PowerPoint slides;
     highlighter and laser pointer.
  3. AI summaries of *your* notes; export to Word/PDF.
  4. Record and transcribe lectures, with a sound check; transcripts improved from the audio.
  5. Never miss a class — next-lecture countdown, class timer, reminders 15 and 5 minutes before.
  6. Works offline — notes and slides save on the device and sync later.
  7. Private by default — your notes are only yours.
- **How it works** (3–4 steps reflecting the real flow), **FAQ** (Is it free? Plans: 3 free AI
  summaries a week; Is it only for NYU? Does it work on iPad? Offline? Privacy).
- **Final CTA** and the existing footer.
- Keep the bold brand look (ink, violet, lime), Space Grotesk headings, light and dark (via the
  theme toggle), fully responsive (390 px), fast (no heavy images; inline SVG/CSS mocks), good
  SEO meta (title, description, Open Graph) and accessibility (headings order, alt text,
  contrast).

**Out of scope:** pricing page changes, testimonials or user counts (none are real).

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | The hero states clearly what LectureLoop is (personal class notes next to slides + AI summaries, for NYU students) with primary and secondary CTAs; signed-in visitors still go to the app home as today. |
| AC-2 | A product preview shows the current class page (timer, notes tabs, slides with handwriting/laser, summary) using real styles; no fabricated metrics or testimonials. |
| AC-3 | Feature sections cover all seven features listed in scope with accurate copy (matching what the app actually does today, incl. plan limits). |
| AC-4 | "How it works" and an FAQ (≥ 5 questions) reflect the real flow and policies (NYU email sign-up, free tier limit, iPad/Apple Pencil, offline, privacy). |
| AC-5 | Responsive at 390/768/1280/1440 px with no horizontal scroll; light and dark both look right; reduced motion respected; Lighthouse-style basics: images have alt text, heading order is logical, contrast AA. |
| AC-6 | Page title/description/Open Graph tags updated to match; typecheck, tests and build pass; signed-in redirect and other public pages (about, plans, privacy) unaffected. |

## 6. Design / technical notes

Rework `src/components/LandingBold.tsx` (+ small presentational components if useful) and the
`/` route head; reuse `SplitFlap`, theme tokens and `bold-theme`. No new dependencies.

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
| 2026-12-07T22:58:10Z | Requirement analyst | Requirement created | Landing page overhaul |
| 2026-12-07T22:59:10Z | Requirement analyst | Requirement ready for build | 6 ACs; accurate hero, product preview, 7 features, FAQ |
| 2026-12-07T22:59:10Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |

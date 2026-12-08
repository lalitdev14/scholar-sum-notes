# REQ-2026-12-07-landing-page-overhaul: Landing page overhaul

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-07-landing-page-overhaul            |
| Status       | PR raised         |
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

Files: `src/components/LandingBold.tsx` (header + page), new `src/components/landing/LandingVisuals.tsx`
(inline CSS/SVG pictures), `src/routes/index.tsx` (head meta only; signed-in switch unchanged).

- **AC-1:** Hero h1 "Your own notes for every NYU class, next to the slides, summarized by AI." with
  a supporting sentence; primary CTA "Get started free" (→ `/auth`), secondary "Take a look" (→ `#tour`);
  note "Sign in with your NYU email · 3 free AI summaries a week · no card needed". Hero picture: the
  home "Next lecture" card with `SplitFlap` digits (demo countdown, frozen with reduced motion) and a
  "Class starts in 15 min" reminder. Signed-in logic in `index.tsx` untouched (still swaps to
  `AuthenticatedHeader` + `WelcomeHome`).
- **AC-2:** `#tour` "One page for each class": class page mock (PSYCH-UA 1 Introduction to Psychology)
  with subject header and compact split-flap class timer + progress bar, slide toolbar (pen,
  highlighter, laser, eraser, colours), a white lecture slide with pen ink, highlight and a laser trail
  (animated comet; static with reduced motion), notes with Type/Handwrite/Transcribe tabs, and an
  "AI summary of your notes" card with Word/PDF. Uses bold theme tokens; `role="img"` + descriptive
  `aria-label`. No metrics, user counts or testimonials anywhere.
- **AC-3:** `#features` bento grid of 7 cards (`landing-feature-*`): semester setup (NYU class search by
  school/program, Albert .ics import), notes next to slides (PDF/PPTX, Apple Pencil, highlighter,
  laser), AI summaries + Word/PDF export, record & transcribe (live level bars as sound check,
  "Improve with audio" when audio is saved), never miss a class (countdown, flip class timer,
  reminders 15 and 5 min), works offline (saved on device, syncs later), private by default. Free
  limit comes from `FREE_SUMMARIES_PER_WEEK` (3); Pro $4.99/month, up to 20 a day, from `PLANS`.
- **AC-4:** `#how` 4 steps (NYU email sign-up with @nyu.edu/@stern.nyu.edu → add classes → take notes
  → summarize/review). `#faq` 6 `<details>` questions (free/plans, NYU only, iPad/Apple Pencil,
  slide formats, offline, privacy) with links to /plans, /privacy, /contact; first one open.
- **AC-5:** Playwright (signed-out) at 390/768/1280/1440 in light and dark plus reduced motion: no
  horizontal scroll (scrollWidth = clientWidth), no console errors, heading order h1 → h2 → h3, no
  `<img>` (mocks are inline SVG/CSS; meaningful ones have `aria-label`, decorative `aria-hidden`).
  All colours via bold tokens, so the page follows the header theme toggle (verified: main bg
  switches #f4f4f1 → #0f0f15). Reduced motion: laser/level-bar/ink animations computed `none`,
  countdown frozen. Header at <640 px shows logo, Beta, theme toggle and Sign in ("Get started" from
  sm up; hero CTA covers mobile). Evidence: `evidence/dev-landing-{390,768,1280,1440}-{light,dark}.png`,
  `dev-landing-390-light-reduced.png`, `dev-landing-1440-dark-reduced.png`.
- **AC-6:** Title "LectureLoop — Your NYU class notes, next to the slides, summarized by AI", new
  description, og:title/description/site_name, twitter title/description. `tsc` passes, `bun test src`
  329 pass, `vite build` OK, eslint + prettier clean on changed files; /about, /plans, /privacy return 200.
- **Extra (product owner):** compact lime "Beta" pill next to the logo in the landing header, defined
  inline in `LandingBold.tsx` (no `BetaTag.tsx`, to avoid conflicting with the separate branch); the
  logo link's accessible name is "LectureLoop beta, home".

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
| 2026-12-07T23:09:13Z | Developer | Build complete | Landing overhaul + Beta tag; tsc, 329 tests, build pass; 10 dev screenshots |
| 2026-12-07T23:09:39Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

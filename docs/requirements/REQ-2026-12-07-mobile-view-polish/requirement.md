# REQ-2026-12-07-mobile-view-polish: Mobile view polish

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-07-mobile-view-polish            |
| Status       | PR raised         |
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

All changes are Tailwind classes in the components that render each screen. Phone-only rules use
the `max-sm:` variant (below 640 px), so the desktop classes are untouched; no new CSS, data or env
changes. `LandingBold.tsx`, `src/components/landing/*` and the guided tour were not touched (the
tour component is not on `preprod` yet; no `data-tour` attributes were changed).

**Shared building blocks (`src/components/ui`)**

- `button.tsx`: on phones `default`/`lg` buttons are 44 px tall, `sm` 40 px, `icon` 40×40. A
  `className` height override (e.g. `h-8`) still applies on desktop, because the phone size is a
  separate `max-sm:` class.
- `input.tsx`, `select.tsx`: 44 px tall on phones; inputs already use 16 px text below `md`,
  select triggers now use 16 px on phones.
- `tabs.tsx`: list 48 px / triggers at least 40 px on phones.
- `dialog.tsx`, `alert-dialog.tsx`: content is capped at `100dvh − 2rem` with internal scroll,
  inset 12 px from the screen edges with rounded corners on phones; the close button is a 40×40
  target; the footer (primary action) is sticky at the bottom of the dialog on phones, with
  safe-area bottom padding.
- `sheet.tsx`: internal scroll; side sheets pad for the top/bottom safe areas; bottom sheets are
  capped at 85 dvh.

**Per screen**

- Root (`__root.tsx`): viewport meta now has `viewport-fit=cover` so `env(safe-area-inset-*)` works.
- Authenticated header + mobile menu: header pads for the notch (`safe-area-inset-top/left/right`);
  slightly tighter vertical padding on phones; logo, theme toggle and menu button are ≥ 40 px;
  menu links/Sign out are 44 px; the sheet's top block and bottom pad for safe areas. The
  page-specific badge (class code) is hidden on phones so the logo isn't squeezed; the class page
  shows the code itself on phones.
- Public headers (about, contact, plans, legal pages, sign-in): top safe-area padding; 40 px logo,
  toggle and Sign in targets on phones. Footer: 40 px links and bottom safe-area padding.
- App home (`WelcomeHome`, `NextLectureCard`): fixed the horizontal overflow (the "Continue where
  you left off" card had no `min-w-0`, so a long class title widened the page to ~926 px); the
  title wraps to two lines on phones; "My subjects" chip and "Change sections" are 40 px targets.
- Dashboard: class cards stack in one column with 20 px padding; on phones the code badge and
  remove button sit on their own row above the title, so long titles wrap (2 lines) instead of
  truncating to a few letters; the professor line truncates on phones.
- Class page: title wraps to 2 lines on phones; professor truncates and the term never wraps;
  class code badge in the header meta on phones; back button 40×40; "Summarize my notes" is a
  full-width 44 px button on phones; "Set class times" is a 40 px target. New sticky
  **My notes | Slides & summary** switcher (phones/tablets only, below the desktop breakpoint) in
  `AdjustableClassWorkspace`, so the student can jump between the stacked notes and slides panels.
  Type editor toolbar (`NoteEditor`): one row that scrolls sideways on phones, 40 px buttons,
  16 px selects. Handwrite toolbar (`HandwritingNotebook`): one row that scrolls inside its bar on
  phones, 40 px tool buttons, colour/thickness and paper controls; full-screen mode pads for the
  safe areas. Slide viewer (`LectureSlideViewer`): phone height follows the width
  (`min(60dvh, 56vw + 10rem)`) instead of a fixed 60vh; zoom/laser bar is capped to the slide
  width and scrolls inside itself (the laser colours used to be cut off); 40 px zoom, AI overview
  and bookmark targets; laser colour swatches 40 px (`LaserOverlay`). Deck tabs and Slides/Summary
  tabs are 40 px. Transcribe (`AudioTranscriber`): 44 px, 16 px selects; "Save audio" label is a
  40 px target.
- Notes: fixed horizontal overflow (the folder tree column had no `min-w-0`; page was 665 px wide
  at 360); tree rows and expand chevrons are 40 px on phones; PDF Studio full screen pads for
  safe areas.
- Profile / avatar upload: text links ("Upload photo", "Set school and program", "Manage
  reminders", …) are 40 px tall on phones; crop dialog zoom buttons 40×40; footer stays visible.
- Dialogs: subjects/semester search, class times (section picker), Albert `.ics` import, upgrade,
  delete confirmations, avatar crop, mobile menu, all fit the viewport with internal scroll
  (`dvh`); `UpgradeDialog` and `NotebookViewer` switched from `vh` to `dvh`.
- Sign-in, confirm-email, reset-password, contact: 40 px logo/links; contact topic select 44 px /
  16 px on phones; "Forgot password?" is a 40 px target.

**How each AC is met**

| AC | How |
| -- | --- |
| AC-1 | Automated check (Playwright, mocked Supabase) on every in-scope page and dialog at 360/390/430 px, light and dark: `scrollWidth == viewport` and no element extends past the viewport (outside a scroll container). Fixed the two real overflows (home, notes). |
| AC-2 | Same check finds no interactive control below 40×40 px on phones (inline text links inside paragraphs excepted; checkboxes measured by their label). Primary buttons (`default`/`lg`, Summarize) are 44 px. |
| AC-3 | Class header: title wraps to 2 lines, professor truncates, term/time/clock on their own lines; sticky notes/slides switcher. |
| AC-4 | Slide viewer fits the card width; handwriting, editor and zoom/laser bars are single rows that scroll inside their bar on phones. |
| AC-5 | Dialog/alert content capped at `100dvh − 2rem` (or the dialog's own `dvh` cap) with internal scroll; sticky footer keeps the primary action visible. |
| AC-6 | Inputs 16 px below `md` (existing), selects (shadcn and native ones in editor, transcriber, notebook, contact) 16 px on phones; the check finds no text field under 16 px. |
| AC-7 | `viewport-fit=cover`; header, public headers, mobile menu sheet, full-screen notebook / PDF Studio, footer and dialog footers use `env(safe-area-inset-*)`. |
| AC-8 | Dashboard cards single column, 20 px padding, title/badge rows reflowed; next-lecture card and flip clock fit at 360 px (no overflow). |
| AC-9 | Pixel diff of every page at 1280 and 1024 px before vs after: identical apart from the live clock / time-of-day greeting; one incidental change on the class header (the term no longer wraps under the professor; the professor name truncates). |
| AC-10 | `bun run typecheck`, `bun test src` (329 pass), `bun run build`, prettier and eslint (no new warnings) pass. |

**Notes / not done**

- "Sound check" dialog: not on `preprod` at build time, so nothing to change.
- Pre-existing at 1024 px (unchanged): the class code badge in the header can overlap the
  "Feedback" nav link; desktop is out of scope for this requirement.
- Evidence (developer screenshots): `evidence/dev-mobile-*.png`.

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
| 2026-12-08T00:04:54Z | Developer | Build complete | 34 files: phone-only (max-sm) tap targets/16px fields in ui primitives, dvh dialogs with sticky footers, safe-area insets + viewport-fit=cover, fixed home/notes overflow, class header/toolbars/switcher, dashboard cards; Playwright audit clean at 360/390/430 light+dark; desktop pixel-identical at 1024/1280; typecheck, 329 tests, build pass |
| 2026-12-08T00:06:40Z | Developer | Merged open PR branches | Merged claude/beta-tag (#115) and claude/guided-tour (#117) to resolve conflicts; typecheck, 353 tests, build pass |

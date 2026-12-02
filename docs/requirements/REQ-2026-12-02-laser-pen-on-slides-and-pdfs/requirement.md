# REQ-2026-12-02-laser-pen-on-slides-and-pdfs: Laser pen on slides and PDFs

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-02-laser-pen-on-slides-and-pdfs            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-02          |
| Branch       | `claude/laser-pen` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> Add a laser pen to highlight anything while working on slides or pdf

## 2. Problem / goal

While studying or presenting slides, students want to point at or circle something
temporarily without leaving ink. The product owner asked for a **laser pen to highlight
anything while working on slides or PDFs**.

## 3. Scope

**In scope**

- A **Laser** tool (red glowing dot + trail) in:
  - the handwriting toolbar (notebook pages and "Write on slide" pages), next to Pen /
    Highlighter / Eraser / Hand;
  - the Slides panel PDF/slide viewer (including full-screen / pop-out view), as a toggle
    button next to zoom.
- Drawing with the laser shows a glowing stroke that **fades out about 1 second after the pen
  or mouse stops**; it is never saved, exported, synced or added to undo history.
- Works with Apple Pencil/stylus, touch and mouse; with a mouse, the trail follows while the
  button is held, and a hovering dot shows where the pointer is.
- Colour choice: red (default), green, blue/violet, yellow; remembered on the device.
- Keyboard: `L` toggles the laser in the viewer/notebook when focus isn't in a text field;
  `Esc` turns it off.
- Reduced motion: no glow animation; the trail disappears without a long fade.

**Out of scope**

- Sharing the laser with other people (no live presenting to others).

## 4. User stories

- As a student, I want to point at part of a slide while explaining it to myself or a friend,
  without marking the slide.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | A Laser tool appears in the handwriting toolbar and a laser toggle in the Slides viewer (normal and full-screen/pop-out), with an icon, tooltip "Laser pointer (L)" and pressed state. |
| AC-2 | With the laser on, drawing shows a smooth glowing trail on top of the slide/page that fades and disappears about 1 s after the last movement; multiple strokes fade independently. |
| AC-3 | Laser strokes are never saved to the page, never appear in exports/PDF downloads or AI conversions, are not synced offline, and don't create undo steps; other tools' ink is untouched. |
| AC-4 | Works with pen (pressure ignored), touch (single finger draws; two-finger pinch/pan still zooms/pans) and mouse (trail while held, hover dot when not). |
| AC-5 | Four colours (red default, green, violet, yellow) selectable; the choice is remembered on the device. |
| AC-6 | `L` toggles the laser and `Esc` turns it off when focus isn't in a text input; turning it off restores the previous tool. |
| AC-7 | Reduced motion: no glow pulse; trail removed quickly. Smooth at 60 fps on an iPad-class device (rendering on its own overlay canvas with requestAnimationFrame). |
| AC-8 | Light/dark, 390 px, accessible labels; typecheck, unit tests (trail fade/expiry logic) and build pass; no regressions in handwriting, slides viewer, zoom/pan. |

## 6. Design / technical notes

- A reusable `LaserOverlay` (overlay `<canvas>` above the slide/page, pointer events, rAF loop,
  points with timestamps; drop points older than the fade time) in `src/components/`, with pure
  helpers in `src/lib/laser.ts` (+ tests).
- Integrate in `HandwritingNotebook.tsx` (tool union gets `"laser"`) and
  `LectureSlideViewer.tsx` (toggle + overlay over the rendered page).
- Theme tokens, motion tokens; no new dependency.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

**Files**: `src/lib/laser.ts` (+ `laser.test.ts`, 12 tests), new `src/components/LaserOverlay.tsx`,
`src/components/HandwritingNotebook.tsx`, `src/components/LectureSlideViewer.tsx`. No new dependency.

- **AC-1**: Handwriting toolbar gets a **Laser** tool (Crosshair icon) after Pen / Highlighter /
  Eraser / Move; the Slides viewer gets a laser toggle in the zoom pill. Both: `aria-label="Laser
  pointer"`, tooltip "Laser pointer (L)", `aria-pressed`. The viewer is the same component in the
  full-screen notebook's slides panel, so the toggle is there too.
- **AC-2**: `LaserOverlay` is a transparent `<canvas>` over the page/slide that draws a smooth
  (quadratic-midpoint) glowing trail with timestamped points. A stroke stays fully visible while
  held and for 0.2 s after the last movement, then fades over 1 s (gone ~1.2 s after it stops).
  Each stroke has its own clock, so several strokes fade independently.
- **AC-3**: The laser never creates a `Stroke`: in the notebook, laser pointers only feed the
  overlay (no `drawingRef`, no `updatePage`, so no save, PDF export, conversion, offline draft or
  undo entry). The overlay is unmounted when the tool is off. Verified: page strokes 1 → 1.
- **AC-4**: Pressure ignored. Notebook: existing palm rejection, pen-wins and two-finger
  pinch/pan untouched (a second finger cancels the trail); with the laser a single finger points
  even after a pencil was used. Viewer: pointer events on the slide area forward to the overlay
  (mouse button / pen / one finger); a second finger ends the trail and the existing pinch zoom
  works (now also pans with two fingers); wheel and ⌘-scroll unchanged. Mouse/pen hover shows the dot.
- **AC-5**: Red (default), green, violet, yellow radios (`aria-label="Laser colour …"`) appear when
  the laser is on; stored in `localStorage["lectureloop:laser-color"]` and shared live between the
  notebook and the viewer.
- **AC-6**: `useLaserHotkey`: `L` toggles, `Esc` turns off (capture phase, so Esc doesn't also exit
  full screen), ignored in inputs/textareas/contenteditable or with modifiers. Keys go to the laser
  last used/focused (slides inside full screen win). Turning off restores the previous notebook tool.
- **AC-7**: rAF loop only while something is visible; DPR-sized canvas. Reduced motion: no glow
  pulse, trail removed 0.35 s after it stops with an 80 ms fade.
- **AC-8**: Checked at 1280 light and 390 dark in Playwright against a production build with a
  mocked backend (`evidence/dev-laser.png`, `evidence/dev-laser-slides.png`): trail visible, gone
  after ~1.2 s, strokes unchanged, Esc restores Pen, L toggles viewer, colour stored, no page
  errors. `bun run typecheck`, `bun test src` (265 pass), `bun run build` and prettier pass.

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
| 2026-12-02T15:27:54Z | Requirement analyst | Requirement created | Laser pen on slides and PDFs |
| 2026-12-02T15:27:54Z | Requirement analyst | Requirement ready for build | 8 ACs; temporary fading laser in notebook + slides viewer |
| 2026-12-02T15:27:54Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |
| 2026-12-02T15:35:05Z | Developer | Build complete | Laser tool in notebook + slides viewer (LaserOverlay, src/lib/laser.ts + 12 tests); typecheck, tests, build pass; Playwright evidence dev-laser.png |

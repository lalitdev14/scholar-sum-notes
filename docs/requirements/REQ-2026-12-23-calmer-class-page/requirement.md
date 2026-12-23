# REQ-2026-12-23-calmer-class-page: Calmer class page

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-calmer-class-page            |
| Status       | Ready for build |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/calmer-class-page` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> optimize this screen, it should hold the core functionality without looking cluttered

The owner sent a screenshot of the class page at 1440 x 900 (Type tab open beside a PDF deck).

## 2. Problem / goal

The page shows more than 40 controls at once: three lines of class details, a clock, four header
buttons, four notes buttons, a two-row formatting toolbar, deck tabs with cut-off names, and five
slide buttons plus a zoom bar that covers the slide's text. During a lecture a student needs to
write, see the slide, and reach the AI help. Everything else should be one click away, not on show.

## 3. Scope

**In scope:** the class page layout: header, notes panel, formatting toolbar, slides panel.

**Out of scope:** removing any feature; changing what any action does; the site header; the
handwriting and transcribe tools inside their tabs; colours, fonts and brand.

## 4. User stories

- As a student in a lecture, I see my notes and the slide, with as much room as possible.
- As a student, I still find export, history, sharing and delete quickly, with words, not only icons.

## 5. Acceptance criteria

| ID | Criterion |
| --- | --- |
| AC-1 | **Nothing is lost.** Every action on today's page can still be reached in at most two clicks and by keyboard, with the same behaviour, confirmations, disabled states, offline notes and tooltips. Section 7 lists where each one went. |
| AC-2 | **Header: one compact row from 1024 px up, at most 56 px high** (title, one quiet line of details below it, clock, actions). Details line: professor and class times. "Class done" is said once, not twice. The flip clock stays. |
| AC-3 | Header actions shown: Study (when available), Ask the tutor, Summarize my notes (the only filled button, with its "N left" count). A class menu ("Class options") next to the title holds: class times, mark class as done / undo, and show news. |
| AC-4 | **Notes panel: one row** with Type / Handwrite / Transcribe, the save status and a "Notes options" menu. The "Your notes" title stays for screen readers and the private lock stays visible. The menu holds Export (Word and PDF choices as today), Version history, Save now, and Delete notes last, separated and in red. |
| AC-5 | Typed notes save by themselves, so Save isn't shown on the Type tab, except as a clear "Try again" when saving failed. On the Handwrite tab a visible Save button stays, since handwriting isn't saved by itself. Ctrl/Cmd+S keeps working if it does today. |
| AC-6 | **Formatting toolbar: one row** at the default split on a 1280 px screen: undo, redo, text style, bold, italic, underline, highlight, bulleted list, numbered list, checklist, and "More formatting". More formatting opens a second row with the rest (size, strikethrough, colour, link, alignment, indents, quote, line, clear). Whether it is open is remembered on the device. In a narrower panel, buttons move into More instead of wrapping. |
| AC-7 | **Slides panel: one row** with Slides / Summary, the current deck, an "Add slides" menu (upload for me, share with class) and a "Slide options" menu (rename, open full size, bookmarks list, delete or remove or report, as the deck allows). With more than one deck, the deck name is a picker that shows full names, the Class badge and who shared it; with one deck it is plain text. |
| AC-8 | **Slide tools: one row under the slide**: page number (and arrows for PowerPoint), zoom, laser, AI overview, bookmark this page with the count. Zoom no longer covers the slide. |
| AC-9 | At 1440 x 900 with one PDF deck and the Type tab open, at most 28 controls are visible on the page below the site header (today's number is measured the same way and written in section 7), and the writing area and the slide are each at least 15% taller than today. |
| AC-10 | Phones (390 px): the same grouping, touch targets of at least 40 px, no horizontal page scroll, and formatting doesn't take more than one row. The writing area starts higher than today. |
| AC-11 | The guided tour, the class card transition, keyboard shortcuts, deep links from search and the version history, sync, offline and recording features keep working. Tour steps that point to a moved item point to the menu that holds it. |
| AC-12 | Menus are real menus: labelled, usable by keyboard, focus returns to the button when closed. Recording in progress stays visible from any tab. |
| AC-13 | Light and dark, reduced motion, 390 / 768 / 1024 / 1280 / 1440 / 1920 px. Typecheck, lint, tests and build pass. No database change. |

## 6. Design / technical notes

- Keep `AdjustableClassWorkspace` (desktop split) and the shared page container, see AGENTS.md.
- The class page file is about 2,500 lines. Put new menus and the deck picker in their own small
  components instead of growing it. Keep today's lazy loading.
- Keep saving, syncing and upload logic untouched: this is a layout change.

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
| 2026-12-23T19:37:10Z | Requirement analyst | Requirement created | Calmer class page |
| 2026-12-23T19:37:10Z | Requirement analyst | Requirement written | Keep every feature, show only what a lecture needs |

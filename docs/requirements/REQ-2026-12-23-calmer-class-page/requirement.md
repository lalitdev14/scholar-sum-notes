# REQ-2026-12-23-calmer-class-page: Calmer class page

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-calmer-class-page            |
| Status       | In build |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/calmer-class-page` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> optimize this screen, it should hold the core functionality without looking cluttered

The owner sent a screenshot of the class page at 1440 x 900 (Type tab open beside a PDF deck).

Added while it was being built (AC-14 to AC-20):

> add the full screen mode to text notes as well, based on the device respective control pop up and
> other should hide, can be called by a button, floating controls for ipad, if i am using a hand
> written mode using stylus it should show me only control of that

And (AC-21):

> also i have noticed in ipad chrome and safari have alignment issue, fix that also

Asked on which page: "On every page".

## 2. Problem / goal

The page shows more than 40 controls at once: three lines of class details, a clock, four header
buttons, four notes buttons, a two-row formatting toolbar, deck tabs with cut-off names, and five
slide buttons plus a zoom bar that covers the slide's text. During a lecture a student needs to
write, see the slide, and reach the AI help. Everything else should be one click away, not on show.

## 3. Scope

**In scope:** the class page layout: header, notes panel, formatting toolbar, slides panel. Full
screen for typed and handwritten notes, with its floating toolbar. The iPad layout of every page.

**Out of scope:** removing any feature; changing what any action does; what the
site header holds; the transcribe tools; the handwriting tools outside full screen; drawing, saving
and palm rejection; colours, fonts and brand.

## 4. User stories

- As a student in a lecture, I see my notes and the slide, with as much room as possible.
- As a student, I still find export, history, sharing and delete quickly, with words, not only icons.
- As a student, I type or handwrite over the whole screen and see only the tools I am using.
- As a student with an iPad, I put the tools where my hand isn't, and my palm never presses them.
- As a student with an iPad, every page lines up, in both orientations and in split view.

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
| AC-14 | **Full screen for typed notes.** A visible, labelled "Full screen" button on the notes panel (Type tab) opens the typed notes over the whole window, like full-screen handwriting (the overlay alone on touch devices, the browser's full screen on computers when allowed). Handwrite keeps its button in the matching place. Esc or "Exit full screen" leaves. It is the same editor and saver: cursor, undo history, unsaved text, autosave, sync and a running recording are kept. Comfortable line length and text size. The save status and recording indicator stay visible, small. |
| AC-15 | **Only the current mode's controls.** In full screen the site header, class header and the other mode's tools are hidden. Typing shows formatting only; handwriting shows pen tools only (pen, highlighter, eraser, colour, thickness, undo, redo, page, save, and what is needed to leave). A small Type / Handwrite switch moves between modes without leaving, and the controls change with it. "Show slides" is available in both modes and off by default for typing. |
| AC-16 | **Computer.** One slim floating bar. It fades out while typing and returns when the mouse moves, on focus, or when text is selected. All its actions work by keyboard, and it is never hidden while it has focus, a menu is open, or a screen reader or keyboard user needs it. |
| AC-17 | **iPad and other touch devices.** A floating rounded toolbar, targets of at least 44 px, dragged to the top, bottom, left or right edge, where it snaps; the place is remembered on the device. With the on-screen keyboard open the typing toolbar sits just above it and never covers the line being written. A collapse button shrinks it to one small button. Safe areas and rotation are respected. A "Move toolbar" menu does the same by keyboard. |
| AC-18 | **Stylus.** In full-screen handwriting, a pen shows only the pen toolbar. It fades to nearly clear and lets strokes pass while the pen draws, and comes back when the pen lifts for a moment. Palm rejection, pen-only drawing after a stylus was used, finger pan and pinch, and the laser stay as they are; the palm can't press or drag the toolbar while the pen is down. |
| AC-19 | **What is being used decides, not the device's name:** the type of the last pointer, and (pointer: coarse) at the start. An iPad with a trackpad and a touch laptop get sensible controls and can switch while in use. |
| AC-20 | **Phones:** full-screen typing works with a one-row scrolling toolbar above the keyboard. Reduced motion: show and hide only. Light and dark, portrait and landscape at 820 x 1180, 1180 x 820, 1024 x 1366, 390 x 844 and 1440 x 900. |
| AC-21 | **iPad layout, every page.** At 744 x 1133, 820 x 1180 and 1024 x 1366, each also rotated, and in split view about 507 and 678 px wide: no sideways page scroll, nothing overlapping, cut off or wrapped awkwardly, and header, titles and panels share one left and right edge. Pages: site header, home, dashboard, class page (Type, Handwrite, Transcribe, Slides, Summary), My notes with PDF Studio, Study, Plans, Profile, sign-in. Focusing a field doesn't zoom or shift the page, and the layout is right again after rotating and after the keyboard closes. Pinch zoom stays possible. |

## 6. Design / technical notes

- Keep `AdjustableClassWorkspace` (desktop split) and the shared page container, see AGENTS.md.
- The class page file is about 2,500 lines. Put new menus and the deck picker in their own small
  components instead of growing it. Keep today's lazy loading.
- Keep saving, syncing and upload logic untouched: this is a layout change.

## 7. Build summary (developer)

### 7.1 Before and after (AC-9, AC-10)

Measured with the same script, on the same made-up class (one PDF deck, Type tab, topic news hidden
as in the owner's screenshot). "Controls" counts everything that can be clicked, chosen or typed in
that is on screen below the site header; the notes text itself and the bar between the panels are
left out.

| Size | Controls | Class header | Writing area | Slide |
| --- | --- | --- | --- | --- |
| 1440 x 900 | 52 → **28** | 90 → **44** px | 492 → **623** px (+27%) | 560 → **645** px (+15%) |
| 1280 x 800 | 52 → 28 | 90 → 44 px | 352 → 523 px (+49%) | 460 → 545 px (+18%) |
| 1024 x 768, two decks | 49 → 26 | 120 → 44 px | 246 → 491 px (+100%) | 360 → 477 px (+33%) |
| 390 x 844 | 21 → 17 | 289 → 122 px | starts at 745 → **402** px | 378 → 378 px |

- The whole page now fits the window at 1024 px and wider: today's was 61 px taller at 1440 x 900, so
  the slide tools were cut off.
- With topic news showing (1440 x 900) the numbers are 52 → 33 controls (five belong to the news),
  writing area 492 → 571 px (+16%) and slide 560 → 593 px (+6%): the news takes its room from the
  panels instead of pushing the page down.
- The full-screen button (AC-14) adds one control: 29 with it.

### 7.2 Where each action went (AC-1)

| Action | Today | Now |
| --- | --- | --- |
| Back to dashboard | Header, text link | Header, arrow (same name for screen readers) |
| Class times | Header button, and a link by the clock | Class options menu |
| My final is done / Undo | Header | Class options menu; the details line says "Class done · date" once |
| Show topic news | Header button | Class options menu (while the news is hidden) |
| Study, Ask the tutor, Summarize my notes | Header | Header |
| Type / Handwrite / Transcribe | Notes panel, second row | Notes panel, same row as everything else |
| Private lock, save status | Notes panel | Notes panel |
| Export notes, summary, both (Word, PDF) | Export button | Notes options menu, a Word and a PDF button per row |
| Export current / latest saved notebook | Export button | Notes options menu |
| Save | Button on every tab | Type: saves by itself, "Save now" in Notes options, "Try again" when saving failed. Handwrite: button |
| Version history | Button | Notes options menu |
| Delete notes | Button | Notes options menu, last and red, asks as before |
| Undo, redo, text style, bold, italic, underline, highlight, lists, checklist | Toolbar | Toolbar, one row |
| Size, strikethrough, colour, link, alignment, indents, quote, line, clear | Toolbar | More formatting (second row; on phones it swaps the row) |
| Slides / Summary, Regenerate | Slides panel | Slides panel |
| Upload slides | "Add slides" button | Add slides menu, "Upload for me" |
| Share with class | Button | Add slides menu |
| Choose a deck, who shared it | Row of cut-off tabs | Deck picker with full names (plain text for one deck) |
| Rename, open full size | Buttons | Slide options menu |
| Bookmarks list | Button under the slide | Slide options menu, with the number |
| Delete slides, remove for the class, report | Buttons | Slide options menu, last |
| Page number, previous / next | Under the slide | Under the slide |
| Zoom out, in, fit | Bar over the slide | Zoom level under the slide opens them, and stays open |
| Laser (and L), AI overview, bookmark this page | Under / over the slide | Under the slide |

### 7.3 What was built

- `src/components/class/`: `ClassHeader`, `ClassOptionsMenu`, `NotesOptionsMenu`, `SaveButton`,
  `NoteToolbar`, `DeckPicker`, `SlideMenus`, and `menu-action` (menus give the focus back).
- The page is as tall as the window from 1024 px up and the panels take what the headers leave, so
  no height is hard-coded any more. A very short window scrolls.
- `NoteHistoryButton` became the hook `use-note-history`: the panel still loads when first opened.
- Dialogs opened from a menu give the focus back to the button (`use-return-focus`); the shared
  dialogs did this only for their own triggers, so every page gains it.
- "Try again" also shows when the notes are kept on the device but could not be sent. It calls the
  offline queue's existing "try now" (`retrySync`); saving and syncing themselves are unchanged.
- Tour texts for the notes and the class timer name the ⋯ menus.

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
| 2026-12-23T20:26:16Z | Developer | Measured today's page | 52 controls, writing area 492 px, slide 560 px at 1440 x 900; before screenshots in evidence/ |
| 2026-12-23T20:26:16Z | Developer | Built AC-1 to AC-13 | 28 controls, writing area 623 px (+27%), slide 645 px (+15%); every action clicked through with made-up data |
| 2026-12-23T20:42:15Z | Requirement analyst | Scope added: AC-14 to AC-20 | Full screen for typed notes and one floating toolbar per mode, in the owner's words |
| 2026-12-23T20:42:15Z | Requirement analyst | Scope added: AC-21 | iPad layout on every page, in the owner's words |

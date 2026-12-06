# REQ-2026-12-06-class-timer-centred-in-the-header: Class timer centred in the header

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-06-class-timer-centred-in-the-header            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-06          |
| Branch       | `claude/timer-center` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> make this clock in center (class page header timer)

## 2. Problem / goal

On the class page header the class timer (clock + flip countdown + "Next: …") sits inline after
the professor and class times, on the second line, left-aligned. The product owner wants the
**clock in the centre** of the header.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | On desktop/tablet (≥ md), the timer (current time + flip digits + its label/progress bar) is horizontally centred in the header, between the title block (left) and the Summarize button (right), vertically centred on the header; the title block keeps subject on line 1 and professor · semester · times on line 2. |
| AC-2 | The timer stays exactly centred relative to the page width (not just the free space) when there is room; if the title is long and would collide, it falls back to sitting between them without overlapping (no overlap at any width ≥ md). |
| AC-3 | On phones (< md) the timer stays on its own line under the title block, centred. |
| AC-4 | All timer states (during with progress bar, before with days group, no times link, term over) look right centred; light/dark; no horizontal scroll at 390 px; card → class morph still lands on the header. |
| AC-5 | Typecheck, tests and build pass. |

## 6. Design / technical notes

`src/routes/_authenticated/class.$classId.tsx` header: a 3-column grid (`1fr auto 1fr`) on md+
with the timer in the middle column, title left, actions right-aligned; stacked on mobile.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

Changed `src/routes/_authenticated/class.$classId.tsx` (header only; `ClassTimer` itself unchanged).

- **AC-1:** the header (still the `data-class-morph="header"` element) is a grid on md+ with
  columns `minmax(15rem,1fr) auto minmax(max-content,1fr)`, `items-center`. Column 1: back button +
  subject (line 1) and professor · term · times (line 2). Column 2: the timer, centred, rows
  centred when they wrap. Column 3: Summarize, right-aligned. The "Dashboard" label on the back
  button is icon-only from md to 1399 px so line 2 fits beside the centred timer.
- **AC-2:** the two side columns share the free space equally, so the timer centre equals the
  header centre (measured 0 px off at 1440/1280/1024/768 for the during state, also before at
  1280, no-times, term over at 1280, and a long title — which truncates). When the timer is wide
  (before state at 768, term over at 768) the side minimums win and it shifts by up to ~27 px and
  wraps, never overlapping (checked by bounding boxes).
- **AC-3:** below md the header is a column: title block, timer on its own line centred (0 px off at
  390), then Summarize.
- **AC-4:** during (progress bar), before (days group), no times ("Set class times"), term over, light
  and dark, all checked at 390–1440; no horizontal scroll at 390; the view-transition style stays on
  the header element. Evidence: `evidence/dev-center-*.png` (23 shots; Playwright, mocked Supabase,
  fake clock; 161/161 checks passed).
- **AC-5:** `bun run typecheck`, `bun test src` (303 pass) and `bun run build` pass; prettier run.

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
| 2026-12-06T16:54:13Z | Requirement analyst | Requirement created | Class timer centred in the header |
| 2026-12-06T16:54:13Z | Requirement analyst | Requirement ready for build | 5 ACs; centre timer in header |
| 2026-12-06T16:54:14Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |
| 2026-12-06T16:59:56Z | Developer | Build complete | Timer centred via 3-col grid on md+; 161/161 Playwright checks at 1440-390, light/dark, all timer states, long title; typecheck/tests/build pass |

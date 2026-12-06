# REQ-2026-12-06-class-timer-centred-in-the-header: Class timer centred in the header

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-06-class-timer-centred-in-the-header            |
| Status       | Ready for build   |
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

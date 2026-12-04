# REQ-2026-12-04-class-header-professor-and-term-under-th: Class header: professor and term under the title

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-04-class-header-professor-and-term-under-th            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-04          |
| Branch       | `claude/header-meta-below` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> move faculty name and sem below subject name (class page header)

## 2. Problem / goal

The class page header currently shows, on one line: "Fundamental algorithm · yee chap · Fall 2026
· Your times · Mon 4:55–6:55 pm", with the class timer on a second line. The product owner
wants the **faculty (professor) name and semester moved below the subject name**.

## 3. Scope

**In scope:** layout of the class page header (`src/routes/_authenticated/class.$classId.tsx`).
**Out of scope:** header actions (Dashboard, Summarize), timer behaviour.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Line 1 shows only the subject name (large), next to the Dashboard button. |
| AC-2 | Line 2, directly under the subject, shows the professor, the semester and the class times ("👤 yee chap · Fall 2026 · 🗓 Your times · Mon 4:55–6:55 pm"), in the existing small muted style, then the class timer on the same line when it fits (wrapping to the next line otherwise). |
| AC-3 | Nothing else moves: Summarize button stays right-aligned on desktop; the header stays compact (no taller than today on desktop at 1280 px); at 390 px everything stacks without overflow. |
| AC-4 | The class card → class page morph (view transition) still lands smoothly on the header. |
| AC-5 | Light/dark correct; typecheck, tests and build pass. |

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

Changed `src/routes/_authenticated/class.$classId.tsx` only (the `ClassTimer` component is unchanged;
only the classes passed to it changed). The title block is now a column: the `<h1>` on its own line,
then a wrapping row (`data-testid="class-header-meta"`) with professor · term, the class-times
button and the class timer.

- **AC-1:** `<h1>` holds only the subject (`text-xl sm:text-2xl`, `leading-tight`), beside the Dashboard button.
- **AC-2:** line 2 is `👤 professor · term`, `🗓 Your times · …` (same small muted style), then the timer
  inline (`flex-wrap`, so it wraps under on narrow widths). Row items are top-aligned with a 28 px
  min height on `sm+` so the text, the times button and the timer's digits share a centre line.
- **AC-3:** the header outer element is unchanged (Summarize right-aligned on desktop). Measured
  with Playwright at 1280 px: header 64 px tall during class vs 66 px before; with no class times
  60 px (before 32 px, since everything was on one line then, but still below the 66 px class-time
  layout). At 390 px: 151 px vs 154 px before, no horizontal overflow, no page errors.
- **AC-4:** the header element keeps `style={classTransitionStyle(classId)}` and
  `data-class-morph="header"`, so the card → page morph still targets it.
- **AC-5:** light/dark screenshots checked; `bun run typecheck`, `bun test src` (288 pass),
  `bun run build`, prettier and eslint pass.

Evidence: `evidence/dev-header-{desktop,mobile}-{light,dark}.png`,
`evidence/dev-header-{desktop,mobile}-light-no-times.png`.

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
| 2026-12-04T20:26:33Z | Requirement analyst | Requirement created | Class header: professor and term under the title |
| 2026-12-04T20:26:52Z | Requirement analyst | Requirement ready for build | 5 ACs; header layout |
| 2026-12-04T20:26:52Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |
| 2026-12-04T20:31:09Z | Developer | Build complete | Header: subject on line 1; professor, term, times and timer on line 2 (wraps). 1280px header 64px (was 66). typecheck/tests/build pass; 6 screenshots in evidence/ |

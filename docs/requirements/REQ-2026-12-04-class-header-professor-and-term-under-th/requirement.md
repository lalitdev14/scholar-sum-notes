# REQ-2026-12-04-class-header-professor-and-term-under-th: Class header: professor and term under the title

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-04-class-header-professor-and-term-under-th            |
| Status       | Ready for build   |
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

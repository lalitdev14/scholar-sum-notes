# REQ-2026-12-23-back-to-notes-from-study: Back to notes from Study

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-back-to-notes-from-study            |
| Status       | PR raised |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/study-back-to-notes` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> when i open study mode, it gives no option to go back to the notes

## 2. Problem / goal

A class's study page only linked to the list of study classes. A student who opened it from their
notes had to use the browser's back button or find the class again.

## 3. Scope

**In scope:** the class study page, the practice test page and the end of a review.
**Out of scope:** the Study list page, and any change to cards, reviews or tests.

## 4. User stories

- As a student, I want to go straight back to my notes from Study, so that I don't lose my place.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | A class's study page shows "Back to notes" first, and it opens that class's page. "All study classes" still opens the list. |
| AC-2 | "Back to notes" is also on the practice test start and result pages, and at the end of a review. |
| AC-3 | It isn't shown while answering a test, because leaving would lose the answers. "Back to cards" and "Stop" stay as they are. |
| AC-4 | Works at 1280, 820 and 390 px without sideways scroll. No database change. |

## 6. Design / technical notes

One shared link, `BackToNotes` in `src/components/study/StudyPage.tsx`.

## 7. Build summary (developer)

Changed `StudyPage.tsx`, `ReviewSession.tsx`, `PracticeTest.tsx` and `study.$classId.tsx`. Checked
with made-up data: typecheck, lint, 852 unit tests, build, 21 new browser checks and the existing
Study suite (106). AC-3 was checked by reading the code.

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
| 2026-12-23T21:46:49Z | Requirement analyst | Requirement created | Back to notes from Study |
| 2026-12-23T21:49:17Z | Requirement analyst | Requirement written | Small navigation fix |
| 2026-12-23T21:49:17Z | Developer | Built and tested by the main session | Four files, no separate developer agent because the change is trivial |
| 2026-12-23T21:49:17Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

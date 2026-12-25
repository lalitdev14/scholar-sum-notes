# REQ-2026-12-24-personal-greeting-by-time-of-day: Personal greeting by time of day

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-24-personal-greeting-by-time-of-day            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-24          |
| Branch       | `claude/personal-greeting` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> when i am changing the theme its changing from morning to evening irrespective to time, make it personalized and according to the time, every one should get something related to their name or what course they are taking and what class they have that day, it should be random, after a good morning and good evening

## 2. Problem / goal

The greeting on Home followed the theme (Dark always said "Good evening") and was the same for everyone.

## 3. Scope

**In scope:** the greeting on the signed-in Home page and a personal line under it.

**Out of scope:** the campus picture (still night in Dark), the landing page, the dashboard greeting.

## 4. User stories

- As a student, I want Home to greet me by the time of day and mention my own classes, with something new on each visit.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Morning is 5 am to noon, afternoon noon to 5 pm, evening the rest, by the device's clock, in both themes |
| AC-2 | A line under the name is about today's classes or a course the student takes |
| AC-3 | The line is random on each visit and never the same twice in a row |
| AC-4 | It follows holidays, the end of the semester and "class done", and says "no classes today" only when every class has times |
| AC-5 | Students without classes get a general line |

## 6. Design / technical notes

Chosen in the browser from a fixed list of sentences: no AI, no cost, no database change. The last line is remembered on the device.

## 7. Build summary (developer)

See the pull request.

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
| 2026-12-24T15:32:44Z | Requirement analyst | Requirement created | Personal greeting by time of day |
| 2026-12-24T15:36:34Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR |

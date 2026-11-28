# REQ-2026-11-28-next-lecture-card-always-flip: Next lecture card always shows the flip countdown

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-11-28-next-lecture-card-always-flip            |
| Status       | In PM review      |
| Requested by | Product owner     |
| Created      | 2026-11-28          |
| Branch       | `claude/countdown-always-flip` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> both are different (the preview's split-flap countdown vs the live card, which shows 'Mon 4:55 pm' when the lecture is more than 24 h away)

## 2. Problem / goal

The approved motion preview (item 21) showed the "Next lecture" card as a split-flap countdown
("Algorithms starts in 00:23:09"). The built card (REQ-2026-11-26-next-lecture-countdown-from-nyu-section,
AC-6) only shows the flip digits when the lecture is within 24 hours; otherwise it shows plain
text ("Mon 4:55 pm"). Most of the week students see the plain text, so the product owner
reports the live card is different from the preview. The card should always show the
split-flap countdown, like the preview.

## 3. Scope

**In scope:** the home page "Next lecture" card's upcoming and "happening now" states.
**Out of scope:** how sections/times are picked; invite and "none" states; room numbers
(not available).

## 4. User stories

- As a student, I want to always see a ticking countdown to my next lecture, so that the home
  page shows at a glance how long I have.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Whenever there is an upcoming lecture, the card shows "<Class> starts in" with split-flap digits that tick every second, whatever the time until the lecture. |
| AC-2 | Under 24 h the digits are HH:MM:SS (as today). From 24 h on, a days group is added in front (e.g. flap digits "2" + "days", then HH:MM:SS); "1 day" singular. |
| AC-3 | The day and time of the lecture stay visible as a line under the digits, e.g. "Mon 4:55 pm · CS-101 · Your times · Mon 4:55–6:55 pm" (existing detail text). |
| AC-4 | "Happening now" shows "ends in" with flip digits; invite and "none" states unchanged. |
| AC-5 | Each digit flips only when it changes; with reduced motion digits change without flipping; screen-reader text is in words and updates at most once a minute. |
| AC-6 | Looks right in light and dark theme and at 390 px with no horizontal scroll (the days group may wrap above the clock on narrow screens). |
| AC-7 | Countdown values are correct in New York time across day boundaries and DST (unit-tested); typecheck, tests and build pass; no regressions in sections/manual times. |

## 6. Design / technical notes

`src/components/NextLectureCard.tsx`, `src/components/SplitFlap.tsx`, `src/lib/next-lecture.ts`
(+ tests). Visual reference: preview item 21 in
`/tmp/claude-0/-home-user/328e09d0-a29b-5026-9567-d9ce9f1dde90/scratchpad/motion-preview.html`.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

Commit d44beae on `claude/countdown-always-flip`. Files: `src/lib/next-lecture.ts`,
`src/components/NextLectureCard.tsx`, `src/lib/next-lecture.test.ts` (`SplitFlap.tsx` unchanged).

- **AC-1:** the separate plain-text "later" layout is gone; every upcoming lecture renders the
  countdown block (`next-lecture-countdown`): "<Class> starts in" + split-flap digits ticking
  every second. `data-status` stays `soon` (< 24 h) / `later` (>= 24 h) / `now`.
- **AC-2:** new `countdownParts(total)` → `{ days, clock }`. Under 24 h: HH:MM:SS only. From
  24 h (86 400 s) on: a days group (`next-lecture-days`: flap digits + label
  `next-lecture-days-label`, "day"/"days") in front of HH:MM:SS. Days are whole 24-hour periods
  of elapsed time.
- **AC-3:** `next-lecture-when` line under the digits: "Mon 4:55 pm · <code> · <section/Your
  times> · <meets>" (date added when more than 6 days away, as before).
- **AC-4:** "happening now" keeps "· happening now · ends in" with flips (MM:SS under an hour).
  Invite/none states untouched.
- **AC-5:** `SplitFlap` unchanged: per-digit flip only on change; reduced motion swaps without
  animation. Screen-reader text (`next-lecture-sr`) is "<Class> starts in 2 days 1 hour 35
  minutes, Mon 4:55 pm. <detail>." — `durationWords` now includes days and rounds up to the minute,
  so it changes at most once a minute.
- **AC-6:** digits row is `flex-wrap`; at 390 px the days group sits above the clock, scrollWidth
  = 390. Flap colours unchanged; text uses home theme tokens. Checked light/dark at 390 and
  1280 px and reduced motion with Playwright (mocked Supabase, `page.clock`); `evidence/dev-after.png`.
- **AC-7:** unit tests for days/hours split, singular label, words with days, crossing midnight,
  autumn DST (Sat 2 pm → Mon 2 pm = "2 days 01:00:00", 49 real h) and spring DST ("1 day
  23:00:00", 47 real h). Typecheck, `bun test src` (99 pass), build and prettier pass. Section
  picking / manual times code untouched.

## 8. Test summary (tester)

| Total | Pass | Fail | Blocked | Evidence             |
| ----- | ---- | ---- | ------- | -------------------- |
| 14    | 14   | 0    | 0       | `test-evidence.xlsx` |

Run against a local production build (`bun run build`, `node .output/server/index.mjs` on
port 8097) in Chromium via Playwright, with mocked Supabase and server functions, a test student
only, and `page.clock` set to New York times (mock lecture Mon 4:55–6:55 pm = day 0, 1015–1135).
TC-13 ran `bun test` under `TZ=UTC`, `TZ=Asia/Tokyo` and `TZ=America/New_York`, plus four extra
cases (A–D) written by the tester. Screenshots are in `evidence/TC-XX-*.png`.

Notes for the PM:

- TC-10: the screen-reader text rounds **up** to the minute. At 2 d 3 h 15 m 30 s it says
  "2 days 3 hours 16 minutes", while the test case's example says "15 minutes". The case only
  gives that wording as an example, and the text is in words and changes once a minute (at
  s 30 and s 90), so it is marked Pass. It is still a wording choice for the PM to accept.
- TC-11: in the light theme the "days" label and the detail line have 4.62:1 contrast. That
  passes WCAG AA (4.5:1), but only just.
- TC-03: at the 24 h boundary the days group goes away cleanly. At 1280 px the card height
  stays 187 px.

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
| 2026-11-28T22:09:52Z | Requirement analyst | Requirement created | Next lecture card always shows the flip countdown |
| 2026-11-28T22:10:26Z | Requirement analyst | Requirement ready for build | 7 ACs; always show flip countdown incl. days |
| 2026-11-28T22:11:18Z | Test master | Test cases written | 14 cases covering AC-1..AC-7 |
| 2026-11-28T22:15:46Z | Developer | Build complete | countdownParts + days flap group; card always split-flap (soon/later/now); SR words with days; tests for days split, midnight, DST; typecheck/test/build/prettier pass; dev-after.png |
| 2026-11-28T22:21:57Z | Tester | Tests executed | 14 passed, 0 failed, 0 blocked (local prod build :8097, mocked Supabase, page.clock NY times; TC-13 under TZ=UTC/Asia/Tokyo) |
| 2026-11-28T22:21:57Z | Tester | Evidence generated | test-evidence.xlsx with 35 screenshots in evidence/; status In PM review |

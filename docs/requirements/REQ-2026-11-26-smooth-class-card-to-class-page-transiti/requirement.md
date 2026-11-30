# REQ-2026-11-26-smooth-class-card-to-class-page-transiti: Smooth class card to class page transition

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-11-26-smooth-class-card-to-class-page-transiti            |
| Status       | PR raised |
| Requested by | Product owner     |
| Created      | 2026-11-26          |
| Branch       | `claude/class-open-transition` |
| PR           | https://github.com/lalitdev14/scholar-sum-notes/pull/87 |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> class card from dashboard opening into notes editor this trasnsition is not smooth , fix that

## 2. Problem / goal

Opening a class from the dashboard (or the home page) uses a View Transition that morphs the
class card into the class page header (REQ-2026-11-26-motion-and-micro-interactions, AC-11).
The product owner reports it is **not smooth**. Likely causes (to confirm by recording frames):
the tall card is stretched into a one-line header (snapshot images scaled to a very different
aspect ratio, text distorts); the class page's data is not loaded when the new snapshot is
taken, so the header shows a placeholder ("Class") and content pops in after the morph; the
whole-page cross-fade of a heavy page; hover tilt/lift transforms captured in the snapshot.

## 3. Scope

**In scope:** the dashboard → class page and home → class page open transition, and the
"Back to dashboard" transition. **Out of scope:** other animations; page content changes.

## 4. User stories

- As a student, I want opening a class to feel like one smooth motion, so that the app feels
  fast and polished.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Opening a class from a dashboard class card plays one continuous motion of about 300–450 ms: the card's box moves/resizes into the class header position with no visible stretching or squashing of text (text is not scaled non-uniformly) and no flash of an empty/white page. |
| AC-2 | When the transition ends, the class page header already shows the real class name and code (no "Class" placeholder swapping in afterwards); the rest of the page fades in without jumping layout during the transition. Class data is prefetched (e.g. on hover/focus/touch of the card) so it is ready when clicked. |
| AC-3 | The hover lift/tilt of the card does not cause a jump at the start of the transition. |
| AC-4 | The same applies when opening a class from the home page cards, and "Back to dashboard" morphs back smoothly. |
| AC-5 | If the class data is slow (> ~300 ms), navigation still happens promptly (no frozen click) and the page shows its normal loading state without a broken morph. |
| AC-6 | With reduced motion, navigation is instant or a short fade; browsers without View Transitions navigate normally. |
| AC-7 | No regressions in the class page, dashboard or home; typecheck, tests and build pass. |

## 6. Design / technical notes

- Files: `src/styles.css` (`::view-transition-*` rules near "18 · Class card ↔ class page
  header"), `src/routes/_authenticated/dashboard.tsx`, `src/components/WelcomeHome.tsx`,
  `src/routes/_authenticated/class.$classId.tsx`, `src/lib/motion.ts`.
- Options: give the card and header a shared *background* element for the morph and
  cross-fade their contents separately (`::view-transition-old/new(name)` with
  `height:100%; object-fit:cover/none`, short fades); remove tilt/hover transforms before the
  snapshot; prefetch the class query (`queryClient.prefetchQuery` / router `preload="intent"`
  with a loader using `ensureQueryData`) so the header is ready; keep the root cross-fade short.
- Verify by recording frames of the transition with Playwright (mocked session) before and
  after.

## 7. Build summary (developer)

**Reproduced** with a production build (`node .output/server/index.mjs`), a mocked session and
Supabase answered by Playwright mocks with +150 ms latency, recording every frame with the CDP
screencast (Chromium 1280×800). Before/after strips: `evidence/dev-before.png`,
`evidence/dev-after.png` (real speed) and `evidence/dev-after-slow4x.png` (animations slowed 4×).

**Root causes found (before):**

1. *Stretched snapshots* — the default View Transition scales the snapshots to the group's
   width: the ~400×200 card was blown up ~3× toward the full-width one-line header (text
   huge and overflowing), and the header snapshot was squashed at the start.
2. *Placeholder header* — the class query only started after the new page rendered, i.e.
   after the new snapshot: the morph landed on "Class", and the real name swapped in at
   ~630 ms (after the animation).
3. *Frozen click* — nothing moved for ~215 ms after the click: the `_authenticated`
   `beforeLoad` called `supabase.auth.getUser()` (a network round trip) on every
   navigation, then the class page chunk was downloaded.
4. *White flash / ghosting* — the old page faded out in 140 ms while the new page faded in
   over 250 ms, so the page (and the purple app bar) washed out toward white mid-way.
5. *Other cards on top* — every card has its own transition name, so the other cards were
   separate layers lingering above the new page.
6. *Hover tilt/lift* captured in the card's start transform.

**Fixes per AC:**

- **AC-1** — Card and header get the `class-morph` view-transition class
  (`classTransitionStyle` in `src/lib/motion.ts`). In `src/styles.css` (section 18) the
  old/new snapshots fill the group with `object-fit: none` (top-left), so text is never
  scaled; the group (the box) moves/resizes, the image pair clips them with rounded corners,
  and old/new cross-fade (old 60–300 ms, new 120–360 ms). A box is drawn behind them
  (`installClassMorph`, installed in `__root.tsx`): it starts with the card's own background,
  radius and a soft shadow and ends as the header (transparent), so the box visibly travels.
  Morph length 360 ms (`--motion-slow`); measured ready→finished ≈ 380 ms. The root: old page
  stays underneath (no animation) and the new page fades in over 180 ms (no white dip); the
  app bar has its own layer (`site-header`) and stays still; cards without a counterpart fade
  in 180 ms.
- **AC-2** — Class queries moved to `src/lib/class-queries.ts` (`classQueryOptions`,
  `myNoteQueryOptions`, same keys as before). Cards and the home links use
  `preload="intent"` (hover/focus/touchstart → prefetch class + note and the route chunk).
  The class route's `beforeLoad` waits for that data at most 300 ms (`waitAtMost`), so the
  header has the real name and code on the first frame. Measured: transition starts ~7 ms
  after the click (was ~215 ms); header shows "Database Systems" on landing.
- **AC-3** — Clicking a tilted card sets `data-opening`, which removes the tilt/hover lift
  (eased by the card's existing transition, so no snap), before the snapshot.
- **AC-4** — Home "Continue where you left off" card and "Your classes" rows use the same
  class/attributes and prefetch. "Back to dashboard" is `preload="intent"`; the dashboard's
  `beforeLoad` loads profile/enrollments/class cards (≤ 300 ms) so the header morphs back
  into the card (box grows from transparent to the card colour), also in dark mode.
- **AC-5** — Waiting is capped at 300 ms and never throws; with class data taking 1.5 s the
  transition starts at ~306 ms and the page shows its normal "Class" loading header, filled
  in when the data arrives. The auth gate now reuses a server check made in the last 60 s for
  the same access token (the local session is still required, so a signed-out visitor is
  still sent to sign in), so clicks don't wait for a network round trip.
- **AC-6** — Reduced motion: no View Transition is started at all — the class links and
  "Back to dashboard" pass `viewTransition={useViewTransitions()}` (`src/lib/motion.ts`,
  false under `prefers-reduced-motion`), so navigation is a plain instant swap with no old
  snapshot left on screen (fix after TC-11: before, the transition still ran with animations
  off and old layers showed for 2–3 frames; evidence `dev-reduced-dash.png`,
  `dev-reduced-home.png`, every frame after the click). Browsers
  without View Transitions navigate normally (router feature-detects); browsers without
  `view-transition-class` get the browser's default morph.
- **AC-7** — `bun run typecheck`, `bun test src` (94 pass, incl. new
  `src/lib/wait-at-most.test.ts`), `bun run build` pass; prettier/eslint clean on changed TS
  files (`src/styles.css` was not prettier-formatted before; only section 18 changed). No
  page errors or console errors in the recorded runs.

**Files:** `src/styles.css`, `src/lib/motion.ts`, `src/lib/class-queries.ts` (new),
`src/lib/wait-at-most.ts` (+ test, new), `src/routes/__root.tsx`,
`src/routes/_authenticated/route.tsx`, `src/routes/_authenticated/dashboard.tsx`,
`src/routes/_authenticated/class.$classId.tsx`, `src/components/WelcomeHome.tsx`,
`src/components/AuthenticatedHeader.tsx`.

## 8. Test summary (tester)

| Total | Pass | Fail | Blocked | Evidence             |
| ----- | ---- | ---- | ------- | -------------------- |
| 14    | 14   | 0    | 0       | `test-evidence.xlsx` |

Run on a local production build (`node .output/server/index.mjs`, port 8095) with Playwright
Chromium, mocked session and Supabase (+150 ms latency), CDP screencast frames and timings from a
wrapped `document.startViewTransition`. Frames were inspected by eye (contact sheets in `evidence/`).

- **Pass (AC-1–AC-5, AC-7, AC-6 without VT):** dashboard/home open: VT starts ~7 ms after the click,
  card box morph 360 ms (ready→finished ~380 ms, visible ~420–440 ms), one monotonic motion, text never
  scaled (`object-fit: none`), no blank/white frame (dark luminance stays 25–42); header has the real
  name on the first new frame (prefetch fires on hover/focus/touchstart), never "Class"; CLS 0.0004,
  boxes static. Back to dashboard morphs back in ~350–390 ms. Slow data (1–2 s): transition starts at
  306 ms, normal "Class" loading state, name fills in when data arrives. 390 px light/dark smooth, no
  horizontal scroll. Without View Transitions all navigations work, no errors. Typecheck, 94 tests and
  build pass; regression checks clean.
- **TC-11 (AC-6, reduced motion) — first run Fail, re-test Pass** (after fix 16b250d, build
  0b7c68d, 2026-11-28). First run: for ~2–3 frames old snapshots (the other class's card, the old
  card title, the dark "Continue" card box) were drawn over the new class page. Re-test: with reduced
  motion no View Transition is started at all; in every frame of dashboard→class, home Continue→class,
  home "Your classes" row→class and Back to dashboard (light and dark) the page swaps straight to the
  finished page — no stale layers, no doubled titles, no movement, no blank frame, no errors
  (`evidence/TC-11-R1…R5`).
- **Re-test regressions:** TC-01 (normal motion) still one 360 ms card-box morph, ~450 ms visible,
  unscaled text, real name on landing (`TC-01-R1…R3`); TC-12 (no View Transitions) all three
  navigations normal, no errors (`TC-12-R1…R3`). Click→ready was ~135–150 ms in the re-test container
  vs ~95–113 ms in the first run (fresh machine; the motion itself is unchanged).
- Notes for PM: TC-04 — the class code is shown in the app-bar pill, not in the page header row
  (present from the first new frame). TC-10 — before ~300 ms the only feedback is the card settling
  flat; the page change becomes visible at ~400 ms.

## 9. Product manager verification

| Field       | Value                 |
| ----------- | --------------------- |
| Decision    | Approved              |
| Verified by | Product manager agent |
| Date        | 2026-11-28            |

Checked against the user's complaint ("class card from dashboard opening into notes editor this
transition is not smooth") using the before/after frame strips (`dev-before.png`, `dev-after.png`,
`dev-after-slow4x.png`) and the tester's contact sheets (TC-01/R1–R3, TC-02, TC-03, TC-04, TC-07,
TC-08, TC-09, TC-10, TC-11/R1–R5, TC-13). Before: ~215 ms frozen click, the card blown up ~3x with
huge overflowing text, a washed-out half-white page with the other card floating on top, and the
header landing on "Class" until ~630 ms. After: one short card-box move into the header with
unscaled text, the page fading in over the old one with no white dip, and the real class name on
the first new frame. It now reads as one quick, continuous motion; the complaint is addressed.

Notes per acceptance criterion:

| AC   | Met? | Notes |
| ---- | ---- | ----- |
| AC-1 | Yes  | Card-box morph 360 ms (ready→finished ~380–400 ms, visible ~420–450 ms), one monotonic move (TC-01, R1). Text never scaled: snapshots `object-fit: none`, old/new text cross-fades at its own size (TC-02, `dev-after-slow4x.png`). No blank/white frame in light or dark (max flat share 0.55–0.57; dark luminance 25–42, white share 0) (TC-03). Click → first visible change ~95–150 ms (snapshot capture/render; VT starts ~7 ms) is well inside "promptly" and not perceived as a freeze; the card settles flat at ~17 ms as immediate feedback. |
| AC-2 | Yes  | Class + note prefetched on hover/focus/touchstart (TC-04, TC-06); header shows "Database Systems" from the first new frame, "Class" never seen. Class code is in the app-bar pill (visible from the first frame) rather than the header row — accepted, that is the existing page layout. CLS 0.0004, boxes static (TC-05). |
| AC-3 | Yes  | Tilted card eases flat and the morph starts from where it visibly was; no snap or rotation jump (TC-07). |
| AC-4 | Yes  | Home "Continue" card and "Your classes" rows morph the same way (~440 ms visible, real name on landing) (TC-08). "Back to dashboard" morphs header back into the card in ~350–390 ms, light/dark, no stuck tilt; browser Back fine (TC-09). 390 px light/dark both directions smooth, no horizontal scroll (TC-13). |
| AC-5 | Yes  | With 1–2 s data the wait is capped: VT starts ~306 ms, normal "Class" loading state, name fills in on arrival, no broken morph (TC-10). Only feedback before ~300–400 ms is the card settling flat — acceptable for the slow-network edge case; normal case is prefetched. Relies on the product owner's decision (2026-11-27) to reuse a server sign-in check from the last 60 s; accepted as recorded. |
| AC-6 | Yes  | Reduced motion: no View Transition at all, straight swap to the finished page, no stale layers (TC-11 re-test R1–R5; first run failed, fixed in 16b250d). No View Transitions: all navigations normal, no errors (TC-12, R1–R3). Known limitation accepted: browsers with View Transitions but without `view-transition-class` (some older Safari/Firefox) get the browser's default morph — still functional, smaller audience. |
| AC-7 | Yes  | Typecheck, 94 tests and build pass; class page, dashboard and home regression checks clean, no console errors (TC-14). |

Follow-ups (not blocking): consider a small pressed/loading cue on the card when the 300 ms data
wait is hit on slow networks; revisit the default-morph fallback once `view-transition-class`
support is wider.

## 10. Audit trail

Append rows with `node scripts/req/audit.mjs <folder> "<Role>" "<Action>" "<Details>"`.

| Time (UTC) | Role | Action | Details |
| ---------- | ---- | ------ | ------- |
| 2026-11-26T23:39:50Z | Requirement analyst | Requirement created | Smooth class card to class page transition |
| 2026-11-26T23:39:50Z | Requirement analyst | Requirement ready for build | 7 ACs |
| 2026-11-26T23:40:59Z | Test master | Test cases written | 14 cases covering AC-1..AC-7 |
| 2026-11-26T23:59:01Z | Developer | Build complete | Reproduced with CDP screencast frames (stretched snapshots, placeholder header, 215 ms frozen click from getUser per nav, root fade white dip, other cards on top, tilt). Fixed: unscaled morph box + cross-fade, prefetch on intent + 300 ms capped wait, auth check reuse, still app bar, tilt settle; typecheck/tests/build pass; evidence dev-before.png/dev-after.png |
| 2026-11-27T00:12:47Z | Product owner | Decision: keep 60 s sign-in check reuse | Route guard reuses a server getUser() check from the last 60 s for the same access token; data access still verified server-side (RLS / requireSupabaseAuth) |
| 2026-11-27T00:16:20Z | Tester | Tests executed | 14 run: 13 passed, 1 failed (TC-11 reduced motion: old snapshots - other class card / old card title - drawn over the class page for ~2-3 frames). Local prod build :8095, Playwright Chromium, mocks only |
| 2026-11-27T00:16:20Z | Tester | Evidence generated | 35 PNGs in evidence/ (frame contact sheets per case), test-results.json, test-evidence.xlsx |
| 2026-11-28T22:10:32Z | Developer | Fix after test | TC-11: under prefers-reduced-motion links no longer request a View Transition (useViewTransitions in motion.ts on class cards, home links, Back to dashboard) - plain instant swap. Re-captured every frame from dashboard and home with reduced motion: no transition started, no stale layers (dev-reduced-dash.png, dev-reduced-home.png); normal motion still morphs. typecheck, 94 tests, build pass. Status In test |
| 2026-11-28T22:16:09Z | Tester | Re-test after fix | Re-ran TC-11, TC-01, TC-12 on 0b7c68d: 3 passed, 0 failed (TC-11 now Pass: no View Transition under reduced motion, no stale layers in any frame). Totals 14 pass, 0 fail, 0 blocked |
| 2026-11-28T22:17:26Z | Product manager | PM approved | AC-1..AC-7 met; before/after frames show smooth single card-box morph, unscaled text, no white flash, real name on landing; click->first visible change ~95-150 ms acceptable; reduced motion and no-VT fine; known default-morph fallback without view-transition-class accepted |
| 2026-11-28T22:18:07Z | Release | PR raised | lalitdev14/scholar-sum-notes#87 into preprod |

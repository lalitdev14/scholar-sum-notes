# REQ-2026-12-04-laser-trail-vanishes-like-a-snake: Laser trail vanishes like a snake

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-04-laser-trail-vanishes-like-a-snake            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-04          |
| Branch       | `claude/laser-snake` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> lazer should vanish like a snack (snake: the trail should shrink from its tail instead of fading all at once)

## 2. Problem / goal

The laser pointer (REQ-2026-12-02-laser-pen-on-slides-and-pdfs, #102) keeps the whole stroke
visible while drawing and then fades the entire stroke at once. The product owner wants the
laser to **vanish like a snake**: the trail should continuously shrink from its tail, so only
a short glowing "snake" follows the pen, and when the pen stops the remaining tail slides into
the tip and disappears.

## 3. Scope

**In scope:** laser trail rendering/expiry only (`src/lib/laser.ts`, `LaserOverlay.tsx`).
**Out of scope:** tool placement, colours, shortcuts.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Each laser point lives for a fixed short time (~0.6 s) from when it was drawn; older points disappear first, so while moving, the trail is a short "snake" following the pen and its tail keeps retracting. |
| AC-2 | When the pen/mouse stops (or lifts), the remaining trail retracts from the tail into the tip and is gone within ~0.6 s; the tail end tapers (thinner and more transparent toward the tail) so it looks smooth, not chopped. |
| AC-3 | Fast and slow movement both look continuous (no gaps); the head stays bright with its glow; the hover dot for mouse is unchanged. |
| AC-4 | Reduced motion: no glow pulse; trail life shortened (~0.3 s). |
| AC-5 | Nothing else changes: not saved/exported/undone, colours, `L`/`Esc`, pen/touch/mouse, pinch/pan; unit tests updated (per-point expiry, taper); typecheck, tests and build pass. |

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

**Changed:** `src/lib/laser.ts` (pure trail logic), `src/components/LaserOverlay.tsx` (canvas
drawing), `src/lib/laser.test.ts` (unit tests). The old whole-stroke hold + fade
(`LaserTiming`, `strokeOpacity`, `LASER_TRAIL_MS`, `smoothPath`) is replaced by per-point life.

- **AC-1:** `LASER_LIFE_MS = 600`. `visibleTrail(points, now, life)` returns only points younger
  than the life, each with its remaining life `k`, plus an interpolated tail tip between the last
  expired and first live point, so the tail retracts smoothly rather than in point-sized jumps.
  `pruneStrokes` trims expired points every frame (keeping one for the interpolation).
  Playwright: while moving along a ~390 px arc, the lit trail stays ~58 px long and its head is
  within ~8 px of the pointer at every sample.
- **AC-2:** a released stroke expires exactly one life after its newest point (`isExpired`); a
  held, stationary pen keeps only its glowing head dot. `taperedSegments` + `taperAt` give width
  0.8 → 6 px and opacity ~0.08 → 1 from tail to head, segment by segment. Playwright: released
  mid-motion, the trail is still retracting at 0.3 s and the canvas is empty at 0.7 s; held and
  stopped, the trail shrinks 58 → 40 → 22 px at 0.15 / 0.35 s, leaving just the head dot.
- **AC-3:** segments are curves through consecutive midpoints that share endpoints (tested: no
  gaps, a 580 px jump is one connected segment). The head dot with its pulsing glow is drawn at
  the head (full while held, fading with the head point after release); hover dot code unchanged.
- **AC-4:** `LASER_LIFE_REDUCED_MS = 300` via `laserLife(reduced)`; glow pulse stays constant
  (`glowPulse`). Playwright with reduced motion emulated: trail gone 0.4 s after lift.
- **AC-5:** only the laser trail logic and drawing changed; pointer forwarding, colours, `L`/`Esc`
  and the notebook/slides integration are untouched, and laser strokes are still never stored.
  Unit tests rewritten for per-point expiry, tail interpolation, trimming, taper and continuity
  (17 laser tests; 274 total pass). `bun run typecheck`, `bun test src` and `bun run build` pass;
  prettier clean.

Evidence: `evidence/dev-snake.png` (mid-motion: short tapered snake following the pointer).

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
| 2026-12-04T20:08:14Z | Requirement analyst | Requirement created | Laser trail vanishes like a snake |
| 2026-12-04T20:08:14Z | Requirement analyst | Requirement ready for build | 5 ACs; per-point expiry, tapered tail |
| 2026-12-04T20:08:14Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |
| 2026-12-04T20:12:10Z | Developer | Build complete | Per-point 0.6 s expiry (0.3 s reduced), tapered snake trail; typecheck, 274 tests, build pass; Playwright: trail ~58 px while moving, gone 0.7 s after lift |

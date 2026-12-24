# REQ-2026-12-24-campus-picture-follows-time-and-season: Campus picture follows time and season

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-24-campus-picture-follows-time-and-season            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-24          |
| Branch       | `claude/living-campus` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> Ask the tutor back to its original place; make the campus picture respond to New York time and the seasons

## 2. Problem / goal

The campus picture was cut from screenshots and only had leaves, stars and a lamp. The product owner supplied the original artwork and animation, and a vision of a picture that follows New York time and the seasons.

## 3. Scope

**In scope:** the supplied artwork and animation; time of day; seasons, December and graduation; "Ask the tutor" back beside the date.

**Out of scope (needs new, layered artwork):** swaying branches, parallax, graduation gowns, green or blossoming trees, snow on the ground.

## 4. User stories

- As a student, I want the park to look like it does in New York right now, so that studying feels like being on campus.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | "Ask the tutor" is beside the date at the top of Home |
| AC-2 | The supplied day and night artwork is used, with its leaves, stars, windows and lamp at the supplied places, timings and colours |
| AC-3 | Light theme: sunrise with birds (to 8 am), morning and afternoon with clouds, sunset with the lamp lit (from 4 pm), by New York time |
| AC-4 | Dark theme: evening; after 11 pm bluer light and a quieter lamp |
| AC-5 | Extra by season: petals (spring), butterflies (summer, by day), golden leaves (autumn), snow (winter); holiday lights in December; confetti 10-24 May |
| AC-6 | Pause works and is remembered; starts paused for people who ask for less motion |
| AC-7 | Landing page: the top bar is violet, not black, and the picture has no NYU banner (Home keeps it) |

## 6. Design / technical notes

`src/lib/campus-scene.ts` decides time and season; `CampusPicture.tsx` draws it. The sky was made see-through so light and clouds sit behind the drawing. Built into the app rather than embedding the supplied web component, whose own theme button would not follow the app theme. No database change.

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
| 2026-12-24T09:31:42Z | Requirement analyst | Requirement created | Campus picture follows time and season |
| 2026-12-24T09:36:42Z | Product owner | Steps 3-5 waived | Standing instruction: develop it and raise the PR. Artwork and animation supplied as WashingtonSquare.zip |
| 2026-12-24T09:42:10Z | Product owner | Added to scope | Violet landing bar; no NYU banner in the landing picture |

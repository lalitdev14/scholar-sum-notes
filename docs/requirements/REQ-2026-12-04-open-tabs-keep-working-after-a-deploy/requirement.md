# REQ-2026-12-04-open-tabs-keep-working-after-a-deploy: Open tabs keep working after a deploy

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-04-open-tabs-keep-working-after-a-deploy            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-04          |
| Branch       | `claude/keep-old-assets` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> Failed to fetch dynamically imported module: https://lectureloop-preprod.vercel.app/assets/route-NHSL20dx.js

## 2. Problem / goal

After merging #105/#106 into preprod, the product owner saw **"Failed to fetch dynamically
imported module: …/assets/route-NHSL20dx.js"**. A tab opened before the deploy still runs the
old code and lazily loads old route files. The new deploy removed them from the server, and
the service worker's precache step (`public/sw.js`, "Files of older versions are no longer
needed") deletes the old version's assets from the cache as soon as it sees the new version, so
the old tab cannot load them anywhere. The stale-deploy reload guard (15 s) can also leave the
error page on screen if a reload just happened.

## 3. Scope

**In scope:** `public/sw.js` asset retention, the stale-deploy recovery in
`src/lib/stale-deploy.ts` / `src/routes/__root.tsx`, and a friendlier fallback.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | The service worker keeps the assets of the **previous** version (not just the current one) when a new version is precached, and only deletes versions older than that; open tabs from the previous version can still load their lazy route files from the cache. |
| AC-2 | The old version's lazily loaded files are cached when the old version is running (so they exist in cache before a deploy removes them), e.g. by precaching all of that version's `/assets/*` (already in `sw-manifest.json`). |
| AC-3 | If a dynamic import still fails, the app reloads once to the new version automatically (as today); if it fails again within the guard, it shows a friendly "LectureLoop was updated — Reload" screen with a Reload button instead of the raw error text. |
| AC-4 | After a deploy, the service worker tells open tabs a new version is available (postMessage); the tab reloads itself at the next navigation instead of failing. |
| AC-5 | Offline behaviour and push notification handlers unchanged; typecheck, tests (retention logic as a pure helper) and build pass. |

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
| 2026-12-04T20:18:55Z | Requirement analyst | Requirement created | Open tabs keep working after a deploy |
| 2026-12-04T20:18:55Z | Requirement analyst | Requirement ready for build | 5 ACs; SW keeps previous version assets; friendly update screen |
| 2026-12-04T20:18:55Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |

# REQ-2026-12-04-open-tabs-keep-working-after-a-deploy: Open tabs keep working after a deploy

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-04-open-tabs-keep-working-after-a-deploy            |
| Status       | In test           |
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

Files: `public/sw.js`, `src/lib/sw-retention.ts` (+ test), `src/lib/stale-deploy.ts` (+ test),
`src/routes/__root.tsx`.

- **AC-1** — `planRetention()` (pure helper in `src/lib/sw-retention.ts`, `KEEP_VERSIONS = 2`)
  decides what stays in the `lectureloop-assets` cache when a new version is precached: the
  incoming version and the previous one are kept, older versions are deleted. The history
  (`[{version, assets}]`, newest first) is stored in the meta cache under
  `/__lectureloop-versions`. Cached files no version lists (loaded at runtime by a tab of the
  running version) are counted as the previous version's for one more deploy. First run after
  the old service worker: the files already cached become the previous version, so the upgrade
  itself does not wipe them. `public/sw.js` carries a copy of the function (it is plain JS, no
  imports); a test runs the copy from `sw.js` against the helper on the same inputs so they cannot drift.
- **AC-2** — the running version's `/assets/*` (all of them, from `/sw-manifest.json`) are
  precached on install, on page loads (every 5 min), and now also when a tab opens or comes back
  into view (the app posts `lectureloop:precache` to the service worker, at most every 5 min).
  `cacheFirst` no longer caches an HTML fallback page under a code file's name.
- **AC-3** — a stale-deploy error still reloads once automatically (`reloadForNewVersion`, 15 s
  guard; the router's own one-time reload also applies). The root error component now shows a
  "LectureLoop was updated" screen with a **Reload** button for these errors (while reloading,
  and kept when the guard blocks); the raw error text is no longer shown for them.
- **AC-4** — after precaching a new version (not on first install) the service worker posts
  `{type: "lectureloop:new-version"}` to every open window. The app remembers it and, on the next
  route change, opens the target page with a full page load (`location.assign`), which loads the
  new version.
- **AC-5** — offline page/asset/font/file strategies and the push / notificationclick handlers
  are unchanged (a test checks the handlers exist). `bun run typecheck`, `bun test src` (303 pass,
  incl. 8 retention + 4 stale-deploy tests), `bun run build`, prettier and eslint pass.

Developer verification (Playwright, real builds): built version A and version B (changed
`/about`) into separate folders and swapped them on the same port. Results: A precached while A
ran (incl. the lazy about chunk); after B went live (old chunk 404 on the server) the old tab
navigated to `/about` and loaded it from cache with the old code; after the SW precached B the
history was `[B, A]` with both about chunks kept, the tab got the new-version message, and the
next navigation was a full page load into B. Without a service worker: the failed lazy load
reloaded into B; with both reload guards spent the "LectureLoop was updated — Reload" screen
appeared (no raw error) and its Reload button loaded B. 11/11 checks passed.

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
| 2026-12-04T20:27:11Z | Developer | Build complete | SW keeps current+previous version assets (planRetention, tested); new-version message reloads at next navigation; friendly updated screen; Playwright A/B deploy swap 11/11 pass; typecheck/tests/build pass |

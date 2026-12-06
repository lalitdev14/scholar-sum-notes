# REQ-2026-12-06-retry-app-files-that-load-as-not-found: Retry app files that load as not found

| Field        | Value                                                 |
| ------------ | ----------------------------------------------------- |
| ID           | REQ-2026-12-06-retry-app-files-that-load-as-not-found |
| Status       | In test                                               |
| Requested by | Product owner                                         |
| Created      | 2026-12-06                                            |
| Branch       | `claude/asset-404-retry`                              |
| PR           | (added in step 6)                                     |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> stuck on sign-in after a deploy: dist-DrC4yola.js answered 404 from the browser disk cache although the file exists on the server

## 2. Problem / goal

On pre-prod, right after a deploy, the product owner's browser got a **404 for
`/assets/dist-DrC4yola.js` from its disk (HTTP) cache** although the file exists on the server
(200 when fetched fresh). The service worker's `cacheFirst` for `/assets/*` passed that 404
through, the app couldn't start, and the student was stuck on the sign-in page until site data
was cleared manually.

## 5. Acceptance criteria

| ID   | Criterion                                                                                                                                                                                                                                                                                                  |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | In `public/sw.js`, when an `/assets/*` request isn't in the service-worker cache and the network answer is not OK (e.g. 404 from the browser's HTTP cache), the service worker retries once with `cache: "reload"` (bypassing the HTTP cache) and uses that answer if OK; non-OK answers are never stored. |
| AC-2 | If the file is still missing after the retry, the existing behaviour applies (stale-deploy auto-reload once, then the friendly "LectureLoop was updated — Reload" screen); the Reload button also clears the service worker's asset cache for missing files and reloads bypassing the cache.               |
| AC-3 | Vercel/HTTP caching: `/assets/*` 404s are not cached by the browser (send `Cache-Control: no-store` for missing assets if the platform allows, otherwise rely on AC-1); hashed assets that exist keep long-term caching.                                                                                   |
| AC-4 | Offline behaviour and push handlers unchanged; unit tests for the retry decision; typecheck, tests and build pass.                                                                                                                                                                                         |

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

**Root cause found:** nitro's Vercel output sends `cache-control: public, max-age=31536000,
immutable` for every `/assets/*` request through a route that runs _before_ Vercel checks
whether the file exists, so a request that arrived a moment too early during a deploy got a
404 the browser kept for a year (the 404 "from disk cache"). The old service worker passed it
through and the app couldn't start.

- **AC-1** `public/sw.js` `cacheFirst`: on a cache miss, an answer that is not OK or is an HTML
  page is fetched once more with `fetch(req, { cache: "reload" })` (skips the HTTP cache and
  also replaces the bad entry there); the retried answer is used when usable (or when the first
  wasn't even OK). Only usable answers (OK, not HTML) are stored. Precache also retries a failed
  file once with `cache: "reload"`. Decision logic in `src/lib/sw-asset-retry.ts`
  (`isUsableAsset`, `shouldRetryAsset`, `pickAssetAnswer`), copied verbatim into sw.js between
  markers with a parity test (`src/lib/sw-asset-retry.test.ts`), like `planRetention`.
- **AC-2** Auto-reload once + "LectureLoop was updated" screen unchanged. Its Reload button now
  calls `reloadClearingMissingAssets(error)` (`src/lib/stale-deploy.ts`): collects the failed
  `/assets` URLs (from the error message and `performance` entries with status >= 400,
  `missingAssetUrls`, tested), posts `lectureloop:clear-missing-assets` to the service worker
  (which deletes those URLs and any unusable entry from its asset cache and answers on a
  MessageChannel; 2 s timeout), clears the reload guard and calls `location.reload()`; the
  reloaded files then go through the retry of AC-1.
- **AC-3** `vite.config.ts` nitro module `vercelAssetCache` post-processes
  `.vercel/output/config.json` with `moveAssetCacheToHitPhase` (`src/lib/vercel-asset-cache.ts`,
  tested): the immutable header moves to Vercel's `hit` phase (only files that exist), so hashed
  files keep 1-year immutable caching. A missing `/assets/*` reaches the server function, which
  answers `404` with `cache-control: no-store` (`src/lib/missing-asset.ts`, used first in
  `src/server.ts`). Verified locally: Node build gives existing asset `200 immutable`, missing
  asset `404 no-store`; `NITRO_PRESET=vercel` build config has no immutable route before the
  `filesystem`/`hit` phases. (Real Vercel behaviour to be confirmed on pre-prod.)
- **AC-4** Offline (pages, fonts, files, retention) and push handlers untouched; `planRetention`
  copy intact. Typecheck, `bun test src` (347 pass), build (node + vercel preset) pass;
  prettier on changed files.

**Browser check (Playwright, local build behind a test proxy):** service worker installed, the
file removed from its cache, the browser HTTP cache primed with a `404 max-age=3600` for
`/assets/dist-*.js`, then the server serves it again and the page reloads.
New sw.js: first fetch gets the cached 404, retry (`cache-control: no-cache`) reaches the server,
page receives 200, React hydrates, no console errors, file stored in the SW cache. Control with
the preprod sw.js: page receives 404, app doesn't hydrate (the reported bug). The clear message
was checked too: the named file and an HTML entry are removed, the worker answers `done`.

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

| Time (UTC)           | Role                | Action                      | Details                                              |
| -------------------- | ------------------- | --------------------------- | ---------------------------------------------------- |
| 2026-12-06T18:27:02Z | Requirement analyst | Requirement created         | Retry app files that load as not found               |
| 2026-12-06T18:27:02Z | Requirement analyst | Requirement ready for build | 4 ACs; SW retries asset 404 with cache reload        |
| 2026-12-06T18:27:02Z | Product owner       | Steps 3-5 waived            | Develop and raise PR directly (standing instruction) |
| 2026-12-06T18:36:19Z | Developer | Build complete | SW retries non-OK /assets with cache reload, never stores them; Reload clears failed files from SW cache; Vercel immutable header only for existing assets, missing ones 404 no-store; tests + Playwright repro (fixed vs preprod sw.js) |

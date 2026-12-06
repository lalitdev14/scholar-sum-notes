# REQ-2026-12-06-retry-app-files-that-load-as-not-found: Retry app files that load as not found

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-06-retry-app-files-that-load-as-not-found            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-06          |
| Branch       | `claude/asset-404-retry` |
| PR           | (added in step 6) |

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

| ID   | Criterion |
| ---- | --------- |
| AC-1 | In `public/sw.js`, when an `/assets/*` request isn't in the service-worker cache and the network answer is not OK (e.g. 404 from the browser's HTTP cache), the service worker retries once with `cache: "reload"` (bypassing the HTTP cache) and uses that answer if OK; non-OK answers are never stored. |
| AC-2 | If the file is still missing after the retry, the existing behaviour applies (stale-deploy auto-reload once, then the friendly "LectureLoop was updated — Reload" screen); the Reload button also clears the service worker's asset cache for missing files and reloads bypassing the cache. |
| AC-3 | Vercel/HTTP caching: `/assets/*` 404s are not cached by the browser (send `Cache-Control: no-store` for missing assets if the platform allows, otherwise rely on AC-1); hashed assets that exist keep long-term caching. |
| AC-4 | Offline behaviour and push handlers unchanged; unit tests for the retry decision; typecheck, tests and build pass. |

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
| 2026-12-06T18:27:02Z | Requirement analyst | Requirement created | Retry app files that load as not found |
| 2026-12-06T18:27:02Z | Requirement analyst | Requirement ready for build | 4 ACs; SW retries asset 404 with cache reload |
| 2026-12-06T18:27:02Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |

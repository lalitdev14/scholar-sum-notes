# REQ-2026-12-23-faster-class-page-and-stronger-checks: Faster class page and stronger checks

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-faster-class-page-and-stronger-checks            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/faster-class-page-and-stronger-checks` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> take this project and improve this , take this as far as it can possibly go

## 2. Problem / goal

Audit on 2026-12-23: pull requests are typechecked and built but the 640 tests never run in CI;
`bun run lint` fails with 1,169 errors (1,160 formatting, nearly all in the generated
`types.ts`), so it is ignored; `bun audit` reports 1 critical and 3 high advisories; and the
class page downloads one 659 KB (205 KB gzip) script before a student can type.

## 3. Scope

In scope: CI, lint, dependency patches, code splitting of the class page. No visible change.

Out of scope:
- Redesigns, behaviour changes, rewriting the class page.
- Risky major upgrades: list them instead.

## 4. User stories

- As a student on campus Wi-Fi, I want the class page to open quickly.
- As the owner, I want a pull request that breaks something to show red.

## 5. Acceptance criteria

- **AC-1 CI.** `checks.yml` runs typecheck, tests, lint and build; the independent steps run in
  parallel jobs. The bun version is pinned.
- **AC-2 Lint is clean.** 0 errors. Generated files are excluded from formatting, not rewritten;
  no rule is turned off to hide a real problem. The `any` errors are fixed with types.
- **AC-3 Dependencies.** Critical and high advisories are patched where a compatible version
  exists (update or override); any that remain are listed with whether the app is exposed.
- **AC-4 Class page.** The class route's own script is at least 40% smaller (gzip), by loading
  parts not needed at first paint (handwriting, recorder, slide viewer, tutor, exports, dialogs)
  on demand, with sized placeholders so the layout doesn't jump. Before/after sizes recorded.
- **AC-5 Still works offline.** Lazily loaded parts are still available offline as before (check
  how the service worker caches files) and after a new deploy (existing chunk retry).
- **AC-6 No regressions.** Notes, handwriting, slides, recording check, tutor and export all still
  open in a browser test. Typecheck, tests and build pass.

## 6. Design / technical notes

Pages and files affected, data or database changes (migrations), environment settings, risks.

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
| 2026-12-23T01:19:35Z | Requirement analyst | Requirement created | Faster class page and stronger checks |
| 2026-12-23T01:19:35Z | Requirement analyst | Requirement written | From the 2026-12-23 project audit |
| 2026-12-23T01:19:35Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

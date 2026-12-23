# REQ-2026-12-23-faster-class-page-and-stronger-checks: Faster class page and stronger checks

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-faster-class-page-and-stronger-checks            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/foundations` |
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

No database, environment or visible change.

**What was in the 659 KB class script** (code size before minifying, about 1.25 MB): the note
editor's libraries (TipTap, ProseMirror, linkify) about 60%; the page itself 87 KB; the resizable
panels 66 KB; handwriting 59 KB; slide viewer 37 KB; recorder 28 KB plus its helpers; news banner,
laser, recordings list, dialogs. The page also pulled in the whole home page (welcome page,
subjects form, reminders, Albert import: about 34 KB gzip, a third of it still needed for the class
timer and section button) only to read one localStorage key name.

**Decisions**

- The editor is needed first, so it is *not* loaded on demand. Its libraries are a separate file
  (`editor-*.js`) that the browser fetches side by side with the class script. Its name only changes when
  those libraries change, so a normal deploy no longer makes students download it again.
- `src/components/LazyPart.tsx` is used instead of `React.lazy` + Suspense: when a file fails to
  load, React.lazy would replace the whole class page (and unsaved notes) with the error screen.
  LazyPart retries once, then shows a message only where that part would be.
- Handwriting, recorder, recordings and slides load right after the first paint (handwriting must
  restore its unsaved draft); closed dialogs load when the page is idle.
- Offline: the build lists every file under `/assets` in `sw-manifest.json` and the service worker
  saves all of them, so new files are covered without a change to `public/sw.js`.

**Risks:** a lazy part can now fail on its own (before, the class page loaded as a whole or not at
all). Limited by the retry, the service worker's copy and the in-place message.

## 7. Build summary (developer)

**AC-1 CI.** `checks.yml`: Typecheck, Test, Lint (matrix) and build run as four parallel jobs that
don't stop each other; bun pinned to 1.4.5; a new push cancels the older run. Supabase values
unchanged. The workflow itself first runs on the pull request.

**AC-2 Lint.** 1,169 errors → 0; 21 warnings left. Generated files (`types.ts`, `auth-attacher.ts`,
`auth-middleware.ts`, `client.server.ts`, `routeTree.gen.ts`) are in `.prettierignore`, not
rewritten. Four hand-written files were formatted. The 9 `any` errors in `export-notes.ts` now use
the docx and pdfmake types. No rule was turned off. Warnings left: 20 ×
`react-refresh/only-export-components` (only affects hot reload in development; fixing means moving
exports out of 15 files; 3 of the 20 are in the new files) and 1 × `react-hooks/exhaustive-deps` in `LaserOverlay.tsx` (cleanup reads
a ref; left alone to avoid changing pointer behaviour).

**AC-3 Dependencies.** `bun audit`: 1 critical, 3 high, 2 moderate, 1 low → 1 low.

| Package | Severity | Used by | Exposed? | Result |
| ------- | -------- | ------- | -------- | ------ |
| cross-spawn 7.0.6 | critical + 2 high | eslint (development) | No: Windows only, not in the app | 7.1.1 (in range) |
| unzipper 0.10.14 | high | exceljs (evidence script) | No: never unzips files; not in the app | 0.12.5 (override); Excel write, read and stream read checked |
| minimatch 10.2.6 | 2 moderate | typescript-eslint (development) | No | 11.0.21, through typescript-eslint 8.77 (in range) |
| katex 0.16.47 | low | rehype-katex, micromark-extension-math (tutor maths) | Not by itself: needs an existing prototype-pollution bug; `trust` is off | **Remains.** Both packages require `^0.16`; the fix starts at 0.18.2 |

**AC-4 Class page** (production build; bytes, gzip level 9)

| | Before | After | Change |
| --- | --- | --- | --- |
| Class route's own script | 659,229 / 205,428 gzip | 150,123 / 46,740 gzip | −77% gzip |
| Editor libraries (new file, fetched alongside) | in the above | 407,647 / 126,662 gzip | |
| Class script + editor | 659,229 / 205,428 gzip | 557,770 / 173,402 gzip | −16% gzip |
| All JavaScript needed before typing | 1,832,494 / 574,277 gzip | 1,605,095 / 504,056 gzip | −12% gzip |

Read the 77% with care: most of it is the editor moving to its own file, which a first visit still
downloads. The real first-visit saving is 70 KB gzip (12%); the larger gain is on visits after a
deploy. Time until the editor is ready, opening the class directly on a simulated 5 Mbit/s, 150 ms
connection with nothing cached (4 runs each, uncompressed local server): 4.5 s → 4.1 s on average.

**AC-5 Offline and deploys.** All app files (184) are kept by the service worker. Lazy files use the
existing kept-previous-version and "not found" retry. New: a failed part of an open page no longer
triggers the automatic page reload (`loadInPlace` in `stale-deploy.ts`), which could have lost
unsaved notes; it shows a message with Reload instead.

**AC-6 Checks.** Typecheck, 641 tests, lint, build and `bun install --frozen-lockfile` pass.
Developer browser test on the built app with a mock Supabase: 41 of 41 checks (notes, Word and PDF
export, handwriting, saved notebooks, slides, shared deck, sound check, tutor, all dialogs, offline
reload, deploy, missing files, phone width). Screenshots: `evidence/dev-*.png`.

**Not done / follow-ups**

- zod (24 KB gzip) is in the first load because several shared files define schemas next to code
  the browser needs.
- `react-resizable-panels` stays in the class script: loading it late would remount the editor.
- Not tested: Safari and Firefox, real PowerPoint conversion, recording with a real microphone.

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
| 2026-12-23T01:38:18Z | Developer | Build complete | Class script 205 to 47 KB gzip (first-load JS 574 to 504 KB); lint 0 errors; audit 1 low left; 641 tests and 41 browser checks pass |

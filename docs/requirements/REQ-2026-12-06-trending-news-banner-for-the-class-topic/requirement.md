# REQ-2026-12-06-trending-news-banner-for-the-class-topic: Trending news banner for the class topic

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-06-trending-news-banner-for-the-class-topic            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-06          |
| Branch       | `claude/topic-news` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> based on topic a trending news banner should be there , for finance latest fianncial news

## 2. Problem / goal

Students want to see what's happening in the field of each class. The product owner asked for a
**trending news banner based on the class topic**, e.g. the latest financial news on the
Foundations of Finance class page.

## 3. Scope

**In scope**

- A slim **news banner** on the class page, under the header, showing recent headlines for the
  class's topic as a smoothly scrolling ticker (pauses on hover/focus), each headline with its
  source and age ("Reuters · 2h") and linking to the article in a new tab.
- **Topic from the class:** a keyword map from the subject / course code to a news query, e.g.
  Finance/Accounting/Economics (`FINC`, `ACCT`, `ECON`, "finance") → "stock market OR finance
  OR economy"; Computer Science/Algorithms/Data/ML (`CSCI`, `CS-`, `DS-`) → "technology OR
  artificial intelligence OR software"; Mathematics → "mathematics research"; Psychology,
  Biology, etc. similar; otherwise the subject name itself. Students can change the topic for
  that class from the banner ("Topic: Finance ▾" → edit) and it's remembered on the device.
- **Source:** Google News RSS search (`news.google.com/rss/search?q=…&hl=en-US&gl=US&ceid=US:en`),
  fetched by a server function (no API key), parsed server-side, cached ~30 minutes per query,
  top 10 items from the last 3 days, titles and links only (no article text).
- **Controls:** hide the banner for a class (remembered on the device), and show it again from
  the class header menu.
- **Offline / errors:** the banner hides itself when offline or when news can't be loaded.

**Out of scope**

- Summarising articles with AI; personalised feeds; notifications.

## 4. User stories

- As a finance student, I want to see today's financial headlines while I take notes.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | On a class page, a news banner under the header shows up to 10 recent headlines (≤ 3 days old) for the class topic, each with source and relative age, opening the article in a new tab (`rel="noopener noreferrer"`). |
| AC-2 | The topic is picked from the subject/code (Finance → financial/markets news; Computer Science → tech/AI news; others mapped or using the subject name); the banner shows "Topic: <label>" and the student can change it per class (remembered on the device). |
| AC-3 | Headlines scroll as a ticker, pause on hover/focus, and are keyboard reachable; with reduced motion they don't scroll — the banner shows one headline at a time with prev/next buttons. |
| AC-4 | News is fetched server-side from Google News RSS (no key), parsed safely (no HTML injection; text only), cached for 30 minutes per query, and failures/timeouts (≤ 5 s) hide the banner without errors. |
| AC-5 | The student can hide the banner for that class (×) and bring it back; offline, the banner is hidden. |
| AC-6 | Works in light/dark and at 390 px (single headline with swipe/prev-next on phones); doesn't push the notes/slides layout around (fixed height); typecheck, unit tests (topic mapping, RSS parsing incl. malformed feeds, relative age) and build pass. |

## 6. Design / technical notes

- `src/lib/news-topics.ts` (topic map, pure), `src/lib/news.server.ts` (fetch + parse RSS with a
  small safe XML/regex parser + in-memory cache), `src/lib/news.functions.ts` (`getTopicNews`
  server function, signed-in only, input validated), `src/components/NewsBanner.tsx`, mounted in
  `class.$classId.tsx` under the header. CSP: none needed for fetching (server-side); links are
  plain anchors. No database change.

## 7. Build summary (developer)

Built on `claude/topic-news` (commit `01cebea`). No database change.

**Files**

- `src/lib/news-topics.ts` (pure): topic map from course-code department, then subject words
  (FINC/ACCT/ECON/"finance"/"microeconomics" → Finance "stock market OR finance OR economy";
  CSCI/CS/DS/"algorithm"/"machine learning" → Technology "technology OR artificial intelligence
  OR software"; MATH → "mathematics research"; Psychology, Biology, Chemistry, Physics, Health,
  Marketing, Business, Politics, Law, Environment, History; otherwise the subject name),
  `topicFromText` for typed topics, `relativeAge` ("now", "15m", "2h", "3d"), storage keys.
- `src/lib/news.server.ts`: Google News RSS search URL (`NEWS_RSS_BASE_URL` override, in
  `.env.example`), fetch with 5 s `AbortController` timeout, swappable `setNewsHttpFetch` for
  tests, small regex parser (CDATA, entities, `<source>`, " - Source" suffix cut, tags and
  entity-encoded tags/scripts stripped, http(s) links only, ≤ 3 days, newest first, deduped,
  max 10), in-memory cache 30 min per query (shared in-flight fetches, failures not cached).
- `src/lib/news.schema.ts` + `src/lib/news.functions.ts`: `getTopicNews` server function,
  `requireSupabaseAuth`, zod-validated `{ query }` (1–120 chars, no control chars / `<>`);
  feed errors return `{ items: [] }` (logged), so the banner simply hides.
- `src/components/NewsBanner.tsx`: banner + `NewsBannerShowButton`; `src/styles.css`: ticker
  keyframes (paused on hover/focus-within, off under reduced motion).
- `class.$classId.tsx`: +2 mounts only (banner under the header; "News" button in the header
  actions while hidden). `ClassTimer.tsx` untouched.
- Tests: `src/lib/news-topics.test.ts`, `src/lib/news.server.test.ts` with fixture
  `src/lib/__fixtures__/google-news-finance.xml` (CDATA, entities, `<source>`, encoded
  `<script>`, `javascript:` link, missing/bad dates, empty title, duplicate, unclosed item,
  old and future items).

**Acceptance criteria**

| AC   | How it is met |
| ---- | ------------- |
| AC-1 | Banner under the header lists up to 10 items ≤ 3 days old, "Reuters · 2h" meta, anchors with `target="_blank" rel="noopener noreferrer"`. |
| AC-2 | `topicForClass(subject, code)`; "Topic: Finance ▾" opens a popover (text field + topic chips + "Use the class's topic"); choice saved in `localStorage` `lectureloop:news-topic:<classId>`. |
| AC-3 | CSS ticker (two copies, -50% loop, speed ~50 px/s) pauses on hover/focus; headlines are tabbable (duplicate copy `aria-hidden`, `tabIndex=-1`). Reduced motion → one headline with prev/next and n/N counter. |
| AC-4 | Server-side fetch only, no key; text-only parser; 30-min cache; 5 s timeout; errors/timeouts/non-RSS → empty list → banner not rendered, no error UI. |
| AC-5 | × hides (`lectureloop:news-hidden:<classId>`), "News" button in the class header brings it back; `useOnline()` false → banner not rendered. |
| AC-6 | Fixed height (40 px desktop; 68 px two-row layout at < 640 px with one headline, prev/next and swipe); theme tokens for light/dark. Typecheck, `bun test src` (327 pass), build, prettier pass. |

**Developer verification** (built app, Supabase and `getTopicNews` mocked, 53/53 checks):
finance class → finance query, 6 headlines, ticker moving, paused on hover and focus, keyboard
reachable; topic → Technology (tech query, persisted on reload, reset works); hide/show
(persisted); offline hides / online restores; reduced motion single headline + prev/next wrap;
390 px light/dark (single headline, swipe, no overflow); dark 1280; HTTP 500 and empty list hide
the banner; no page errors. Google News itself was not reachable from the build container, so
the live feed was covered by the fixture-based unit tests only. Evidence: `evidence/dev-news-*.png`.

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
| 2026-12-06T17:44:30Z | Requirement analyst | Requirement created | Trending news banner for the class topic |
| 2026-12-06T17:44:30Z | Requirement analyst | Requirement ready for build | 6 ACs; Google News RSS via server fn, topic map, ticker |
| 2026-12-06T17:44:30Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |
| 2026-12-06T17:54:20Z | Developer | Build complete | NewsBanner + getTopicNews (Google News RSS, 5s timeout, 30-min cache, safe parser); unit tests + 53/53 Playwright checks; Status In test |

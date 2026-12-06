# REQ-2026-12-06-trending-news-banner-for-the-class-topic: Trending news banner for the class topic

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-06-trending-news-banner-for-the-class-topic            |
| Status       | Ready for build   |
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
| 2026-12-06T17:44:30Z | Requirement analyst | Requirement created | Trending news banner for the class topic |
| 2026-12-06T17:44:30Z | Requirement analyst | Requirement ready for build | 6 ACs; Google News RSS via server fn, topic map, ticker |
| 2026-12-06T17:44:30Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |

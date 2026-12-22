# REQ-2026-12-22-tutor-token-cost-guard: Tutor token cost guard

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-tutor-token-cost-guard            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-22          |
| Branch       | `claude/tutor-cost-guard` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> so that people wont exhaust my tokens (limit the concept tutor's LLM token usage)

## 2. Problem / goal

The Concept tutor (#125) limits students by **message count**: Free 20/day, Pro 200/day. Token use per message is not bounded:
- no output token cap is passed to the model;
- up to 12 history messages are sent, each assistant answer up to 12,000 characters;
- a notes excerpt of up to 6,000 characters is added;
- there's no burst limit and no overall budget across all users.

A few heavy users, or a script, could therefore spend a large share of the owner's LLM credits. Afterwards, tutor spending should be bounded per answer, per user per day and site-wide per day. There should be a kill switch, and all of it should be configurable by server env vars without code changes.

## 3. Scope

**In scope**

1. **Output cap per answer:** pass `maxOutputTokens` to the model, chosen by level. Defaults: Simple 450, Standard 800, In depth 1,300. They can be overridden with `TUTOR_MAX_OUTPUT_TOKENS_SIMPLE / _STANDARD / _DEEP`. When an answer hits the cap, the UI shows a small "Answer shortened to save tokens. Ask 'continue' for more." note.
2. **Input cap per request:**
   - The history sent is limited by total size as well as message count: last ≤ 8 messages and ≤ 6,000 characters total. Older assistant answers in history are trimmed to ≤ 1,500 characters each.
   - The notes excerpt default drops to 4,000 characters.
   - The server enforces all of these, whatever the client sends. Defaults can be changed by env (`TUTOR_HISTORY_MAX_MESSAGES`, `TUTOR_HISTORY_MAX_CHARS`, `TUTOR_NOTES_MAX_CHARS`).
3. **Per-user daily token budget**, on top of the message limit:
   - Defaults: Free 40,000 tokens/day, Pro 300,000 tokens/day. Env: `TUTOR_DAILY_TOKENS_FREE`, `TUTOR_DAILY_TOKENS_PRO`.
   - Tokens are counted from the provider's reported usage (input + output). When usage isn't reported, estimate it at ~4 characters per token.
   - Stored without a migration in `ai_usage` with feature `tutor_tokens` (the count column holds tokens), using the same service-role compare-and-set write.
   - A request is refused when the user's remaining tokens are below a small minimum (e.g. 500).
4. **Burst limit:** at most 5 tutor messages per user per minute (env `TUTOR_PER_MINUTE`), with a friendly "Slow down a little — try again in a few seconds". The minute window can be in-memory per server instance plus a DB check. Keep it simple and explain the choice.
5. **Site-wide daily token budget:**
   - `TUTOR_GLOBAL_DAILY_TOKENS` (default unset = no global cap), summed from today's `tutor_tokens` rows across all users.
   - When reached, every request gets "The tutor is resting for today — it'll be back tomorrow". The check can be cached ≤ 60 s.
6. **Kill switch:** `TUTOR_ENABLED=false` disables the tutor. Its buttons are hidden or show "The tutor is turned off", and the API returns 503 without calling the model.
7. **Status and usage display:**
   - `GET /api/tutor/chat` returns remaining messages and remaining tokens.
   - The panel shows a simple "X answers left today" line, using whichever limit is closer, without showing raw tokens to students.
8. **Admin visibility:** a read-only "Tutor usage today" card in the admin portal Overview. It shows total tokens today, the number of active users, the top 5 users by tokens (name/email) and the global budget remaining. It uses the existing admin gate and server functions.
9. **Docs:** `DEPLOYMENT.md` and `.env.example` document every env var with defaults. They also recommend setting a hard monthly spending limit in the LLM provider's dashboard as the final backstop.

**Out of scope**

- Editing these limits in the admin UI (env vars only for now).
- Per-subject budgets.
- Billing/Stripe changes.

## 4. User stories

- As the site owner, I want each answer and each user's daily usage capped by tokens, so that no one can run up my LLM bill.
- As the site owner, I want a site-wide daily budget and a kill switch, so that I can stop spending instantly.
- As the site owner, I want to see today's tutor token use in the admin portal, so that I can spot heavy users.
- As a student, I want a clear message when I hit a limit, so that I know when I can ask again.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | The model call includes `maxOutputTokens` by level (defaults 450/800/1,300, env-overridable). A capped answer shows the "Answer shortened…" note. |
| AC-2  | The server sends at most the configured history (default 8 messages and 6,000 chars total, assistant messages ≤ 1,500 chars) and notes ≤ 4,000 chars, even if the client sends more. Unit tests cover this. |
| AC-3  | Tokens used per answer (provider usage, else estimate) are added to the user's `tutor_tokens` row for the day. Concurrent requests can't lose updates. |
| AC-4  | When a user's remaining daily tokens are below the minimum, the request is refused before calling the model with a friendly limit message. Free/Pro defaults are 40,000 / 300,000, env-overridable. |
| AC-5  | More than the per-minute limit (default 5) returns a 429 "Slow down…" without calling the model. |
| AC-6  | With `TUTOR_GLOBAL_DAILY_TOKENS` set and reached, all requests get the "resting for today" message without calling the model. |
| AC-7  | `TUTOR_ENABLED=false` hides or disables the tutor in the UI, and the API returns 503 without calling the model. |
| AC-8  | The panel shows "X answers left today", based on the tighter of the message and token limits. |
| AC-9  | The admin Overview shows "Tutor usage today" (total tokens, active users, top 5 users, global remaining). It is only visible to admins via the existing gate. |
| AC-10 | A provider failure before any text isn't charged messages or tokens. A stream stopped by the student is charged only for tokens actually used (or estimated). |
| AC-11 | `DEPLOYMENT.md` and `.env.example` document all vars and the recommendation to set a provider spending limit. Typecheck, unit tests and build pass. |

## 6. Design / technical notes

- Files: `src/lib/tutor.ts` (constants, trimming), `src/lib/tutor.server.ts` (limits, usage writes), `src/routes/api/tutor/chat.ts`, `src/components/tutor/ConceptTutorPanel.tsx`, `src/lib/ai-gateway.server.ts`, the admin Overview section and admin server functions.
- `streamText` exposes `usage` and `finishReason` (`length` when capped) after the stream. Record usage in `onFinish` / after the stream completes. On abort, record an estimate from the characters streamed so far.
- Parse env numbers defensively: invalid or negative values fall back to defaults.
- No migration. If one becomes unavoidable, make it idempotent and call it out.
- Tests: unit tests for env parsing, trimming, token budget decisions and the burst limiter. Playwright with a mocked Supabase and a local mock streaming LLM that reports usage. Never the live DB or a real LLM.

## 7. Build summary (developer)

Built on `claude/tutor-cost-guard` (from `preprod`). **No database migration**: token use is a
new `ai_usage` feature value (`tutor_tokens`), written with the service role like the existing
`tutor` message counter.

**Files**

- `src/lib/tutor-cost.ts` (new, pure, unit-tested): defaults, defensive env parsing
  (`parseTutorCostConfig`), `fitTutorHistory` (count + total chars + assistant trimming),
  token estimate / charge / reservation, per-user and site-wide budget decisions, "answers left",
  in-memory sliding-window burst limiter, the end-of-answer "capped" trailer, user-facing texts.
- `src/lib/tutor.server.ts`: generic compare-and-set `addUsage` (messages and tokens),
  token reservation + settlement, site-wide total (paged sum, cached ≤ 60 s per instance), kill
  switch, burst limit, `maxOutputTokens`, server-side input caps, status figures, and
  `tutorUsageToday` for the admin card.
- `src/lib/ai-gateway.server.ts`: the tutor model asks for usage in streams
  (`includeUsage` → `stream_options.include_usage`); other AI features unchanged.
- `src/lib/tutor.ts`: notes default 4,000; new error codes (`disabled`, `slow_down`,
  `resting`); messages can carry `capped` (kept in on-device history).
- `src/lib/tutor-client.ts`: status type (enabled, tokens, answersLeft, resting); strips and
  parses the trailer, returns `{ capped }`.
- `src/components/tutor/ConceptTutorPanel.tsx`: "The tutor is turned off" state, resting /
  slow-down (with Retry) / token-limit messages, "Answer shortened…" note + "Continue" chip,
  "X answers left today" line.
- `src/lib/admin.functions.ts` (`getTutorUsageToday`, through the existing `adminScope` gate),
  `src/components/admin/AdminTutorUsageCard.tsx` (new), `AdminOverviewSection.tsx` (+2 lines).
- `DEPLOYMENT.md` ("Tutor token limits" section + env table row), `.env.example`.
- Tests: `src/lib/tutor-cost.test.ts` (env parsing incl. invalid values, kill switch, history
  trimming, notes cap, estimate / reported usage / stopped answer, reservation, per-user and
  site-wide decisions, answers left, burst limiter window / memory bound, trailer).

**Order of checks on `POST /api/tutor/chat`:** kill switch (503 `disabled`, before auth) →
auth (401) → validation (400/413) → model configured (503) → burst limit (429 `slow_down`,
`Retry-After`) → class (404) → input caps applied → site-wide budget (503 `resting`) → daily
messages (429 `limit`) → daily tokens: hold `prompt estimate + output cap` with compare-and-set
(429 `limit`, message refunded) → `streamText({ maxOutputTokens })` → on finish / stop / error the
held tokens are corrected to the real figure.

**Acceptance criteria**

| AC | How it is met |
| --- | --- |
| AC-1 | `maxOutputTokens` = 450 / 800 / 1,300 by level (`TUTOR_MAX_OUTPUT_TOKENS_SIMPLE/_STANDARD/_DEEP`). When the provider's finish reason is `length`, the stream ends with a trailer (`\u001e{"capped":true}`, the control char is stripped from model text); the panel shows "Answer shortened to save tokens. Ask 'continue' for more." and a "Continue" chip. |
| AC-2 | `fitTutorHistory` on the server: newest ≤ 8 messages, ≤ 6,000 chars total, earlier answers ≤ 1,500 chars, starts with a question, latest question always kept; notes excerpt ≤ 4,000 (`TUTOR_HISTORY_MAX_MESSAGES` (≤ 12), `TUTOR_HISTORY_MAX_CHARS`, `TUTOR_HISTORY_ANSWER_MAX_CHARS`, `TUTOR_NOTES_MAX_CHARS`). Unit + browser tests. |
| AC-3 | Provider usage (input + output) from the stream's `finish` part, else ~4 chars/token, added to `ai_usage` (`tutor_tokens`, today UTC) by compare-and-set (`update … where count = <read>`, retried; insert conflicts retried). 4 parallel answers: all tokens and messages counted. |
| AC-4 | Refused before the model call when remaining < `TUTOR_MIN_TOKENS_LEFT` (500): 429 `limit`, "You've used today's (free) tutor allowance. It resets at midnight (UTC)…". Defaults 40,000 / 300,000 (`TUTOR_DAILY_TOKENS_FREE/_PRO`). The hold also stops parallel requests from all passing a nearly-used budget. |
| AC-5 | `TUTOR_PER_MINUTE` (5) per user, sliding 60 s window in each server instance's memory (no DB write per message). Choice: simple and free; with several warm instances a user could get a few extra per minute, which the DB-enforced daily message and token budgets still bound. 429 `slow_down` "Slow down a little — try again in a few seconds." + `Retry-After`; the panel offers Retry. |
| AC-6 | `TUTOR_GLOBAL_DAILY_TOKENS` (unset = no cap): sum of today's `tutor_tokens` rows (paged), cached ≤ 60 s per instance and adjusted by that instance's own charges. When reached: 503 `resting` "The tutor is resting for today — it'll be back tomorrow."; the panel shows it on open (status `resting`). |
| AC-7 | `TUTOR_ENABLED=false` (also `0/off/no/disabled`): POST returns 503 `disabled` before auth, DB or model; GET returns `enabled:false`; the panel shows "The tutor is turned off." with input, starters and send disabled. |
| AC-8 | GET returns `remaining`, `limit`, `tokensRemaining`, `tokenLimit`, `answersLeft`, `resting`. `answersLeft` = min(messages left, tokens left ÷ the student's own average tokens per answer today, or 2,000 before the first answer; 0 below the minimum). The panel footer shows "X answers left today" (no raw tokens). |
| AC-9 | `getTutorUsageToday` server function goes through `adminScope` (admin role, aal2, 12 h). Card "Tutor usage today" in Overview: tokens today, active users, top 5 by tokens (name · email · tokens · messages), site budget left ("No cap" when unset). University admins see their own students' figures; the budget line is site-wide. A student opening `/admin` gets "no admin access" and no card. |
| AC-10 | Provider failure before any text: message refunded and the held tokens returned (nothing charged). Student stops the answer: charged prompt estimate + streamed text estimate (≈ 4 chars/token); stopped before any text: prompt estimate only, message refunded. Failure mid-answer: charged like a stop. If the server dies mid-answer the hold stays (over-count, the safe direction). |
| AC-11 | `DEPLOYMENT.md` "Tutor token limits" (table of every var + defaults, how it works, worst case, provider spending-limit recommendation) and `.env.example`. Typecheck, `bun test src` (490 pass), `bun run build`, eslint and prettier on changed source files pass (`DEPLOYMENT.md` was already not prettier-formatted on `preprod`; left as is). |

**Env vars (server-only) and defaults**

| Variable | Default |
| --- | --- |
| `TUTOR_ENABLED` | on (`false` / `0` / `off` / `no` / `disabled` turn it off) |
| `TUTOR_MAX_OUTPUT_TOKENS_SIMPLE` / `_STANDARD` / `_DEEP` | 450 / 800 / 1300 |
| `TUTOR_HISTORY_MAX_MESSAGES` | 8 (max 12) |
| `TUTOR_HISTORY_MAX_CHARS` | 6000 |
| `TUTOR_HISTORY_ANSWER_MAX_CHARS` | 1500 |
| `TUTOR_NOTES_MAX_CHARS` | 4000 |
| `TUTOR_DAILY_TOKENS_FREE` / `_PRO` | 40000 / 300000 |
| `TUTOR_MIN_TOKENS_LEFT` | 500 |
| `TUTOR_PER_MINUTE` | 5 |
| `TUTOR_GLOBAL_DAILY_TOKENS` | unset (no site-wide cap) |

Invalid values (empty, text, 0, negative, decimals, huge) fall back to the default.

**Worst-case cost per student per day at the defaults (tokens)**

- One answer at most ≈ 4,300 tokens: system prompt ≈ 470 (In depth, with subject/school) +
  notes ≤ 1,000 (4,000 chars) + history ≤ 1,500 (6,000 chars) + output ≤ 1,300.
- **Free: ≈ 44,000 tokens/day** — 40,000 budget + one last answer started with ≥ 500 left (the
  message limit alone would allow 20 × 4,300 = 86,000, so the token budget is the tighter cap).
- **Pro: ≈ 305,000 tokens/day** — 300,000 + one last answer (200 messages × 4,300 = 860,000
  would be the message-only bound).
- Site-wide: `TUTOR_GLOBAL_DAILY_TOKENS` + what other instances spend within the ≤ 60 s cache
  window. Estimates assume ~4 characters per token; providers' reported usage is what is charged.
  A hard monthly spending limit in the provider dashboard remains the final backstop.

**Developer verification** (built app with the browser pointed at
`https://lectureloop-e2e-mock.supabase.co`, intercepted by Playwright and answered by a local
mock Supabase; server env pointed at that mock and at a local mock OpenAI-compatible SSE server
that reports usage and returns `finish_reason: "length"`; every other host blocked; no live
database or real LLM). Four app instances: defaults; `TUTOR_GLOBAL_DAILY_TOKENS=50000` (already
reached); `TUTOR_ENABLED=false`; overrides (`SIMPLE=123`, `HISTORY_MAX_MESSAGES=4`,
`PER_MINUTE=2`, invalid `DAILY_TOKENS_FREE=abc` and `NOTES_MAX_CHARS=-3`). **71/71 Playwright
checks pass**: max_tokens 450/800/1300 + override 123; `include_usage` requested; capped note +
Continue, kept after reload, trailer never shown; oversized client history → ≤ 8 messages,
≤ 6,000 chars, answers ≤ 1,500, notes ≤ 4,000; env overrides and invalid-value fallbacks;
reported usage charged exactly; missing usage → exact char estimate; 4 parallel answers with no
lost updates; token-limit refusal (UI + API, model not called, counters unchanged); answers
left 20 / 3 / 0; burst 6th → 429 + Retry-After (API) and panel "Slow down…" (override 2);
global budget → resting (UI + API, model not called); kill switch (UI light/dark + API incl.
unauthenticated, model not called); provider failure not charged; stopped answer charged the
estimate (384 vs full 1,833); admin card totals / active users / top 5 with names and emails /
"No cap" / "0 / 50,000", 390 and 1280 light/dark without overflow; student sees no admin card;
panel 390 light/dark and 1280 dark without overflow. Evidence: `evidence/dev-*.png`.

**Setup for the product owner**

1. Nothing is required: the defaults apply on the next deploy.
2. Optional: in Vercel → Settings → Environment Variables (Production and Preview) set any of the
   variables above, e.g. `TUTOR_GLOBAL_DAILY_TOKENS` to a daily total you're comfortable with,
   then redeploy. To stop all tutor spending at once set `TUTOR_ENABLED=false` and redeploy.
3. Set a hard monthly spending limit for the tutor's key in the LLM provider's dashboard.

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
| 2026-12-22T17:49:41Z | Requirement analyst | Requirement created | Tutor token cost guard |
| 2026-12-22T17:50:09Z | Requirement analyst | Requirement written | 11 acceptance criteria |
| 2026-12-22T17:50:09Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
| 2026-12-22T18:05:13Z | Developer | Build complete | Cost guard built (no migration): output caps, input caps, tutor_tokens daily budget, burst, global budget, kill switch, answers left, admin card; 71/71 Playwright, 490 unit tests |

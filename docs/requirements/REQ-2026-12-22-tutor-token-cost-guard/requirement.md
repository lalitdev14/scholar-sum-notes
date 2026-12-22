# REQ-2026-12-22-tutor-token-cost-guard: Tutor token cost guard

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-tutor-token-cost-guard            |
| Status       | In build          |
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
| 2026-12-22T17:49:41Z | Requirement analyst | Requirement created | Tutor token cost guard |
| 2026-12-22T17:50:09Z | Requirement analyst | Requirement written | 11 acceptance criteria |
| 2026-12-22T17:50:09Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

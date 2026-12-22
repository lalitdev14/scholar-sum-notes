# REQ-2026-12-22-subject-concept-tutor-chatbot: Subject concept tutor chatbot

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-subject-concept-tutor-chatbot            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-22          |
| Branch       | `claude/concept-tutor` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> add a feature of chatbot which will explain all the subject wise concepts to the user in easy and efficient way, i will connect the api from external llm

## 2. Problem / goal

Students take notes and get summaries, but when a concept in a subject is unclear they leave LectureLoop to look it up elsewhere. The product owner wants a built-in chatbot, the **Concept tutor**. It explains subject concepts in an easy, efficient way, tailored to the student's subject. It is powered by an external LLM that the product owner will connect through server-only environment settings.

## 3. Scope

**In scope**

- **Concept tutor chat:**
  - Opens from a "Ask the tutor" button on the class page (pre-set to that class's subject) and from the dashboard/app home (with a subject picker listing the student's enrolled subjects, plus "General").
  - It opens as a side panel on desktop and a full-screen sheet on phones.
- **Subject-aware answers:**
  - **System prompt:** the server builds it from the subject/course name, school/program where known, and the chosen explanation level.
  - **Explanation levels:** "Simple", "Standard", "In depth" (default Simple).
  - **Answer style:** plain language first, then a short example or analogy, then key points. Short paragraphs and bullet points. Formulas where useful.
  - **Off-topic requests:** the tutor stays on learning and politely steers back.
  - **Academic integrity:** for graded work it explains and guides, and doesn't produce copy-ready submissions.
- **Optional "Use my notes for this class":** a toggle, off by default. When on, the server adds a trimmed excerpt of the student's own notes for that class (their own data only, max ~6,000 characters) so explanations match what was taught.
- **Quick actions:**
  - Under each answer: "Explain simpler", "Give an example", "Quiz me (3 questions)".
  - Starter suggestions when the chat is empty.
- **Streaming responses:** text appears as it is generated. There's a Stop button, and errors can be retried.
- **Rendering:**
  - Answers render as safe Markdown: headings, lists, bold, code, and simple tables.
  - Math (LaTeX `$…$` / `$$…$$`) renders with KaTeX if it adds little bundle weight; otherwise it shows readably.
  - No raw HTML is executed.
- **Conversation history:**
  - Kept per subject on the student's device (IndexedDB or localStorage, per user id), with a "New chat" / clear button.
  - Only the last ~12 turns are sent to the server per request.
- **Configurable external LLM** (server-only env vars, documented in `.env.example` and `DEPLOYMENT.md`):
  - `TUTOR_AI_BASE_URL`, `TUTOR_AI_API_KEY`, `TUTOR_AI_MODEL`: any OpenAI-compatible chat endpoint.
  - When unset, it falls back to the existing provider from `src/lib/ai-gateway.server.ts`.
  - When nothing is configured, the tutor shows "The tutor isn't set up yet" and does not crash.
- **Limits and safety:**
  - Signed-in students only (`requireSupabaseAuth`).
  - Per-user daily limit recorded in the existing `ai_usage` table with feature `tutor`: Free 20 messages/day, Pro 200/day, as constants.
  - Message length is capped (e.g. 2,000 characters).
  - The server validates input and never sends the API key to the browser.
- A short note under the chat: "AI can make mistakes — check important facts with your course materials."

**Out of scope**

- Storing chat history in the database or syncing it across devices.
- Voice input/output, image upload.
- Admin configuration UI for the LLM.
- Retrieval over slides/PDFs (notes excerpt only).

## 4. User stories

- As a student, I want to ask the tutor about a concept from my subject, so that I understand it without leaving LectureLoop.
- As a student, I want to pick how simple the explanation is, so that it matches my level.
- As a student, I want quick follow-ups (simpler, example, quiz me), so that I can check my understanding fast.
- As a student, I want the option to ground answers in my own notes, so that explanations match what my professor taught.
- As the site owner, I want to connect my own LLM through env settings, so that I control the provider and cost.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | The class page shows "Ask the tutor". Opening it starts a chat set to that class's subject. The dashboard/app home offers the tutor with a subject picker of the student's enrolled subjects plus "General". |
| AC-2  | The chat opens as a side panel ≥1024 px and a full-screen sheet on phones. It is keyboard accessible (Esc closes, focus management) and works in light and dark. |
| AC-3  | Sending a question streams the answer progressively. Stop cancels the stream. A failed request shows an error with Retry. |
| AC-4  | The server builds the system prompt from the subject and the chosen level (Simple/Standard/In depth). The level changes the explanation depth; unit tests cover prompt building. |
| AC-5  | Answers render as safe Markdown, and math renders or displays readably. Script/HTML in model output is not executed (tested). |
| AC-6  | Quick actions "Explain simpler", "Give an example" and "Quiz me (3 questions)" send the matching follow-up. Starter suggestions appear in an empty chat. |
| AC-7  | With "Use my notes for this class" on, the request includes a trimmed excerpt of only the signed-in student's own notes for that class. With it off (the default), no notes are sent. Enforced on the server. |
| AC-8  | History is kept per subject on the device, separated per user. "New chat" clears it. At most the last ~12 turns are sent per request. |
| AC-9  | `TUTOR_AI_BASE_URL` / `TUTOR_AI_API_KEY` / `TUTOR_AI_MODEL` configure the tutor's LLM, falling back to the main AI provider. With nothing configured, the panel shows "The tutor isn't set up yet". Keys never reach the browser. |
| AC-10 | Unauthenticated requests are refused. Messages over the length cap are rejected with a clear message. The daily limit (Free 20, Pro 200) is enforced via `ai_usage` (`tutor`) with a friendly "limit reached" message. |
| AC-11 | The system prompt keeps the tutor on learning topics and guides rather than writing graded submissions. The disclaimer note is shown. |
| AC-12 | `.env.example` and `DEPLOYMENT.md` document the tutor env vars. Typecheck, unit tests and build pass. |

## 6. Design / technical notes

- Server: a streaming endpoint is easiest as a server route (e.g. `src/routes/api/tutor/chat.ts`, like the existing `api` routes) using `ai`'s `streamText` with a model resolved by a new `resolveTutorModel()` in `ai-gateway.server.ts`, or a sibling `*.server.ts`. Authenticate with the Supabase access token (Bearer) the same way other API routes / server fns do. If server functions support streaming cleanly, that's fine too.
- Usage counting: reuse the `ai_usage` upsert pattern used for summaries/other AI features. No new migration unless unavoidable. If one is needed, make it idempotent and call it out.
- Plan: reuse the existing plan lookup (`plan-usage.ts` / plans functions).
- Client: a `ConceptTutor` component under `src/components/tutor/`. Reuse shadcn Sheet/Dialog, the app's bold theme tokens, motion and reduced-motion rules. Markdown: prefer an existing dependency; if adding one (e.g. `react-markdown` + `remark-gfm`, `rehype-katex`), keep it lazy-loaded with the panel.
- Offline: when offline, the tutor shows "You're offline — the tutor needs internet" (use `useOnline`).
- Testing: unit tests for prompt building, history trimming, notes excerpt trimming, limit decisions. Playwright with a mocked Supabase and a local mock OpenAI-compatible streaming endpoint (`TUTOR_AI_BASE_URL` pointing at it). Never the live database or a real LLM key.

## 7. Build summary (developer)

Built on `claude/concept-tutor` (from `preprod`). **No database migration.**

**Files**

- `src/lib/tutor.ts` (pure, shared by browser and server): limits and constants (2,000-char cap,
  12 turns, 6,000-char notes excerpt, Free 20 / Pro 200 a day, feature `tutor`), levels, quick
  actions, starter suggestions, `buildTutorSystemPrompt`, `trimHistory`, `trimNotesExcerpt`,
  `tutorLimitDecision` / `tutorLimitMessage`, zod request schema + `validateTutorRequest`,
  per-user/per-subject history keys, math helpers.
- `src/lib/ai-gateway.server.ts`: `resolveTutorModel()` / `isTutorConfigured()`:
  `TUTOR_AI_BASE_URL` (+ optional `TUTOR_AI_API_KEY`, `TUTOR_AI_MODEL`, default `gpt-4o-mini`),
  else the main provider (`TUTOR_AI_MODEL` still overrides the model), else `null`. The main
  provider code is unchanged in behaviour (`resolveTextModel` still throws when unset).
- `src/lib/tutor.server.ts` + route `src/routes/api/tutor/chat.ts`: `GET` → `{ configured, plan,
  limit, remaining }`; `POST` → streamed `text/plain` answer or `{ code, error }` JSON. Bearer
  token verified like `requireSupabaseAuth` (same `getClaims` check; server routes can't use the
  function middleware). Order: auth (401) → validation (400 / 413 `too_long`) → model configured
  (503 `not_configured`) → class lookup with the student's RLS session (404) → plan (`my_plan`,
  falling back to `planFromUsage`) → daily limit (429 `limit`) → optional notes → `streamText`.
  The usage row is written with the service role (students can only read `ai_usage`; the
  existing `consume_ai_quota` RPC gives unknown features a limit of 0, so it can't be reused
  without a migration). The write is a compare-and-set update, so parallel messages can't pass
  the limit. If the provider fails before any text, the message is refunded and a retryable
  502/503 is returned; a failure mid-answer aborts the stream (browser shows the error + Retry).
- `src/components/tutor/AskTutorButton.tsx` (small, static): "Ask the tutor" button; lazy-loads
  `ConceptTutorPanel.tsx` on first open (prefetch on hover/focus).
- `src/components/tutor/ConceptTutorPanel.tsx`: shadcn `Sheet` (right side; `w-full` below
  1024 px = full-screen sheet, 30–34 rem side panel ≥ 1024 px), subject picker (enrolled
  subjects + General) when opened from the dashboard/home, level switch, "Use my notes for this
  class" switch (off by default, class chats only), starters, streamed answers with Stop / Retry,
  quick actions under the latest answer, offline / not-set-up / limit / length states, counter
  ("N left today"), disclaimer.
- `src/components/tutor/TutorMarkdown.tsx`, `markdown-config.tsx`, `TutorMathMarkdown.tsx`:
  `react-markdown` + `remark-gfm` (`skipHtml`, images dropped, default URL filter); KaTeX
  (`remark-math` + `rehype-katex`, `trust: false`) in a separate chunk loaded only when an answer
  contains math; `\( \)` / `\[ \]` are normalised to `$` / `$$`.
- `src/lib/tutor-client.ts`: fetch + stream reader, history in `localStorage`
  (`lectureloop:tutor:v1:<userId>:<classId|general>`, newest 60 kept), level remembered.
- Mounts: class page header actions (`class.$classId.tsx`, +6 lines), dashboard action row,
  app home chip next to "My subjects" (`WelcomeHome.tsx`). `sheet.tsx`: optional
  `overlayClassName` (lighter backdrop for the panel). `tsconfig.json`: also excludes
  `*.test.tsx` (bun tests) like `*.test.ts`.
- Dependencies: `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex`, `katex`
  (bun.lock updated). Bundle: launcher chunk ≈ 3.5 kB gz; panel chunk ≈ 55 kB gz on first open;
  KaTeX chunk ≈ 82 kB gz + CSS/fonts only when an answer has math. The main bundle is unchanged.
- Tests: `src/lib/tutor.test.ts` (prompt per level/subject/notes/guard rails, history trimming,
  notes excerpt trimming, limit decisions, validation incl. length cap, history parsing, quick
  actions, math detection) and `src/components/tutor/TutorMarkdown.test.tsx` (Markdown
  rendering, `<script>`/`<img onerror>`/`<iframe>`/`javascript:` removed, KaTeX `\href` refused).

**Acceptance criteria**

| AC    | How it is met |
| ----- | ------------- |
| AC-1  | "Ask the tutor" in the class header opens a chat fixed to that class ("Explaining <subject>", class id sent). Dashboard action row and app-home chip open the panel with a subject picker: General + the student's enrolled subjects. |
| AC-2  | Sheet = Radix dialog: Esc closes, focus moves to the input on open, is trapped while open and returns to the button on close. ≥ 1024 px side panel; below, full-width full-height sheet. Theme tokens only (light and dark checked). |
| AC-3  | Server streams text chunks; the browser appends them as they arrive. Stop aborts the fetch (server stream cancelled, partial answer kept). Errors show an alert with Retry, which resends up to the last question. |
| AC-4  | `buildTutorSystemPrompt` uses subject, course code, school (from the NYU code, else the class's university; student's program when saved) and a level block (Simple / Standard / In depth, default Simple). Unit tests cover it. |
| AC-5  | Safe Markdown (headings, lists, bold, code, tables); raw HTML skipped, images dropped, unsafe URLs removed; KaTeX math. Unit + browser tests: model output with `<script>`, `onerror` and `javascript:` does not run. |
| AC-6  | "Explain simpler", "Give an example", "Quiz me (3 questions)" under the latest answer send fixed follow-ups; 4 subject-specific starter suggestions in an empty chat. |
| AC-7  | Toggle off by default. The server ignores it without a class; when on, it reads only `notes` / `handwriting_pages` rows with `user_id = <signed-in user>` for that class through the student's RLS session, trims to ≤ 6,000 chars and adds them inside `<student_notes>` (marked as reference, not instructions). |
| AC-8  | `localStorage` per user id + subject; "New chat" clears the chat and its stored copy; `trimHistory` sends ≤ 12 messages (starting with a question), enforced again by the server schema (max 12). |
| AC-9  | `resolveTutorModel()` as above; GET status + 503 `not_configured` → "The tutor isn't set up yet." with the input disabled. Keys are read only in `*.server.ts`; nothing secret is returned to the browser. |
| AC-10 | 401 without/invalid token; 413 with "Your message is too long. Keep it under 2,000 characters." (UI also blocks it with a counter); daily limit via `ai_usage` feature `tutor` (Free 20 / Pro 200, constants in `tutor.ts`) → 429 with a friendly reset-at-midnight message. |
| AC-11 | System prompt: stay on learning and steer back; explain and guide but no copy-ready graded submissions. Disclaimer under the composer. |
| AC-12 | `.env.example` + `DEPLOYMENT.md` (env table + "Concept tutor LLM" section) with placeholders. Typecheck, `bun test src` (457 pass), build, prettier and eslint on changed files pass. |

**Developer verification** (built app; mocked Supabase and a local mock OpenAI-compatible SSE
server that `TUTOR_AI_BASE_URL` points to; no live database or real LLM): **72/72 Playwright
checks pass** — class-page entry, dashboard picker (General + 2 subjects), home entry, focus /
Esc / focus return, streaming grows then Stop freezes it, FAILONCE → error → Retry succeeds,
levels in request and prompt, three quick actions, notes off/on (own note marker present, other
student's note never present), ≤ 12 messages from a 30-message history, per-subject + General
history, reload persistence, New chat, offline message, not-configured build (no AI env), limit
reached (model not called, count unchanged), 401/413/400 API checks, provider failure not
counted, `<script>` / `onerror` / `javascript:` not executed, KaTeX rendered, API key never in a
browser response, 390 px light/dark full-screen with no horizontal overflow, 1280 light/dark.
Evidence: `evidence/dev-*.png`.

**Setup for the product owner**

1. In Vercel → Settings → Environment Variables (Production and Preview), add
   `TUTOR_AI_BASE_URL` (e.g. `https://api.your-llm.com/v1`, the part before
   `/chat/completions`), `TUTOR_AI_API_KEY` and `TUTOR_AI_MODEL`. Server-only: no `VITE_` prefix.
   Or skip them to use the existing AI key.
2. Make sure `SUPABASE_SERVICE_ROLE_KEY` is set (it already is for the admin panel); the tutor's
   daily counter needs it.
3. Redeploy. Open a class → "Ask the tutor". If it says "The tutor isn't set up yet", the variables
   are missing in that environment.
4. Limits are constants in `src/lib/tutor.ts` (`TUTOR_DAILY_LIMITS`).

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
| 2026-12-22T04:32:04Z | Requirement analyst | Requirement created | Subject concept tutor chatbot |
| 2026-12-22T04:32:38Z | Requirement analyst | Requirement written | 12 acceptance criteria |
| 2026-12-22T04:32:38Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
| 2026-12-22T04:54:58Z | Developer | Build complete | Concept tutor: /api/tutor/chat streaming route, panel (class page, dashboard, home), levels, quick actions, own-notes toggle, per-subject device history, TUTOR_AI_* env with fallback, ai_usage tutor limits (Free 20/Pro 200); no migration; 457 unit tests, 72/72 Playwright checks with mocks |

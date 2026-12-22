# REQ-2026-12-22-subject-concept-tutor-chatbot: Subject concept tutor chatbot

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-subject-concept-tutor-chatbot            |
| Status       | In build          |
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
| 2026-12-22T04:32:04Z | Requirement analyst | Requirement created | Subject concept tutor chatbot |
| 2026-12-22T04:32:38Z | Requirement analyst | Requirement written | 12 acceptance criteria |
| 2026-12-22T04:32:38Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

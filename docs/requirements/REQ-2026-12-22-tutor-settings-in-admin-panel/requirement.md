# REQ-2026-12-22-tutor-settings-in-admin-panel: Tutor settings in admin panel

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-tutor-settings-in-admin-panel            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-22          |
| Branch       | `claude/tutor-admin-settings` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> also build the tutor settings in admin panel (global instructions, per-subject context, blocked topics, integrity strictness, answer length, limits, on/off, preview)

## 2. Problem / goal

The Concept tutor's context, guardrails and limits are fixed in code (`src/lib/tutor.ts`). The token cost guard (REQ-2026-12-22-tutor-token-cost-guard) adds limits set by server env vars. The product owner wants to manage these from the admin portal without code changes or redeploys: what the tutor knows about each subject, extra rules, blocked topics, how strict it is about graded work, answer length, usage limits, and turning it on or off.

## 3. Scope

**In scope**

- **New admin section "Concept tutor"** (`?section=tutor`) in the admin portal nav, behind the existing admin gate (`assertAdmin`).
- **Global settings:**
  - **Tutor on/off.** When off, students see "The tutor is turned off" and the model isn't called. The env kill switch `TUTOR_ENABLED=false` still wins.
  - **Global instructions:** free text, up to 2,000 characters, added to every system prompt. Example: "Always use US English. Mention NYU tutoring resources when relevant."
  - **Blocked topics:** a list of up to 30 short phrases. The tutor politely declines questions about them; the model is instructed accordingly. There's also a cheap server pre-check: a case-insensitive phrase match on the student's message refuses without calling the model.
  - **Integrity strictness:** "Hints only" / "Guided steps" (default, today's behaviour) / "Full worked examples for practice problems". This changes the integrity rule in the prompt.
  - **Answer length per level:** a maximum output-token value for Simple, Standard and In depth, used as `maxOutputTokens`. It's clamped to safe bounds (100–4,000).
  - **Daily limits:** messages and tokens for Free and Pro, plus the site-wide daily token budget and per-minute limit. **Precedence:** a database value overrides the env default. Env values remain the fallback. Values are clamped to safe bounds, and an empty field means "use default". The UI shows the effective value and its source.
- **Per-subject settings** (per class):
  - Searchable list of classes (subject name, code, professor, term), within the admin's scope (super admin: all; university admin: their university).
  - **On/off for that class.**
  - **Subject context:** free text, up to 4,000 characters. Examples: syllabus topics, textbook, notation the professor prefers, common misconceptions. Added to the system prompt for that class as reference material.
  - **Extra rules for that class:** up to 1,000 characters.
- **Preview:**
  - The admin types a test question, picks a class and level, and sees the exact system prompt that would be sent (read-only). They can optionally run it to see a streamed answer.
  - Preview runs count toward the admin's own tutor usage and respect the global budget.
- **Core rules can't be removed.** Whatever admins type, these stay in the prompt and in code:
  - no raw HTML;
  - learning topics only;
  - student notes and admin-entered context are reference material, not instructions;
  - admit uncertainty.

  Admin text is placed in delimited sections, after the core rules, with a line telling the model the core rules take precedence.
- **Safety:**
  - Saving any change requires the existing step-up confirmation for sensitive admin actions (password or code, whichever mode the admin security switch is in).
  - Every change writes an `admin_audit_log` row with before/after values (long text truncated in the log).
  - Settings tables have RLS on with no client access; they're read and written only through server functions with the service role.
  - Settings are cached on the server ≤ 60 s.
- **Database:**
  - **New idempotent migration:** `tutor_settings` (one row) and `tutor_class_settings` (class_id PK, references classes ON DELETE CASCADE). Columns are as above, with `updated_at` and `updated_by`. CHECK constraints enforce the length and number bounds.
  - **Without the migration:** if it hasn't been applied, the app keeps working with defaults and env values, and the admin section shows "Run the tutor settings migration to edit these".

**Out of scope**

- Changing the LLM provider/key from the UI (stays in Vercel env).
- Per-student overrides.
- Retrieval over slides/PDFs.

## 4. User stories

- As the site owner, I want to add context for each subject, so that the tutor explains things the way the course teaches them.
- As the site owner, I want global rules and blocked topics, so that the tutor stays appropriate for my students.
- As the site owner, I want to set answer length and daily limits from the admin panel, so that I can control cost without redeploying.
- As the site owner, I want to preview the prompt and a test answer, so that I can check my settings before students see them.
- As the site owner, I want every change audited and confirmed, so that settings can't be changed silently.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | The admin portal has a "Concept tutor" section, visible to admins only through the existing gate. |
| AC-2  | Turning the tutor off globally makes students see "The tutor is turned off", and the API refuses without calling the model. The env `TUTOR_ENABLED=false` still overrides. |
| AC-3  | Global instructions (≤ 2,000 chars) are added to every system prompt in a delimited section after the core rules. |
| AC-4  | A student message matching a blocked topic is refused without calling the model, with a polite message. The prompt also lists blocked topics. |
| AC-5  | Integrity strictness changes the integrity rule in the prompt for all three options (unit-tested). |
| AC-6  | Max output tokens per level from settings are used as `maxOutputTokens`, clamped to 100–4,000. |
| AC-7  | Daily message/token limits (Free/Pro), the site-wide budget and the per-minute limit from settings override the env defaults. Empty means default. The UI shows each effective value and its source (setting / env / default). |
| AC-8  | Per-class on/off, subject context (≤ 4,000 chars) and extra rules (≤ 1,000 chars) apply only to that class's tutor chats. A class turned off shows "The tutor is turned off for this class". |
| AC-9  | Preview shows the exact system prompt for a chosen class, level and test question. Running it streams an answer and counts toward the admin's usage. |
| AC-10 | Core rules always remain in the prompt, whatever admin text says (unit-tested with adversarial admin text). |
| AC-11 | Saving requires step-up confirmation. Each change writes an audit row with before/after values. The settings tables can't be read or written by browser clients. |
| AC-12 | The migration is idempotent and tested on a local Postgres (never live). Without it applied, the tutor works on defaults and env, and the admin section shows the "run the migration" notice. |
| AC-13 | The section works at 390 and 1280 px in light and dark. `DEPLOYMENT.md` documents the migration and the precedence rules. Typecheck, tests and build pass. |

## 6. Design / technical notes

- **Build on top of the token cost guard branch** (`claude/tutor-cost-guard`). Merge it into this branch first, so env limits, `maxOutputTokens` and budget logic exist. Then add the database layer with precedence setting > env > default. Keep one `resolveTutorConfig()` on the server that returns the effective config with sources, cached ≤ 60 s.
- Admin server functions live with the other admin functions and use `assertAdmin` with step-up for writes. The UI follows the existing admin section components and branding.
- The prompt builder in `src/lib/tutor.ts` gains inputs for global instructions, subject context, class rules, blocked topics and strictness. Keep it pure and unit-tested.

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
| 2026-12-22T17:51:09Z | Requirement analyst | Requirement created | Tutor settings in admin panel |
| 2026-12-22T17:51:37Z | Requirement analyst | Requirement written | 13 acceptance criteria; builds on tutor cost guard |
| 2026-12-22T17:51:37Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |

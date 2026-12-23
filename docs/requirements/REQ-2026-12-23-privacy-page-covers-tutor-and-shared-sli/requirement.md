# REQ-2026-12-23-privacy-page-covers-tutor-and-shared-sli: Privacy page covers tutor and shared slides

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-23-privacy-page-covers-tutor-and-shared-sli            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-23          |
| Branch       | `claude/privacy-tutor-slides` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> "Please do these in the order suggested on the page."

Step 1 of that order (feature proposals page): update the privacy page, then release what is
already on pre-prod.

## 2. Problem / goal

The concept tutor and shared class slides are on pre-prod and about to go live, but the privacy
page mentions neither. It should say what is sent, stored and visible before the release.

## 3. Scope

In scope: wording in `src/routes/privacy.tsx`. Out of scope: any behaviour change; study mode and
version history (their own changes add their wording).

## 5. Acceptance criteria

- **AC-1** Says what the tutor sends to an AI provider, that notes are sent only when the student
  turns that on, and that questions and answers are not stored in the database.
- **AC-2** Says tutor chats are kept in the student's browser.
- **AC-3** Says who can open shared slides, who can see the sharer's name, and that the sharer can
  delete them.
- **AC-4** Lists the tutor's AI provider under service providers; the date is updated.

## 7. Build summary (developer)

Text only. Checked against `tutor.server.ts`, `tutor-client.ts` and `shared-slides.functions.ts`.

## 8. Test summary

Typecheck, unit tests, lint on the changed file and build. Steps 3-5 waived: text-only change.

## 10. Audit trail

Append rows with `node scripts/req/audit.mjs <folder> "<Role>" "<Action>" "<Details>"`.

| Time (UTC) | Role | Action | Details |
| ---------- | ---- | ------ | ------- |
| 2026-12-23T03:53:09Z | Requirement analyst | Requirement created | Privacy page covers tutor and shared slides |
| 2026-12-23T03:53:21Z | Product owner | Steps 3-5 waived | Text-only change; standing instruction to develop and raise the PR |

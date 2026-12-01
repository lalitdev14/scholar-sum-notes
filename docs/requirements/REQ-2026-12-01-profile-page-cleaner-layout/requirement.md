# REQ-2026-12-01-profile-page-cleaner-layout: Profile page cleaner layout

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-profile-page-cleaner-layout            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/profile-cleaner` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> fix the look , less boxes (profile page)

## 2. Problem / goal

The new profile page (REQ-2026-12-01-user-profile-page, #95) looks busy: six separate cards,
each detail in its own tinted icon box, and each class in its own bordered box inside the
Classes card. The product owner asked to **fix the look with fewer boxes**.

## 3. Scope

**In scope:** visual layout of `/profile` only; same information and actions.
**Out of scope:** new fields or behaviour.

## 4. User stories

- As a student, I want a calm, easy-to-scan profile page.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | The page uses one content surface (or none) instead of six cards: a header (avatar, full name, "Member since") followed by sections (Account, NYU school and program, Plan, Classes, This device, Account actions) separated by spacing and thin dividers, with small section headings. No cards nested inside cards. |
| AC-2 | Details are simple label/value rows (label muted, value regular), without the tinted square icon boxes; at most a small inline icon in section headings. |
| AC-3 | Classes are a plain list (code + subject on one row, divider between rows, chevron on hover/focus), not individual bordered boxes. |
| AC-4 | The full-name field and Save sit inline in the Account section; the name field shows the saved name; Save stays visually quiet until the name changes. "Change" for school/program is a text link next to the section heading. |
| AC-5 | On desktop, sections may use a two-column label/value layout within one surface; at 390 px everything stacks with no horizontal scroll. Light and dark both look right; keyboard focus visible. |
| AC-6 | All existing test ids, behaviour (name save, school/program edit, change password, sign out, links) and data stay the same; typecheck, tests and build pass. |

## 6. Design / technical notes

`src/routes/_authenticated/profile.tsx` only (plus small shared helpers if needed). Use theme
tokens (`home-*`), typography and spacing from the home page; keep motion tokens subtle.

## 7. Build summary (developer)

Only `src/routes/_authenticated/profile.tsx` changed (presentation only; data loading,
mutations and every `data-testid` are unchanged).

- **AC-1:** The six `Card`s are replaced by one surface (`rounded-2xl border bg-home-block`,
  `divide-y divide-home-line`) holding six `Section`s: Account, NYU school and program, Plan,
  Classes, This device, Account actions. The header (avatar, full name, "Member since") sits
  above it on the page background. No nested cards.
- **AC-2:** New `Row` helper: muted label (`text-home-muted`), regular value (`text-home-ink`).
  The tinted icon squares (`Fact`) are gone; only a 14 px icon remains in each section heading.
- **AC-3:** Classes are a `divide-y` list; each row is code (mono, muted) + subject on one line,
  subject underlines and a chevron fades in on hover / keyboard focus. Count shown next to the
  heading. Subjects wrap on phones, truncate on wider screens.
- **AC-4:** "Full name" is a label/value row inside Account with the input and Save inline;
  the input shows the saved name. Save renders as a quiet outline button (disabled) until the
  name changes, then becomes the filled primary button. "Change" is a plain text link beside
  the section heading.
- **AC-5:** From `lg` each section is a two-column layout (heading column | rows), rows are
  label/value columns from `sm`; at 390 px everything stacks (scrollWidth 390, no horizontal
  scroll). Checked light and dark at 1280 and 390 px; all links/buttons keep
  `focus-visible` outlines in the accent colour.
- **AC-6:** All test ids and behaviour kept. `bun run typecheck`, `bun test src` (196 pass),
  `bun run build`, prettier and eslint pass.

Evidence: `evidence/dev-after-1280-light.png`, `evidence/dev-after-390-dark.png`
(390 dark shows a changed name with the active Save and the school/program edit form open).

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
| 2026-12-01T05:11:11Z | Requirement analyst | Requirement created | Profile page cleaner layout |
| 2026-12-01T05:11:11Z | Requirement analyst | Requirement ready for build | 6 ACs; visual only |
| 2026-12-01T05:11:11Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |
| 2026-12-01T05:14:11Z | Developer | Build complete | One surface with divided sections, label/value rows, plain class list; typecheck/tests/build pass; screenshots in evidence/ |

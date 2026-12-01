# REQ-2026-12-01-user-profile-page: User profile page

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-user-profile-page            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/profile-page` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> add a user profile page , where they can see their details , their details

## 2. Problem / goal

Students have no single place to see their own account details. Name, email, university,
NYU school/program, plan and classes are scattered (header menu, home greeting, subjects
dialog, plans page). The product owner asked for a **user profile page where students can see
their details**.

## 3. Scope

**In scope**

- A new signed-in page `/profile` ("Your profile"), linked from the account menu (desktop) and
  the mobile menu ("Profile"), above Reminders / Sign out.
- **Details shown:**
  - Full name (formatted like the home greeting) and initials avatar.
  - Email address and how they sign in (Google or email and password).
  - University (e.g. New York University).
  - NYU school and program (from the subjects dialog), or "Not set".
  - Member since (account creation date).
  - Plan (Free / Pro) and this week's AI summaries used vs the plan limit, with a link to Plans.
  - Classes: number of enrolled classes and a compact list (code + subject) linking to each class, and a link to the dashboard.
  - Reminders on/off for this device (link to the Reminders card) and theme (Light/Dark).
- **Editable here:**
  - Full name.
  - NYU school and program (same lists and saving as the subjects dialog).
- **Account actions:**
  - "Change password" for email/password accounts (sends the existing reset-password email
    flow), hidden for Google sign-in.
  - Sign out.
- Works in light/dark and at 390 px; accessible (labelled fields, headings, keyboard).

**Out of scope**

- Changing email address, profile photos, deleting the account from this page (point to Contact
  for deletion, as today).

## 4. User stories

- As a student, I want one page that shows my account details, so that I can check what
  LectureLoop knows about me.
- As a student, I want to fix my name and my school/program there.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | A "Profile" link in the account menu and mobile menu opens `/profile`; signed-out visitors are sent to sign in. |
| AC-2  | The page shows the student's full name (same capitalisation rules as the home greeting) with an initials avatar, email, sign-in method (Google / Email and password), university, member-since date (e.g. "Member since Nov 2026"). |
| AC-3  | It shows NYU school and program as saved from the subjects dialog, or "Not set" with a way to set them. |
| AC-4  | It shows the plan (Free/Pro) and this week's AI summaries used out of the limit, with a link to Plans. |
| AC-5  | It lists the student's enrolled classes (code + subject, each linking to the class page) with the count, or an empty state linking to "My subjects". |
| AC-6  | It shows whether reminders are on for this device (link to the Reminders card) and the current theme. |
| AC-7  | The student can edit their full name (1–100 characters, trimmed; Save disabled when unchanged or invalid) and it updates everywhere (header, home greeting, dashboard) after saving, with a "Profile saved" toast; errors show a clear message. |
| AC-8  | The student can change NYU school and program here using the same lists and storage as the subjects dialog; the change is reflected the next time the subjects dialog opens. |
| AC-9  | "Change password" (email/password accounts only) sends the existing password-reset email and shows "We've emailed you a link to change your password"; it is hidden for Google sign-in accounts. "Sign out" works as in the menu. |
| AC-10 | A student only ever sees and edits their own details (RLS / auth); no other student's data is fetched. |
| AC-11 | Light/dark, 390 px without horizontal scroll, keyboard and screen-reader friendly; typecheck, unit tests and build pass; no regressions in header, home, dashboard, subjects dialog. |

## 6. Design / technical notes

- Route `src/routes/_authenticated/profile.tsx`; reuse `formatFullName` (`src/lib/format-name.ts`),
  `nyu-schools.ts`, the plan/usage source used by `/plans` and the summary quota, the
  enrollments/classes queries, `ThemeToggle`/theme helpers and the reminders status.
- Name lives in `profiles.full_name` (RLS own row). School/program live in auth user metadata
  (`nyu_school`, `nyu_program`). No database migration expected.
- Match the bold look of home/dashboard (theme tokens, motion tokens, reduced motion).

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
| 2026-12-01T05:01:27Z | Requirement analyst | Requirement created | User profile page |
| 2026-12-01T05:01:27Z | Requirement analyst | Requirement ready for build | 11 ACs; view + edit name and school/program; no migration |

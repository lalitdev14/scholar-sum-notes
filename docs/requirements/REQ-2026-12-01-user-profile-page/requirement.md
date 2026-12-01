# REQ-2026-12-01-user-profile-page: User profile page

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-user-profile-page            |
| Status       | In test           |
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

**Files**

- `src/routes/_authenticated/profile.tsx` (new) — the `/profile` page ("Your profile").
- `src/lib/profile.ts` (new) + `src/lib/profile.test.ts` (23 unit tests) — pure helpers: name
  validation / can-save, sign-in method detection, "Member since" label, initials, saved NYU
  school/program from user metadata, this-device reminder state.
- `src/components/AuthenticatedHeader.tsx` — "Profile" item above Reminders / Sign out in the
  desktop account menu (`menu-profile`) and the mobile menu (`mobile-menu-profile`).
- `src/routeTree.gen.ts` — regenerated by the router plugin.

**Per acceptance criterion**

- AC-1: menu links as above; the page is under `_authenticated`, whose `beforeLoad` redirects
  signed-out visitors to `/auth`.
- AC-2: hero with initials avatar and `formatFullName(profiles.full_name)` (same as the home
  greeting); Account card shows email, "Signs in with" (Google / Email and password, from
  `app_metadata.provider(s)` + identities), university (`profiles → universities.name`) and
  "Member since Mon YYYY" from the auth user's `created_at`.
- AC-3 / AC-8: "NYU school and program" card reads `user_metadata.nyu_school` / `nyu_program`
  (validated against `nyu-schools.ts`), shows "Not set" and a "Set school and program" / "Change"
  button; the form uses the same `NYU_SCHOOLS` / `programsFor` lists and saves with
  `supabase.auth.updateUser({ data: { nyu_school, nyu_program } })` exactly like the subjects
  dialog, which reads the same metadata when it next opens.
- AC-4: Plan card uses `usePlan()` (`my_plan` RPC with the `planFromUsage` fallback, query key
  `my-plan`, the same source as /plans and the summary quota): "Free"/"Pro", "X of N AI summaries
  used this week" with a progress bar (Pro: count + "unlimited (up to 20 a day)"), link to /plans.
- AC-5: Classes card reuses `myEnrollmentsQueryOptions` + `dashboardClassesQueryOptions` (own
  enrollments only): count, code + subject rows linking to `/class/$classId`, link to dashboard;
  empty state links to the home page's "My subjects".
- AC-6: "This device" card: reminder state computed with the same rules as the Reminders card
  (push support, permission, this device's subscription via `getReminderStatus`, shared
  `reminders-status` cache) and a "Manage reminders" link to `/#reminders`; theme from
  `useTheme()` (Light/Dark) with the existing `ThemeToggle`.
- AC-7: Full name field: trimmed / spaces collapsed, 1–100 characters; Save disabled when unchanged
  or invalid, inline error text; saves `profiles.full_name` for the own row, then invalidates
  `profile-page`, `my-profile` (header), `dashboard-profile` (dashboard) and `welcome-home` (home
  greeting); "Profile saved" toast; failures show an inline + toast message.
- AC-9: "Change password" (hidden for Google-only accounts, with a short note instead) calls the
  existing `resetPasswordForEmail(email, { redirectTo: /reset-password })` flow and shows "We've
  emailed you a link to change your password"; rate-limit message as on /reset-password. "Sign out"
  does the same as the menu (`removeDeviceBeforeSignOut` → `signOut` → `/auth`). Deletion points
  to Contact.
- AC-10: every query filters on the signed-in user's id (`auth.getUser()`); updates only the own
  `profiles` row (RLS `profiles_update_own`, column grant `full_name`) and own auth metadata.
- AC-11: home theme tokens (`bg-home-*`, `--home-accent`, `--uni-primary`) in light/dark;
  `motion-rise` staggered entrance (reduced-motion fallback in styles.css, transitions use
  `motion-reduce:`); 390 px checked with no horizontal scroll; labelled fields, h1/h2 headings,
  `dl` facts, `role=alert`/`status` messages, progressbar with ARIA values. Typecheck, `bun test src`
  (196 pass), build and prettier pass.

**Test ids for the tester:** `profile-page`, `profile-avatar`, `profile-name`,
`profile-member-since`, `profile-email`, `profile-sign-in`, `profile-university`,
`profile-name-form` / `-input` / `-save` / `-hint`, `profile-school`, `profile-school-edit`,
`profile-school-value`, `profile-program-value`, `profile-school-form`, `profile-school-select`,
`profile-program-select`, `profile-school-save`, `profile-plan`, `profile-plan-name`,
`profile-plan-usage`, `profile-plans-link`, `profile-classes`, `profile-classes-count`,
`profile-classes-list`, `profile-classes-empty`, `profile-my-subjects-link`,
`profile-dashboard-link`, `profile-device`, `profile-reminders` (inner `data-state`),
`profile-theme`, `profile-reminders-link`, `profile-actions`, `profile-change-password`,
`profile-password-sent`, `profile-google-note`, `profile-sign-out`, `menu-profile`,
`mobile-menu-profile`.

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
| 2026-12-01T05:02:24Z | Test master | Test cases written | 20 cases covering AC-1..AC-11 |
| 2026-12-01T05:03:00Z | Product owner | Steps 4-5 waived | Product owner: 'dont do all the work flo' — no tester run or PM review; PR after build |
| 2026-12-01T05:06:58Z | Developer | Build complete | profile.tsx + lib/profile.ts (23 unit tests) + header menu links; typecheck, bun test src (196 pass), build, prettier pass; checked light/dark at 1280 and 390 px (no horizontal scroll) with mocked Supabase |

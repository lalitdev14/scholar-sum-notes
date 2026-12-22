# REQ-2026-12-22-admin-portal-link-for-admins: Admin portal link for admins

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-22-admin-portal-link-for-admins            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-22          |
| Branch       | `claude/admin-portal-link-for-admins` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> add admin portal to super user account lalit (lj2692@nyu.edu already has super admin; show a way to open the admin portal from the student app for admin accounts)

## 2. Problem / goal

The super admin account (lj2692@nyu.edu) already has the super admin role, but since the admin
portal moved to its own page at `/admin` (REQ-2026-12-08-separate-admin-portal) the student app
has no way to get there: the "Admin" link was removed from the header and mobile menu. Admins
have to type `/admin` by hand. Admin accounts should see a clear entry point to the admin portal
from their account menu; students must not.

## 3. Scope

In scope:
- An "Admin portal" item in the account menu (desktop dropdown and mobile menu) shown only to
  accounts with the `admin` or `super_admin` role, linking to `/admin`.
- A short "Admin portal" card on the profile page for admin accounts with the same link.

Out of scope:
- Any change to roles, the database, or how the admin portal signs people in.
- Showing the link to students or to signed-out visitors.

## 4. User stories

- As the super admin, I want an "Admin portal" item in my account menu so I can open the admin
  panel without typing the address.
- As a student, I should not see admin links.

## 5. Acceptance criteria

- **AC-1** Signed in as an `admin` or `super_admin`, the desktop account dropdown shows an
  "Admin portal" item (shield icon) above "Take the tour"; it navigates to `/admin`.
- **AC-2** The mobile menu shows the same "Admin portal" item for admin accounts.
- **AC-3** The profile page shows an "Admin portal" card with an "Open admin portal" button for
  admin accounts only.
- **AC-4** Students (no admin role) see none of these, including while roles are still loading
  (no flash of the link).
- **AC-5** Role detection uses the existing roles hook/server data; no new database access, no
  migration, and no client-side bypass (the admin portal still enforces access itself).
- **AC-6** Works at 390 and 1280 px in light and dark; typecheck, tests and build pass.

## 6. Design / technical notes

Pages and files affected, data or database changes (migrations), environment settings, risks.

## 7. Build summary (developer)

Branch `claude/admin-portal-link` (from `preprod`). No database, migration or server changes.

Files:
- `src/lib/roles.ts` (new) — `hasAdminRole(roles)` (admin or super_admin) and
  `showAdminPortalLink(roles, isPending)` (false while roles load). Unit tests in
  `src/lib/roles.test.ts`.
- `src/hooks/useRoles.ts` — `isAdmin` now uses `hasAdminRole`; adds `showAdminLink`.
- `src/components/AuthenticatedHeader.tsx` — "Admin portal" item (lucide `Shield`) linking to
  `/admin` in the desktop account dropdown (between Reminders and "Take the tour") and in the
  mobile menu (same position), rendered only when `showAdminLink`.
- `src/routes/_authenticated/profile.tsx` — `AdminPortalSection`: "Admin portal" card with an
  "Open admin portal" link-button to `/admin`, above "Guided tour", admin accounts only.

Per AC:
- **AC-1** Dropdown item `menu-admin-portal` above `menu-tour`; TanStack `<Link to="/admin">`.
- **AC-2** Mobile menu item `mobile-menu-admin-portal`, closes the sheet and goes to `/admin`.
- **AC-3** Profile card `profile-admin-portal` / button `profile-open-admin-portal`.
- **AC-4** All three gated by `showAdminPortalLink`, which is false while the roles query is
  pending and for accounts without admin/super_admin. Verified with a DOM observer that the link
  never appears for a student during load.
- **AC-5** Reuses the existing `useRoles` query (`user_roles`, RLS-scoped to own rows); `/admin`
  still checks access itself (its own sign-in / no-access screen).
- **AC-6** Checked at 390 and 1280 px, light and dark, against the built app with a mock
  Supabase (15/15 Playwright checks pass). Screenshots: `evidence/dev-admin-dropdown-1280-{light,dark}.png`,
  `evidence/dev-admin-mobile-menu-390-{light,dark}.png`, `evidence/dev-admin-profile-{390,1280}-{light,dark}.png`,
  `evidence/dev-student-menu-{390,1280}-{light,dark}.png`. `bun run typecheck`, `bun test src`
  (604 pass), `bun run build`, prettier and eslint on changed files all pass.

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
| 2026-12-22T22:46:50Z | Requirement analyst | Requirement created | Admin portal link for admins |
| 2026-12-22T22:47:02Z | Requirement analyst | Requirement written | 6 ACs |
| 2026-12-22T22:47:02Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
| 2026-12-22T22:50:09Z | Developer | Build complete | Admin portal link in dropdown, mobile menu and profile card for admin/super_admin via useRoles (hidden while loading); roles.ts + tests; Playwright mock-Supabase 15/15 at 390/1280 light/dark; typecheck, 604 tests, build, lint pass |

# REQ-2026-12-08-separate-admin-portal: Separate admin portal

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-08-separate-admin-portal            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-08          |
| Branch       | `claude/admin-portal` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> make a seprate portal for admin  instead of login along with all users it should be a seprate lectureloop/admin page

## 2. Problem / goal

Today admins sign in on the same student sign-in page (`/auth`). The admin panel is just another page inside the student app: `/admin` under `_authenticated`, using the student header, with an "Admin" link in the student nav. Admin and student experiences are mixed. Afterwards, `lectureloop.org/admin` should be a self-contained admin portal: its own sign-in screen, its own layout and navigation, and no admin entry points inside the student app.

## 3. Scope

**In scope**

- New admin portal route tree at `/admin` that is not under `_authenticated`.
- **Signed out:** an admin sign-in screen (email + password, plus "Forgot password?" reusing the existing reset flow). It is clearly branded "LectureLoop Admin", has no student sign-up, no Google button and no student marketing.
- **Signed in as admin or super admin:** the existing admin panel content (overview, users, classes, subjects upload, registration settings, plans, announcements, contact messages, deleted classes, audit log), inside a dedicated admin shell. The shell has its own header with "LectureLoop Admin", the admin's name/role, theme toggle and sign out, and a section nav (sidebar on desktop, menu on phones). It does not use the student `AuthenticatedHeader` or the student footer.
- **Signed in as a non-admin:** the admin portal shows "This account doesn't have admin access" with a sign-out / "go to LectureLoop" option. It never shows admin data. Server functions already enforce admin; keep that.
- Remove the "Admin" link from the student header/menu.
- The old `/_authenticated/admin` route is removed so `/admin` resolves only to the portal. Existing bookmarks to `/admin` keep working.
- `noindex` for every admin route, and admin routes excluded from the sitemap.

**Out of scope**

- A separate Supabase project or a separate admin user table. Admins stay ordinary auth users with an `admin`/`super_admin` role in `user_roles`.
- Changing what admins can do (admin features and server functions stay as they are).
- MFA / 2FA (possible follow-up).
- A subdomain such as admin.lectureloop.org.

## 4. User stories

- As an admin, I want to go to lectureloop.org/admin and sign in there, so that I manage the site from a dedicated portal rather than the student app.
- As an admin, I want a clear admin layout with section navigation, so that I can move between users, classes, plans and messages quickly.
- As a student, I want no admin links or admin screens in my app, so that the app stays focused on my classes.
- As the site owner, I want non-admin accounts that reach /admin to see no admin data, so that the portal stays secure.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Visiting `/admin` while signed out shows the admin sign-in screen titled "LectureLoop Admin". It has email, password and "Forgot password?", with no sign-up, Google sign-in or student marketing content. |
| AC-2 | Signing in there with an admin or super-admin account opens the admin portal at `/admin` without passing through the student sign-in page or student dashboard. |
| AC-3 | Signing in there with a non-admin account does not show any admin data. The portal shows "This account doesn't have admin access" with options to sign out or go to the student app. |
| AC-4 | Wrong email/password shows a clear error on the admin sign-in screen. Unconfirmed or NYU-domain rules give the same messages the student sign-in uses. |
| AC-5 | The admin portal uses its own shell: "LectureLoop Admin" header with the admin's name and role, theme toggle, sign out, and a section nav (sidebar ≥1024 px, menu on phones). The student `AuthenticatedHeader` and `SiteFooter` are not rendered. |
| AC-6 | Every existing admin feature still works from the portal: overview, users (role, password, delete), classes (edit/delete/restore), subject upload, registration settings, pro plans, announcements, contact messages, deleted classes and audit log. |
| AC-7 | The student header and mobile menu no longer contain an "Admin" link for any user. |
| AC-8 | Signing out from the portal returns to the admin sign-in screen at `/admin`, not the student `/auth`. |
| AC-9 | Admin routes send `noindex, nofollow` and are absent from `sitemap.xml`. |
| AC-10 | The portal works at 390 px and 1280 px in light and dark, with no horizontal scroll. |
| AC-11 | Typecheck, unit tests and build pass. |

## 6. Design / technical notes

- Create a pathless or path layout such as `src/routes/admin.tsx` (layout with the auth gate) plus children, or `src/routes/admin/route.tsx` + `index.tsx`. Remove `src/routes/_authenticated/admin.tsx`. `routeTree.gen.ts` regenerates via the router plugin (run dev/build); don't hand-edit it.
- Reuse the Supabase browser client and `useRoles()`. The admin sign-in calls `supabase.auth.signInWithPassword`, then checks roles. Keep the existing `admin.functions.ts` server checks (`assertAdmin`) unchanged.
- The session is shared with the student app on the same origin, so signing in at /admin also signs into the student app. Signing out from either signs out of both. That's acceptable; note it in the build summary.
- Reuse the existing reset-password route for "Forgot password?", returning to `/admin` after reset if simple. Otherwise `/reset-password` is fine.
- Keep the offline engine, inactivity sign-out and push wiring out of the admin portal unless trivially needed. The admin portal is online-only.
- Split the current large admin page into sections for the nav (anchors or child routes). Keep the component logic; this is a re-layout, not a rewrite.
- No database or env changes.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

**Changes**

- New route `src/routes/admin.tsx` (`/admin`, outside `_authenticated`, `ssr: false`). It reads the Supabase session in the browser and shows one of: admin sign-in, "Checking access…", "no admin access", or the admin shell. Optional `?section=<id>` picks the section (unknown values fall back to Overview), so old `/admin` bookmarks open the Overview.
- `src/routes/_authenticated/admin.tsx` removed. Its content was split, logic unchanged, into `src/components/admin/AdminOverviewSection.tsx` (stats + recent note activity), `AdminUsersSection.tsx` (directory, roles, password reset, delete account), `AdminClassesSection.tsx` (search/filter, edit, delete, bulk delete with Undo), `AdminSubjectsSection.tsx` and `AdminRegistrationSection.tsx`. The existing `ProPlansAdmin`, `AnnouncementsAdmin`, `ContactMessagesAdmin`, `DeletedClassesAdmin` and `AdminAuditLog` are used as they are.
- `src/components/admin/AdminSignIn.tsx` (sign-in + forgot password, plus the bare admin frame and "LectureLoop Admin" wordmark) and `src/components/admin/AdminShell.tsx` (header + section nav).
- `src/lib/auth-errors.ts`: `friendlyAuthError` / `NYU_ONLY_MESSAGE` moved out of `src/routes/auth.tsx` unchanged so both sign-ins share them; `/auth` now imports them (no behaviour change).
- `src/lib/admin-sections.ts`: section list, `parseAdminSection`, `adminRoleLabel`. Unit tests in `admin-sections.test.ts` and `auth-errors.test.ts`.
- `src/components/AuthenticatedHeader.tsx`: "Admin" nav item (and its `useRoles` call) removed.
- `src/routeTree.gen.ts` regenerated by the router plugin. `admin.functions.ts` (`assertAdmin`), database and env are unchanged.

**Acceptance criteria**

| AC | How it is met |
| -- | ------------- |
| AC-1 | Signed out, `/admin` shows a card titled "LectureLoop Admin" with Email, Password (show/hide) and "Forgot password?". Forgot password sends the existing Supabase reset email to `/reset-password` (the existing reset page). No sign-up, Google button, marketing copy or student footer. |
| AC-2 | The form calls `supabase.auth.signInWithPassword`; the portal listens to the auth state, loads roles with `useRoles()` and renders the shell in place at `/admin`. No redirect to `/auth` or `/dashboard`. |
| AC-3 | No `admin`/`super_admin` role: "This account doesn't have admin access" with "Sign out" and "Go to LectureLoop" (`/dashboard`). Section components are not mounted, so no admin queries run; server functions still reject non-admins (`assertAdmin`). The query cache is cleared when the signed-in account changes so roles are never reused across accounts. |
| AC-4 | Errors go through the shared `friendlyAuthError`, shown inline (`role="alert"`) and as a toast: wrong credentials → "That email and password don't match…", unconfirmed → "Please confirm your email first…", NYU-only → the same NYU message as `/auth`. |
| AC-5 | `AdminShell`: sticky header with "LectureLoop Admin", the admin's name (profile name, else email) and role badge (Admin / Super admin), theme toggle and Sign out. Sidebar nav from 1024 px (`lg`); below that a menu button opens a left sheet with name/role and the same nav. `AuthenticatedHeader` and `SiteFooter` are not used. |
| AC-6 | All sections reachable from the nav: Overview, Users, Classes, Upload subjects, Who can sign up, Pro plans, Announcements, Contact messages, Recently deleted, Audit log. Same components, queries, mutations and dialogs as before. |
| AC-7 | "Admin" removed from `AuthenticatedHeader` nav items, which feed both the desktop nav and the mobile menu. No other `/admin` links exist in the student app. |
| AC-8 | Sign out calls `supabase.auth.signOut()`, clears the query cache and stays on `/admin`, which then shows the admin sign-in. |
| AC-9 | Route `head` sets `<meta name="robots" content="noindex, nofollow">` (and title "LectureLoop Admin"); `staticData.sitemap: false` keeps `/admin` out of `sitemap.xml`. |
| AC-10 | Checked at 390 and 1280 px in light and dark for sign-in and every section: no horizontal page scroll (the wide user table scrolls inside its own container, as before). |
| AC-11 | `bun run typecheck`, `bun test src` (381 pass), `bun run build`, prettier and eslint on changed files all pass. |

**Notes / decisions**

- Sections are one route with a `?section=` search param, not child routes: one gate, one place for `noindex`, and a single route file.
- The session is shared with the student app (same origin): signing in at `/admin` also signs into the student app, and signing out of either signs out of both, as the requirement allows.
- The admin portal does not start the offline engine, inactivity sign-out, updates pop-up or push wiring. Its sign-out does not clear the student offline cache or push device (those stay with the student app's own sign-out), so an admin's unsynced student notes are never dropped from here.
- Dev testing used a local mock Supabase (auth + PostgREST on 127.0.0.1) with fake accounts; requests to real Supabase hosts were blocked and none were made. 80/80 Playwright checks passed. Screenshots: `evidence/dev-admin-*.png`.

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
| 2026-12-08T00:38:40Z | Requirement analyst | Requirement created | Separate admin portal |
| 2026-12-08T00:39:05Z | Requirement analyst | Requirement written | 11 acceptance criteria |
| 2026-12-08T00:39:05Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
| 2026-12-08T00:50:42Z | Developer | Build complete | Admin portal at /admin with own sign-in and shell; old route removed; Admin link removed from student header; noindex + sitemap excluded; typecheck/tests/build pass; 80/80 mocked Playwright checks |

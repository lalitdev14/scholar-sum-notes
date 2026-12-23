# REQ-2026-12-08-admin-branding-and-security: Admin portal branding and secure admin access

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-08-admin-branding-and-security            |
| Status       | PR raised         |
| Requested by | Product owner     |
| Created      | 2026-12-08          |
| Branch       | `claude/admin-security` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> make the branding consistent in admin panel as well , also lets overhoul the database for admin access, make it more secure

## 2. Problem / goal

**Branding.** The new admin portal at `/admin` (PR #120) has its own look. It should use the same LectureLoop brand as the rest of the site: logo mark and wordmark with the Beta tag, typefaces, colour tokens, buttons, cards, light/dark themes and motion.

**Security.** Admin access today rests on a row in `public.user_roles` and an `assertAdmin` check in server functions. That leaves gaps:
- An admin session is only as strong as a password.
- Admin sessions last as long as student sessions (30 days).
- Destructive actions need no re-confirmation.
- The portal gate is only client-side.
- Role changes made outside the app, for example in the Supabase dashboard, are not audited.
- The audit log can be altered by anything with the service role.
- Nothing stops removing the last super admin.
- Failed admin sign-ins aren't limited or recorded.

Afterwards, admin access should be layered: a strong second factor, short sessions, server-enforced gates, tamper-evident auditing and database-level guard rails.

## 3. Scope

**In scope: branding**

- **Admin sign-in, no-access screen and admin shell:** these use the same brand system as the student app and public pages:
  - `GraduationCap` mark and "LectureLoop" wordmark with `BetaTag`, plus an "Admin" pill;
  - the same display and body fonts;
  - existing theme tokens and the bold palette (no ad-hoc colours);
  - shadcn components styled as in the app;
  - the same theme toggle and reduced-motion behaviour.
- **Section headers, empty states, tables, badges and dialogs** inside the portal look consistent with the app.

**In scope: security**

1. **Two-factor authentication (TOTP) for admins**, using Supabase Auth MFA:
   - First sign-in to the portal without a verified factor goes to an enrolment step (QR code + manual secret, verify a 6-digit code). Each later sign-in asks for a 6-digit code.
   - Every admin server function requires the session's assurance level to be `aal2`. Otherwise it refuses with a clear error.
2. **Server-side portal gate.** The portal checks admin role and `aal2` on the server before rendering admin data, so client-only checks are not the only barrier. Non-admins never receive admin data.
3. **Short admin sessions.** In the portal, 30 minutes of inactivity signs the admin out of the portal, with a warning at 25 minutes. An absolute limit of 12 hours since the admin sign-in applies. The student 30-day rule is unchanged for the student app.
4. **Step-up re-authentication** for sensitive actions: changing roles, setting a user's password, deleting a user account, bulk-deleting classes, changing registration settings, changing plans. These require a fresh TOTP code (or password plus code) if the last verification was more than 10 minutes ago. The server enforces this; the UI only prompts.
5. **Sign-in throttling.** After 5 failed admin sign-in or TOTP attempts for an email within 15 minutes, that email is locked out of the admin sign-in for 15 minutes, with a generic error. Every attempt is recorded: success, failure or lockout, with time, hashed IP and user agent. Throttling is enforced on the server.
6. **Database overhaul** (new migration, idempotent, applied in filename order):
   - **No direct role writes:** `user_roles` cannot be written by `authenticated` or `anon` (no INSERT/UPDATE/DELETE grants). Role changes go through a `SECURITY DEFINER` function such as `public.admin_set_role(target uuid, role app_role, grant boolean)`. That function checks the caller is a super admin (or an admin acting only on student accounts in their university), refuses self-demotion of the last super admin, and writes the audit row in the same transaction.
   - **Last super admin is protected:** a trigger on `user_roles` prevents deleting or downgrading the last remaining `super_admin`, whatever the source.
   - **Every role change is audited:** a trigger on `user_roles` writes an audit row for every insert or delete, including changes made directly in the dashboard or with the service role. The actor is recorded as `auth.uid()`, or 'system' when null.
   - **Append-only audit log:** a trigger rejects UPDATE and DELETE on `admin_audit_log` for every role, including the service role. A retention purge older than 2 years runs only through a dedicated function. Rows gain `ip_hash`, `user_agent` and `aal` columns.
   - **New `admin_sign_in_attempts` table:** email hash, success flag, reason, `ip_hash`, user agent and timestamp. RLS is on, with no client access; only super admins can read it through a server function. It is indexed for the throttle query.
   - **`has_role` and `is_reviewer` stay caller-scoped.** They are reviewed so they are `STABLE`, `SECURITY DEFINER` and have `SET search_path = ''` or `public`, with fully qualified names.
   - **Search path and EXECUTE grants:** every `SECURITY DEFINER` function in the schema gets an explicit `search_path`. EXECUTE on admin functions is revoked from `anon` and `PUBLIC`.
   - **Admin policies re-checked:** RLS policies that grant admins wider reads (contact messages, audit log, announcements, plans and others) are reviewed. Where the portal reads through the service role on the server, remove the client-side admin read policies so the browser never has an admin read path.
7. **Audit log UI.** The Audit log section shows the new columns and sign-in attempts (super admin only), with filters by actor, action and date.
8. **Documentation.** `DEPLOYMENT.md` gets:
   - how to apply the migration;
   - how to enable TOTP MFA in Supabase Auth settings;
   - how the first admin enrols;
   - how to recover a locked-out super admin (unenrol the factor in the Supabase dashboard);
   - an optional SQL check that lists admins and their MFA status.

**Out of scope**

- A separate admin subdomain or a separate Supabase project.
- SMS or WebAuthn factors (TOTP only for now).
- IP allowlists.
- Changing student authentication.

## 4. User stories

- As an admin, I want the portal to look like LectureLoop, so that it feels like part of the same product.
- As the site owner, I want admins to need a second factor, so that a leaked password alone cannot open the admin portal.
- As the site owner, I want risky actions to ask for a fresh code, so that an unattended signed-in laptop can't be used to delete accounts.
- As the site owner, I want every role change audited and the audit log un-editable, so that I can trust its history.
- As the super admin, I want the system to stop anyone removing the last super admin, so that I can never be locked out of admin.

## 5. Acceptance criteria

| ID    | Criterion |
| ----- | --------- |
| AC-1  | The admin sign-in, enrolment, code, no-access and portal screens use the LectureLoop mark, wordmark, Beta tag and an "Admin" pill, plus the app's fonts, colour tokens and components, in light and dark. No hard-coded colours outside the theme tokens or the bold palette. |
| AC-2  | An admin with no verified TOTP factor is taken to enrolment after a correct password. They can scan the QR code or type the secret, and must verify a code before seeing any admin data. |
| AC-3  | An admin with a verified factor must enter a valid 6-digit code after the password. A wrong code shows an error; a correct code opens the portal. |
| AC-4  | Every admin server function rejects requests whose session is not `aal2` with "Two-factor verification required", even when the caller has the admin role. |
| AC-5  | The portal's admin data is only served after a server-side role + `aal2` check. A non-admin, or an admin at `aal1`, receives no admin data. |
| AC-6  | After 25 minutes without activity in the portal, a warning appears. At 30 minutes the admin is signed out of the portal and returned to the admin sign-in. A 12-hour absolute limit applies. |
| AC-7  | These actions require a TOTP code entered within the last 10 minutes, enforced on the server: role change, set user password, delete user, bulk delete classes, change registration settings, change plans. The UI prompts for the code and then completes the action. |
| AC-8  | After 5 failed password or TOTP attempts for one email within 15 minutes, further admin sign-in attempts for that email are refused for 15 minutes with a generic message. Attempts are recorded in `admin_sign_in_attempts`. |
| AC-9  | The migration revokes client writes on `user_roles`. Role changes work only through the new security-definer function, which enforces the super-admin and university rules and writes an audit row. |
| AC-10 | A database trigger prevents removing or downgrading the last `super_admin`, including through the service role. |
| AC-11 | Every insert or delete on `user_roles` creates an `admin_audit_log` row, including changes made outside the app. |
| AC-12 | UPDATE and DELETE on `admin_audit_log` are rejected for every role, except the dedicated retention function deleting rows older than 2 years. |
| AC-13 | Every `SECURITY DEFINER` function has an explicit `search_path`. Admin RPCs are not executable by `anon` or `PUBLIC`. |
| AC-14 | Client-side admin read RLS policies that the portal no longer needs are removed. The student app keeps working, including announcements display and contact form submit. |
| AC-15 | The Audit log section shows actor, action, target, time, `aal` and the IP hash, with filters. Super admins also see sign-in attempts. |
| AC-16 | `DEPLOYMENT.md` documents the migration, enabling MFA, first enrolment, recovery and the MFA status check. |
| AC-17 | The migration runs cleanly twice in a row on a database that has all earlier migrations (idempotent), and on a fresh database. |
| AC-18 | Typecheck, unit tests and build pass. |

## 6. Design / technical notes

- Supabase Auth MFA: `supabase.auth.mfa.enroll({ factorType: 'totp' })`, `challenge`, `verify`, `getAuthenticatorAssuranceLevel()`. On the server, read the `aal` claim from the verified JWT in the auth middleware context. Step-up "last verified" can use the `amr` claim timestamps for `totp`, or a server-issued short-lived record.
- Throttling needs a server-side sign-in path: a server function that calls `signInWithPassword` with the anon key on the server and returns the session to the client, or a pre-check function that consults and records attempts. Choose the simplest design that can't be bypassed for the admin portal, and explain it. A throttle that the client could skip by calling Supabase directly only protects the portal flow. That's acceptable because admin functions also require `aal2`; note this.
- Hash IPs with SHA-256 and a server-side pepper. If an env var is needed, add it to `.env.example` and `DEPLOYMENT.md`. Never commit a real value.
- Keep `assertAdmin` as the single gate and extend it (role + aal2 + optional step-up), rather than scattering checks.
- Test SQL locally without the live database. For example, use `@electric-sql/pglite` or a throwaway local Postgres if available, with stub `auth` schema functions (`auth.uid()`, `auth.role()`), to prove the triggers, grants and function rules (AC-9 to AC-13, AC-17). Never connect to the live Supabase.
- The live database is shared by pre-prod and production. The user applies the migration by hand in the SQL editor after merge. The migration must not break the current production code that is still deployed before release. In particular, if the old code writes `user_roles` directly from the server via the service role, that path must keep working or be switched in the same release. Call out the deploy order in the PR.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

**Design in one paragraph.** One server-side gate, `assertAdmin` in `src/lib/admin-gate.server.ts`,
is used by every admin server function. It checks four things in order: the role (read with the
service role), `aal2` in the verified JWT, the 12-hour absolute limit (the earliest non-TOTP `amr`
timestamp) and, for sensitive actions, a TOTP `amr` timestamp from the last 10 minutes. Admin
password sign-in and the TOTP verify go through server functions (`src/lib/admin-auth.functions.ts`),
which record every attempt and enforce the throttle. The browser then calls
`supabase.auth.setSession` with the returned tokens. Someone who calls Supabase directly skips the
throttle, but they only get `aal1`, and every admin server function and the `admin_set_role` RPC
refuse `aal1`. That is the trade-off section 6 allows. Pure rules (timeouts, step-up freshness,
throttle decision) live in `src/lib/admin-security.ts` and are unit-tested.

| AC    | How it is met                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1  | `src/components/admin/AdminBrand.tsx`: mark + "LectureLoop" wordmark + Beta tag + violet "Admin" pill on a dark header bar. `html.admin-portal` in `src/theme.css` remaps the shadcn tokens to the app's bold palette (violet, Space Grotesk headings, rounded-full buttons) only while the portal is mounted. Used on sign-in, enrolment, code, no-access, error and portal screens, light and dark. Evidence: `evidence/dev-signin-*`, `dev-enrol-*`, `dev-code-*`, `dev-no-access-*`, `dev-shell-*`, `dev-menu-390-*`.  |
| AC-2  | `getAdminPortalAccess` returns `mfa_required`; with no verified factor `AdminTotpEnrol` (`AdminMfa.tsx`) removes stale unverified factors, enrols TOTP, shows the QR code and the typed secret (copy button) and requires a verified code (server `adminVerifyTotp`).                                                                                                                                                                                                                                                      |
| AC-3  | With a verified factor, `AdminTotpChallenge` asks for the 6-digit code. Wrong code: inline error "That code isn't right. Check your authenticator app and try again."; correct code: session becomes `aal2` and the portal opens.                                                                                                                                                                                                                                                                                          |
| AC-4  | `assertAdmin` throws "Two-factor verification required" unless `aal` is `aal2`, for every function in `admin.functions.ts` and `admin-auth.functions.ts` (via `adminScope`). Unit tests: `src/lib/admin-gate.server.test.ts`; E2E check calls a server function with an `aal1` token.                                                                                                                                                                                                                                      |
| AC-5  | The portal renders only after `getAdminPortalAccess` (server: role + `aal2`) returns `ok`; all data comes from gated server functions. After migration part 2 the browser has no direct read access to admin tables (audit log, other users' roles, contact messages, hidden announcements, enrolments of others).                                                                                                                                                                                                         |
| AC-6  | `AdminIdleGuard.tsx`: activity is shared across tabs (`localStorage` key `lectureloop.admin.lastActivity`); warning dialog with countdown at 25 min, local sign-out at 30 min with a notice on the sign-in screen. 12 hours after sign-in the server refuses (`SESSION_EXPIRED`) and the client signs out. Tested with Playwright `page.clock` (no test-only timeout in the app).                                                                                                                                          |
| AC-7  | Server: `adminScope(context, { stepUp: true })` on `setUserRole`, `setUserPassword`, `deleteUserAccount`, `deleteClasses`, `purgeClasses`, `updateRegistrationSettings`, `setUserPlan`, `handleProRequest`; `admin_set_role` also checks the TOTP `amr` is within 600 s. UI: `AdminStepUp.tsx` opens a code dialog, verifies, then completes the original action.                                                                                                                                                          |
| AC-8  | `adminPasswordSignIn` / `adminVerifyTotp` check `admin_sign_in_attempts` by peppered email hash: 5 failures (bad password or bad code) in 15 minutes lock the email for 15 minutes with the generic "Too many sign-in attempts. Please wait 15 minutes and try again." Locked attempts are recorded (reason `locked`) but don't extend the count; only a full success (`totp_ok`) resets it.                                                                                                                               |
| AC-9  | Migration part 1 revokes INSERT/UPDATE/DELETE on `user_roles` from `anon`/`authenticated` (and TRUNCATE from `service_role`) and drops client write policies. New `admin_set_role(_target, _role, _grant, _ip_hash, _user_agent)` (SECURITY DEFINER): `aal2` + fresh code, super admin for admin/super roles, admins only for students in their university, no self-demotion. `setUserRole` now calls it.                                                                                                                  |
| AC-10 | Trigger `user_roles_protect_last_super_admin` (BEFORE DELETE/UPDATE) plus a TRUNCATE guard; applies to the service role, the owner and cascades from `auth.users`.                                                                                                                                                                                                                                                                                                                                                         |
| AC-11 | Trigger `user_roles_audit` (AFTER INSERT/UPDATE/DELETE) writes `admin_audit_log`; actor is `auth.uid()` or `system` for dashboard/service-role/sign-up changes.                                                                                                                                                                                                                                                                                                                                                            |
| AC-12 | Append-only trigger on `admin_audit_log` blocks UPDATE/DELETE/TRUNCATE for every role, plus revoked grants; the only exception is `purge_admin_audit_log()` (service role only) deleting rows older than 2 years. The FK on `actor_id` was dropped because its ON DELETE SET NULL would have updated audit rows.                                                                                                                                                                                                           |
| AC-13 | A loop sets `search_path = ''` (or the existing explicit one) on every SECURITY DEFINER function in `public`; `has_role` / `is_reviewer` recreated with `search_path ''`. EXECUTE revoked from PUBLIC and anon on admin RPCs.                                                                                                                                                                                                                                                                                              |
| AC-14 | Migration part 2 (`20261208120100_admin_client_policies.sql`) drops admin read/write policies no longer needed: audit log select, announcements admin writes (select = active only), contact messages admin read/update/delete (insert kept), other users' `user_roles`, `enrollments`, and admin policies on classes/universities/faculty requests. Kept: feedback admin policies and `profiles` reviewer read (used by the student Feedback page). Announcements and contact inbox admin pages now use server functions. |
| AC-15 | `AdminAuditLog.tsx`: table with time, actor, action, target, AAL and IP hash; filters for actor email, action and date range (`getAuditLog`). Super admins also see "Admin sign-in attempts" (`getSignInAttempts`) with outcome/date filters; email hashes matching current admins are labelled.                                                                                                                                                                                                                           |
| AC-16 | `DEPLOYMENT.md` section 3e: deploy order, enabling TOTP, first enrolment, recovery (lost authenticator, throttle lockout, last super admin), MFA status SQL, retention; env var table and "Security settings" updated. `ADMIN_AUDIT_PEPPER` added to `.env.example` (empty).                                                                                                                                                                                                                                               |
| AC-17 | Local PostgreSQL 16 with stubs: all migrations applied to a fresh DB, then part 1 and part 2 each re-run a second time without error; a second DB with only part 1 also re-run. Log: `evidence/dev-sql-test.log`.                                                                                                                                                                                                                                                                                                          |
| AC-18 | `bun run typecheck`, `bun test src`, `bun run build`, prettier and eslint on changed files pass (see results below).                                                                                                                                                                                                                                                                                                                                                                                                       |

**Testing done by the developer (no live Supabase, no real accounts).**

- SQL (`evidence/dev-sql-test.log`): throwaway local PostgreSQL 16. Stubbed: Supabase roles
  (`anon`, `authenticated`, `service_role`, ...), `auth.users`, `auth.mfa_factors`, `auth.uid()`,
  `auth.role()`, `auth.jwt()` (same implementation as Supabase: they read `request.jwt.claims`),
  the `storage` schema and Supabase's default privileges. JWT claims (`aal`, `amr`) simulated with
  `set_config`. Results: 57 behaviour checks (AC-9 to AC-13), 13 final policy checks (AC-14, after
  part 2) and 6 production-compatibility checks (only part 1: the live `main` code's browser reads
  and service-role role changes still work) - all PASS.
- Unit: `src/lib/admin-security.test.ts` (19) and `src/lib/admin-gate.server.test.ts` (6).
- UI: Playwright against a mock Supabase (auth, MFA, PostgREST, storage) on localhost: 48/48
  checks (sign-in, enrolment, wrong/right code, aal1 refused, step-up, idle warning and sign-out
  via `page.clock`, lockout after 5 failures, audit log filters, branding in light/dark at 1280
  and 390 px). Screenshots: `evidence/dev-*.png`.

**Deploy order (the live database is shared by pre-prod and production).**

1. Supabase → Authentication → Multi-Factor: enable TOTP (don't enforce globally).
2. SQL editor: run `supabase/migrations/20261208120000_admin_security.sql` (part 1). Safe with the
   code live on `main`; safe to re-run.
3. Vercel: add `ADMIN_AUDIT_PEPPER` (`openssl rand -hex 32`) to Production and Preview.
4. Merge the PR into `preprod`; test with a test admin on pre-prod.
5. Merge the release PR `preprod` → `main`.
6. After the release is live: run `supabase/migrations/20261208120100_admin_client_policies.sql`
   (part 2). Running it earlier breaks the old live admin pages (audit log, announcements,
   contact messages), which read those tables from the browser.

**Risks and recovery.**

- Lockout: once deployed, every admin needs an authenticator app. A lost authenticator is
  fixed by deleting the factor in Supabase → Auth → Users (they re-enrol). A throttle lock
  expires after 15 minutes or can be cleared by deleting recent `admin_sign_in_attempts` rows.
  The last super admin can't be removed even from the SQL editor: add a second super admin first.
  Keep at least two people with Supabase dashboard access.
- Old browser-direct admin paths keep working until part 2 is run; if part 2 is forgotten, admin
  tables stay readable by admins from the browser (same as today, not worse).
- `ADMIN_AUDIT_PEPPER` missing: hashes still work (unpeppered) and the server logs a warning.
- The throttle protects the portal's sign-in only; direct Supabase password sign-in gives `aal1`,
  which every admin path refuses.
- Pre-prod and production share the database, so part 1's tightened `user_roles` writes apply to
  both immediately; tested to keep the live service-role `setUserRole` path working.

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
| 2026-12-08T03:27:41Z | Requirement analyst | Requirement created | Admin portal branding and secure admin access |
| 2026-12-08T03:28:31Z | Requirement analyst | Requirement written | 18 acceptance criteria |
| 2026-12-08T03:28:31Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
| 2026-12-08T04:04:11Z | Developer | Build complete | TOTP MFA + aal2 gate, step-up, idle/12h sessions, sign-in throttle, branded portal, audit log UI; 2 migrations (part 2 after release). typecheck/423 unit tests/build pass; SQL 57+13+6 PASS on local stub Postgres; Playwright 48/48 vs mock Supabase. |

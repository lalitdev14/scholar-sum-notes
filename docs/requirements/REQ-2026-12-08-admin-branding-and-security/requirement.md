# REQ-2026-12-08-admin-branding-and-security: Admin portal branding and secure admin access

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-08-admin-branding-and-security            |
| Status       | In build          |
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

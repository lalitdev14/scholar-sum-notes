# REQ-2026-12-08-admin-two-factor-off-switch: Admin two-factor off switch

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-08-admin-two-factor-off-switch            |
| Status       | In test           |
| Requested by | Product owner     |
| Created      | 2026-12-08          |
| Branch       | `claude/admin-mfa-toggle` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> diable the 2 factor for now

## 2. Problem / goal

PR #122 made TOTP two-factor mandatory for the admin portal. The checks live in three places:
- the server gate `assertAdmin` (`aal2`);
- step-up for sensitive actions (a TOTP code from the last 10 minutes);
- the database function `admin_set_role` (`aal2` + fresh TOTP).

The product owner wants two-factor switched off for now, without losing the rest of the hardening, and able to turn it back on later with one setting.

## 3. Scope

**In scope**

- **A single on/off switch, stored in the database** (one source of truth), for example a one-row table `public.admin_security_settings` with `require_mfa boolean NOT NULL DEFAULT false`. It is read by:
  - the server gate (through the service role, cached for 60 s at most);
  - the portal sign-in flow;
  - `admin_set_role`.
- RLS is on with no client access. It can only be changed in the SQL editor, or by the service role. Changes are audited via a trigger into `admin_audit_log`.
- **With `require_mfa = false` (the new default):**
  - Admin sign-in is email + password only. There is no enrolment or code screen, and admins who already enrolled a factor are not asked for a code.
  - The server gate accepts `aal1` sessions for admins. The role check, the 12-hour absolute limit, the 30-minute idle sign-out, throttling and attempt logging all stay.
  - **Step-up** for sensitive actions asks for the admin's **password** again if the last password verification is older than 10 minutes. The server enforces this through the session's `amr` password timestamp, or an equivalent server-side check. The UI prompt says "Confirm your password".
  - `admin_set_role` accepts `aal1` and requires a fresh password authentication instead of a fresh TOTP. Its super-admin, university and last-super-admin rules are unchanged.
- **With `require_mfa = true`:** the behaviour is exactly as shipped in #122 (TOTP enrolment, code, `aal2`, TOTP step-up).
- **New idempotent migration** (timestamp after `20261208120100`) that creates the settings table and updates `admin_set_role`. It must work whether or not part 2 (`20261208120100`) has been applied yet.
- `DEPLOYMENT.md`: how to turn two-factor on or off (one SQL statement), and that Supabase's MFA setting can stay enabled either way.

**Out of scope**

- A toggle in the admin UI.
- Removing any MFA code; keep it for when the switch is turned on.

## 4. User stories

- As the site owner, I want admin two-factor off for now, so that admins can sign in with just their password.
- As the site owner, I want to turn two-factor back on with one setting, so that I don't need a code change later.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | With `require_mfa = false`, an admin signs in at `/admin` with email and password and reaches the portal with no enrolment or code step, including admins who already have a TOTP factor. |
| AC-2 | With `require_mfa = false`, every admin server function works for an `aal1` admin session. Non-admins are still refused. |
| AC-3 | With `require_mfa = false`, sensitive actions ask for the password again if the last password verification is more than 10 minutes old, enforced on the server. A wrong password shows an error, counts toward throttling, and the action does not run. |
| AC-4 | With `require_mfa = false`, role changes through `admin_set_role` work at `aal1` with a fresh password authentication. All other rules are unchanged. |
| AC-5 | With `require_mfa = true`, behaviour matches #122: enrolment, code, `aal2` enforced, TOTP step-up. Existing tests for that path still pass. |
| AC-6 | The 30-minute idle sign-out, 12-hour limit, sign-in throttling, attempt logging, last-super-admin guard, role audit trigger and append-only audit log are unchanged. |
| AC-7 | Changing `require_mfa` writes an audit row. Clients cannot read or write the settings table. |
| AC-8 | The migration is idempotent, and works with and without `20261208120100` applied. Tested on a local Postgres, never the live database. |
| AC-9 | `DEPLOYMENT.md` explains the switch. Typecheck, unit tests and build pass. |

## 6. Design / technical notes

- Main files: `src/lib/admin-gate.server.ts`, `src/lib/admin-security.ts`, `src/lib/admin-auth.functions.ts` / `admin-auth.server.ts`, `src/components/admin/AdminMfa.tsx`, `AdminStepUp.tsx`, `src/routes/admin.tsx`, and `supabase/migrations/20261208120000_admin_security.sql` (for reference; don't edit an already-applied migration, add a new one).
- The portal needs to know the mode before showing the code screen. Expose it through the existing portal-access server function, never trusting the client.
- Default to `false` if the settings row is missing or unreadable? No: missing row means `false` (the requested state), but a read error should fail closed (refuse admin access with a clear error).

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

**Switch.** New migration `supabase/migrations/20261208130000_admin_mfa_switch.sql` creates the
one-row table `public.admin_security_settings (id boolean PK = true, require_mfa boolean NOT NULL
DEFAULT false, updated_at)` with the row seeded as `false`, RLS on, no policies, no grants for
`anon`/`authenticated` (service role: select/insert/update only), an AFTER row trigger that writes
`security.require_mfa` audit rows, and a TRUNCATE guard. It `CREATE OR REPLACE`s `admin_set_role`,
which now reads the switch (missing row = false; unreadable = error, so it fails closed).

**Server.** `src/lib/admin-settings.server.ts` `getRequireMfa()` reads the switch with the service
role, caches a good read for at most 60 s, treats a missing row as `false` and throws
`SETTINGS_UNAVAILABLE_MESSAGE` on a read error (not cached). `assertAdmin`
(`admin-gate.server.ts`) uses it: role first, then `isAalAccepted(aal, requireMfa)`, the 12-hour
limit, and step-up by `isStepUpFreshFor(claims, now, "totp" | "password")`.
`getAdminPortalAccess` returns `unavailable` (fail closed) when the switch can't be read and tells
the portal the step-up method. New server function `adminConfirmPassword` (two-factor off only,
admins only): throttled like a sign-in, wrong password recorded as `bad_password`, correct one as
`step_up_ok`; it returns a fresh session (its `amr` password timestamp is what the gate and
`admin_set_role` check) and ends the previous session. Shared rules live in
`src/lib/admin-security.ts` (`isAalAccepted`, `passwordVerifiedAt`, `isPasswordStepUpFresh`,
`isStepUpFreshFor`, `stepUpMethod`, `stepUpRequiredMessage`, `throttleDecision(..., { requireMfa })`).

**UI.** `AdminStepUpProvider` takes `method` from the server: "Confirm your password" dialog with a
password field when off, the unchanged 6-digit code dialog when on. `/admin` shows the
"Admin access is paused..." message for `unavailable`. The sign-in card no longer promises a code.
The TOTP enrolment/challenge screens are unchanged and only appear when the server says
`mfa_required` (switch on).

| AC | How it is met | Evidence |
| --- | --- | --- |
| AC-1 | With `require_mfa = false`, an aal1 session is `ok` in `getAdminPortalAccess`, so no enrolment or code screen, also for an admin with a verified factor. | `dev-off-password-only-portal-1280.png`, `dev-off-enrolled-admin-no-code-1280.png`, `dev-ui-test.log` |
| AC-2 | `assertAdmin` (the single gate of every admin server function) accepts aal1/aal2 when off; the role check runs first, so non-admins are still refused. | `admin-gate.server.test.ts` ("two-factor off") |
| AC-3 | Off: `{ stepUp: true }` actions need an `amr` password entry from the last 10 min (server: `isPasswordStepUpFresh`, message "Confirm your password to continue."). The UI asks "Confirm your password"; a wrong password shows "That password isn't right.", is recorded as `bad_password` (counts toward the 5-in-15-min lockout) and the action doesn't run. The server refused a stale session even after the browser's prompt. | `dev-off-stepup-*.png`, `dev-ui-test.log`, unit tests |
| AC-4 | `admin_set_role` off: aal1 or aal2 plus a password `amr` entry from the last 600 s; on: unchanged aal2 + TOTP. Super-admin, university, own-role and last-super-admin rules unchanged. | `dev-sql-test.log` (AC-4 block) |
| AC-5 | On: `isAalAccepted` requires aal2, step-up is TOTP, enrolment/code screens shown; all #122 tests still pass (gate tests run with the switch on). | `dev-on-enrol-1280.png`, `dev-on-code-1280.png`, `dev-sql-test.log` (AC-5 block), unit tests |
| AC-6 | Idle guard, 12-hour check, throttle limits, attempt logging, last-super-admin trigger, role audit trigger and append-only audit log are untouched (verified in SQL). With the switch off a correct password completes a sign-in, so it clears earlier failures (with it on, only a correct code does, as before). | `dev-sql-test.log` (AC-6 block), `admin-security.test.ts` |
| AC-7 | Audit trigger on insert/update/delete (actor, old/new, db_role); truncate refused; anon/authenticated get "permission denied" for select/insert/update. | `dev-sql-test.log` (AC-7 block) |
| AC-8 | Idempotent (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`, `DROP TRIGGER IF EXISTS`, `CREATE OR REPLACE`). Tested on local PostgreSQL 16 with a stubbed Supabase schema: all 48 migrations; scenario A without part 2, B with part 2 first, C new migration then part 2, each run twice: 52/52 checks pass in A and B, and in C. | `dev-sql-test.log` |
| AC-9 | DEPLOYMENT.md 3e: the switch, the one-statement on/off SQL, Supabase MFA can stay enabled, deploy order. `bun run typecheck`, `bun test src` (442 pass), `bun run build`, prettier + eslint on changed files pass. | this summary |

**Notes for test / PM.**
- A password confirmation is a fresh password sign-in, so with the switch off the server's
  12-hour limit counts from the latest password entry (the portal page keeps signing out 12 h after
  its own sign-in).
- With the switch off, an admin already signed in to the student app in the same browser reaches
  the portal without the admin form (any aal1 admin session is accepted, per AC-2).
- The server caches the switch for up to 60 s, so a change takes up to a minute to apply in the app
  (`admin_set_role` applies it at once).

**Deploy order.** 1) SQL editor: run `20261208130000_admin_mfa_switch.sql` (needs part 1; part 2
optional; safe to re-run). 2) Merge into `preprod` and test. 3) Release `preprod` → `main`. Code
before the migration fails closed ("Admin access is paused") until it runs.

**Turn two-factor on later:**
`insert into public.admin_security_settings (id, require_mfa) values (true, true) on conflict (id) do update set require_mfa = excluded.require_mfa;`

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
| 2026-12-08T05:19:00Z | Requirement analyst | Requirement created | Admin two-factor off switch |
| 2026-12-08T05:19:32Z | Requirement analyst | Requirement written | 9 acceptance criteria |
| 2026-12-08T05:19:32Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
| 2026-12-08T16:35:07Z | Developer | Build complete | require_mfa switch (default off) in admin_security_settings; gate, portal, step-up and admin_set_role read it; password step-up; SQL 52/52 x3 scenarios; UI 18/18 on mocked Supabase; typecheck/tests/build pass |

# REQ-2026-12-08-admin-two-factor-off-switch: Admin two-factor off switch

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-08-admin-two-factor-off-switch            |
| Status       | In build          |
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

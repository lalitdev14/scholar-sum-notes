import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  LOCKOUT_MESSAGE,
  NOT_ADMIN_MESSAGE,
  SETTINGS_UNAVAILABLE_MESSAGE,
  WRONG_CODE_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
  isAalAccepted,
  isAbsoluteExpired,
  parseAal,
  signedInAt,
  stepUpMethod,
  type StepUpMethod,
  type TokenClaims,
} from "@/lib/admin-security";

/**
 * Admin portal sign-in, run on the server so every attempt is counted and recorded and a
 * locked-out email is refused before Supabase is asked:
 *
 *   1. adminPasswordSignIn: email + password → an aal1 session (or a generic lockout refusal).
 *      With two-factor off (admin_security_settings.require_mfa = false) that is the whole
 *      sign-in.
 *   2. adminVerifyTotp (two-factor on): a 6-digit code for the account's factor → an aal2
 *      session. Also used to finish enrolment and for step-up codes before sensitive actions.
 *   3. adminConfirmPassword (two-factor off): the password again → a fresh session whose
 *      password timestamp satisfies step-up for 10 minutes.
 *
 * With two-factor on, someone could skip this throttle by calling Supabase Auth directly, but
 * that only gets an aal1 session, which the admin gate and admin_set_role refuse. With it off,
 * Supabase's own rate limits on its password endpoint still apply.
 */

/** The two-factor switch, or null when it can't be read (callers then refuse: fail closed). */
async function readRequireMfa(): Promise<boolean | null> {
  const { getRequireMfa } = await import("@/lib/admin-settings.server");
  return getRequireMfa().catch(() => null);
}

type SignInResult =
  | { ok: true; session: { access_token: string; refresh_token: string } }
  | { ok: false; code: "locked" | "invalid" | "unavailable" | "other"; message: string };

export const adminPasswordSignIn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({
        email: z.string().trim().toLowerCase().email().max(320),
        password: z.string().min(1).max(200),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<SignInResult> => {
    const auth = await import("@/lib/admin-auth.server");
    const requireMfa = await readRequireMfa();
    if (requireMfa === null)
      return { ok: false, code: "unavailable", message: SETTINGS_UNAVAILABLE_MESSAGE };
    const hash = auth.emailHash(data.email);
    const throttle = await auth.checkThrottle(hash, { requireMfa });
    if (throttle.locked) {
      await auth.recordAttempt(hash, false, "locked");
      return { ok: false, code: "locked", message: LOCKOUT_MESSAGE };
    }
    const res = await auth.passwordSignIn(data.email, data.password);
    if (!res.ok) {
      // Supabase's own rate limit isn't a wrong password: don't count it.
      if (res.status !== 429) await auth.recordAttempt(hash, false, "bad_password");
      return {
        ok: false,
        code: res.status === 400 || res.status === 401 ? "invalid" : "other",
        message: res.message,
      };
    }
    await auth.recordAttempt(hash, true, "password_ok");
    return {
      ok: true,
      session: { access_token: res.data.access_token, refresh_token: res.data.refresh_token },
    };
  });

type VerifyResult =
  | { ok: true; session: { access_token: string; refresh_token: string } }
  | { ok: false; code: "locked" | "wrong_code" | "no_factor" | "other"; message: string };

export const adminVerifyTotp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
        /** Only for finishing enrolment (an unverified factor); otherwise the verified one. */
        factorId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<VerifyResult> => {
    const auth = await import("@/lib/admin-auth.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const token =
      getRequest()
        ?.headers.get("authorization")
        ?.replace(/^Bearer /, "") ?? "";
    const claims = (context.claims ?? {}) as TokenClaims & { email?: string };
    const hash = auth.emailHash(String(claims.email ?? context.userId));

    // If the switch can't be read, count with the stricter two-factor rule.
    const throttle = await auth.checkThrottle(hash, {
      requireMfa: (await readRequireMfa()) ?? true,
    });
    if (throttle.locked) {
      await auth.recordAttempt(hash, false, "locked");
      return { ok: false, code: "locked", message: LOCKOUT_MESSAGE };
    }
    const factorId = data.factorId ?? (await auth.verifiedTotpFactor(token));
    if (!factorId) {
      return {
        ok: false,
        code: "no_factor",
        message: "Set up two-factor authentication first.",
      };
    }
    const res = await auth.verifyTotp(token, factorId, data.code);
    if (!res.ok) {
      const wrong = res.status === 400 || res.status === 422;
      if (res.status !== 429) await auth.recordAttempt(hash, false, "bad_code");
      return wrong
        ? { ok: false, code: "wrong_code", message: WRONG_CODE_MESSAGE }
        : { ok: false, code: "other", message: res.message };
    }
    await auth.recordAttempt(hash, true, "totp_ok");
    return {
      ok: true,
      session: { access_token: res.data.access_token, refresh_token: res.data.refresh_token },
    };
  });

type ConfirmPasswordResult =
  | { ok: true; session: { access_token: string; refresh_token: string } }
  | {
      ok: false;
      code: "locked" | "wrong_password" | "not_needed" | "unavailable" | "other";
      message: string;
    };

/**
 * Step-up with two-factor off: the admin re-enters their password. The server checks it with
 * Supabase (counted by the sign-in throttle like a sign-in attempt), returns the new session
 * (its `amr` password timestamp is what the admin gate and admin_set_role check for 10
 * minutes), and ends the previous session. Refused when two-factor is on (a code is needed
 * then) and for non-admins.
 */
export const adminConfirmPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ password: z.string().min(1).max(200) }).parse(input),
  )
  .handler(async ({ data, context }): Promise<ConfirmPasswordResult> => {
    const auth = await import("@/lib/admin-auth.server");
    const { rolesOf } = await import("@/lib/admin-gate.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const requireMfa = await readRequireMfa();
    if (requireMfa === null)
      return { ok: false, code: "unavailable", message: SETTINGS_UNAVAILABLE_MESSAGE };
    if (requireMfa)
      return {
        ok: false,
        code: "not_needed",
        message: "Two-factor sign-in is on: confirm with a code from your authenticator app.",
      };
    const roles = await rolesOf(context.userId);
    if (!roles.has("admin") && !roles.has("super_admin"))
      return { ok: false, code: "other", message: NOT_ADMIN_MESSAGE };

    const claims = (context.claims ?? {}) as TokenClaims & { email?: string };
    const email = String(claims.email ?? "")
      .trim()
      .toLowerCase();
    if (!email) return { ok: false, code: "other", message: "Sign in again to continue." };
    const hash = auth.emailHash(email);
    const throttle = await auth.checkThrottle(hash, { requireMfa });
    if (throttle.locked) {
      await auth.recordAttempt(hash, false, "locked");
      return { ok: false, code: "locked", message: LOCKOUT_MESSAGE };
    }
    const res = await auth.passwordSignIn(email, data.password);
    if (!res.ok) {
      if (res.status !== 429) await auth.recordAttempt(hash, false, "bad_password");
      return res.status === 400 || res.status === 401
        ? { ok: false, code: "wrong_password", message: WRONG_PASSWORD_MESSAGE }
        : { ok: false, code: "other", message: res.message };
    }
    await auth.recordAttempt(hash, true, "step_up_ok");
    const previous =
      getRequest()
        ?.headers.get("authorization")
        ?.replace(/^Bearer /, "") ?? "";
    await auth.revokeSession(previous);
    return {
      ok: true,
      session: { access_token: res.data.access_token, refresh_token: res.data.refresh_token },
    };
  });

export type AdminPortalAccess =
  | { state: "not_admin" }
  | { state: "expired" }
  | { state: "mfa_required" }
  | { state: "unavailable"; message: string }
  | {
      state: "ok";
      role: "super_admin" | "admin";
      name: string;
      email: string;
      signedInAt: number | null;
      /** How this portal confirms sensitive actions (from the two-factor switch). */
      stepUp: StepUpMethod;
    };

/**
 * The portal's server-side gate, asked before any admin data is shown: role, then the
 * two-factor switch (unreadable → "unavailable", fail closed), the 12-hour limit, then the
 * assurance level (aal2 with two-factor on; aal1 is enough with it off). Only "ok" leads to
 * the admin shell (whose data comes from the gated admin server functions).
 */
export const getAdminPortalAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminPortalAccess> => {
    const { rolesOf } = await import("@/lib/admin-gate.server");
    const claims = (context.claims ?? {}) as TokenClaims & { email?: string };
    const roles = await rolesOf(context.userId);
    if (!roles.has("admin") && !roles.has("super_admin")) return { state: "not_admin" };
    const requireMfa = await readRequireMfa();
    if (requireMfa === null) return { state: "unavailable", message: SETTINGS_UNAVAILABLE_MESSAGE };
    if (isAbsoluteExpired(claims, Date.now())) return { state: "expired" };
    if (!isAalAccepted(parseAal(claims), requireMfa)) return { state: "mfa_required" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("profiles")
      .select("full_name")
      .eq("id", context.userId)
      .maybeSingle();
    const email = String(claims.email ?? "");
    return {
      state: "ok",
      role: roles.has("super_admin") ? "super_admin" : "admin",
      name: data?.full_name || email,
      email,
      signedInAt: signedInAt(claims),
      stepUp: stepUpMethod(requireMfa),
    };
  });

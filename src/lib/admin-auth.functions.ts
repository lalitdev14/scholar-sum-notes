import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  LOCKOUT_MESSAGE,
  WRONG_CODE_MESSAGE,
  isAbsoluteExpired,
  parseAal,
  signedInAt,
  type TokenClaims,
} from "@/lib/admin-security";

/**
 * Admin portal sign-in, run on the server so every attempt is counted and recorded and a
 * locked-out email is refused before Supabase is asked:
 *
 *   1. adminPasswordSignIn: email + password → an aal1 session (or a generic lockout refusal).
 *   2. adminVerifyTotp: a 6-digit code for the account's factor → an aal2 session. Also used
 *      to finish enrolment and for step-up codes before sensitive actions.
 *
 * Someone could skip this throttle by calling Supabase Auth directly, but that only gets an
 * aal1 session: every admin server function and admin_set_role require aal2, and Supabase
 * applies its own rate limits to its endpoints.
 */

type SignInResult =
  | { ok: true; session: { access_token: string; refresh_token: string } }
  | { ok: false; code: "locked" | "invalid" | "other"; message: string };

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
    const hash = auth.emailHash(data.email);
    const throttle = await auth.checkThrottle(hash);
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

    const throttle = await auth.checkThrottle(hash);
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

export type AdminPortalAccess =
  | { state: "not_admin" }
  | { state: "expired" }
  | { state: "mfa_required" }
  | {
      state: "ok";
      role: "super_admin" | "admin";
      name: string;
      email: string;
      signedInAt: number | null;
    };

/**
 * The portal's server-side gate, asked before any admin data is shown: role, then the 12-hour
 * limit, then aal2. Only "ok" leads to the admin shell (whose data comes from the gated
 * admin server functions).
 */
export const getAdminPortalAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminPortalAccess> => {
    const { rolesOf } = await import("@/lib/admin-gate.server");
    const claims = (context.claims ?? {}) as TokenClaims & { email?: string };
    const roles = await rolesOf(context.userId);
    if (!roles.has("admin") && !roles.has("super_admin")) return { state: "not_admin" };
    if (isAbsoluteExpired(claims, Date.now())) return { state: "expired" };
    if (parseAal(claims) !== "aal2") return { state: "mfa_required" };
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
    };
  });

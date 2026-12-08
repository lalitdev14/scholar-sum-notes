// Server only: the single gate every admin server function goes through.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { requestFingerprint } from "@/lib/admin-auth.server";
import { getRequireMfa } from "@/lib/admin-settings.server";
import {
  MFA_REQUIRED_MESSAGE,
  NOT_ADMIN_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  isAalAccepted,
  isAbsoluteExpired,
  isStepUpFreshFor,
  parseAal,
  stepUpMethod,
  stepUpRequiredMessage,
  type GateOptions,
  type TokenClaims,
} from "@/lib/admin-security";

/** What requireSupabaseAuth puts in the context: claims come from the verified token. */
export type AuthContext = {
  supabase: SupabaseClient<Database>;
  userId: string;
  claims?: TokenClaims & { email?: string };
};

/** Roles of an account, read with the service role. */
export async function rolesOf(userId: string): Promise<Set<string>> {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((r) => r.role as string));
}

/**
 * The admin gate: an admin or super admin role, a session at the level the two-factor switch
 * asks for (aal2 when admin_security_settings.require_mfa is on; aal1 or aal2 when off),
 * within 12 hours of the admin's sign-in, and for sensitive actions a fresh confirmation from
 * the last 10 minutes (a TOTP code when on; the password when off). Throws a clear message
 * otherwise, also when the switch can't be read. Returns the caller's roles.
 */
export async function assertAdmin(context: AuthContext, options: GateOptions = {}) {
  const claims = context.claims ?? {};
  const roles = await rolesOf(context.userId);
  if (!roles.has("admin") && !roles.has("super_admin")) throw new Error(NOT_ADMIN_MESSAGE);
  const requireMfa = await getRequireMfa();
  if (!isAalAccepted(parseAal(claims), requireMfa)) throw new Error(MFA_REQUIRED_MESSAGE);
  const now = Date.now();
  if (isAbsoluteExpired(claims, now)) throw new Error(SESSION_EXPIRED_MESSAGE);
  const method = stepUpMethod(requireMfa);
  if (options.stepUp && !isStepUpFreshFor(claims, now, method))
    throw new Error(stepUpRequiredMessage(method));
  return roles;
}

/**
 * Admins are scoped to their own university. The super admin (and an admin whose profile has
 * no university) sees everything. Passes the gate first.
 */
export async function adminScope(context: AuthContext, options: GateOptions = {}) {
  const roles = await assertAdmin(context, options);
  const isSuper = roles.has("super_admin");
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("university_id")
    .eq("id", context.userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const universityId = isSuper ? null : (data?.university_id ?? null);
  const fingerprint = requestFingerprint();
  const aal = parseAal(context.claims);

  const memberIds = async () => {
    if (!universityId) return null; // null = every user
    const { data: rows, error: err } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("university_id", universityId);
    if (err) throw new Error(err.message);
    return new Set((rows ?? []).map((r) => r.id));
  };

  /** Only the super admin may act on admin or super admin accounts. */
  const assertCanManageAccount = async (userId: string) => {
    const target = await rolesOf(userId);
    if (target.has("super_admin"))
      throw new Error("The super admin account can't be changed from the admin panel.");
    if (target.has("admin") && !isSuper)
      throw new Error("Only the super admin can manage other admin accounts.");
  };

  /** Email of an account, for readable audit entries. */
  const emailOf = async (userId: string) => {
    const { data: u } = await supabaseAdmin.auth.admin.getUserById(userId);
    return u?.user?.email ?? userId;
  };

  /** Records an admin action with the request's IP hash, user agent and aal. Never blocks it. */
  const audit = async (action: string, target: string, details: Record<string, unknown> = {}) => {
    const { error: logError } = await supabaseAdmin.from("admin_audit_log").insert({
      actor_id: context.userId,
      actor_email: context.claims?.email ?? null,
      action,
      target,
      details: details as never,
      ip_hash: fingerprint.ipHash,
      user_agent: fingerprint.userAgent,
      aal,
    });
    if (logError) console.error("[admin-audit]", logError.message);
  };

  return {
    supabaseAdmin,
    universityId,
    memberIds,
    isSuper,
    assertCanManageAccount,
    emailOf,
    audit,
    fingerprint,
  };
}

export type AdminScope = Awaited<ReturnType<typeof adminScope>>;

export function assertSuper(scope: { isSuper: boolean }) {
  if (!scope.isSuper) throw new Error("Only the super admin can do this.");
}

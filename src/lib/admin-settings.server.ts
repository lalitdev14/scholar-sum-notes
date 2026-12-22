// Server only: the admin two-factor switch (public.admin_security_settings.require_mfa).
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { SETTINGS_UNAVAILABLE_MESSAGE } from "@/lib/admin-security";

/** How long a read of the switch is reused by this server instance. */
export const REQUIRE_MFA_CACHE_MS = 60_000;

let cached: { value: boolean; at: number } | null = null;

/**
 * Whether admin two-factor (TOTP) is required, read with the service role and cached for at
 * most 60 seconds. A missing row means false. A read error throws (admin access is refused
 * rather than relaxed) and is not cached, so the next request tries again.
 */
export async function getRequireMfa(now = Date.now()): Promise<boolean> {
  if (cached && now - cached.at < REQUIRE_MFA_CACHE_MS && now >= cached.at) return cached.value;
  let data: { require_mfa: boolean } | null = null;
  try {
    const res = await supabaseAdmin
      .from("admin_security_settings")
      .select("require_mfa")
      .eq("id", true)
      .maybeSingle();
    if (res.error) throw new Error(res.error.message);
    data = res.data;
  } catch (e) {
    console.error(
      "[admin-settings] could not read require_mfa:",
      e instanceof Error ? e.message : e,
    );
    throw new Error(SETTINGS_UNAVAILABLE_MESSAGE);
  }
  const value = data?.require_mfa === true;
  cached = { value, at: now };
  return value;
}

/** Tests only: forget the cached value. */
export function resetRequireMfaCache() {
  cached = null;
}

import { beforeEach, describe, expect, mock, test } from "bun:test";

// The gate reads roles and the two-factor switch with the service-role client; replace it
// with in-memory tables.
let roleRows: { user_id: string; role: string }[] = [];
/** The admin_security_settings row (null = no row). */
let settingsRow: { require_mfa: boolean } | null = null;
let settingsError: { message: string } | null = null;
let settingsReads = 0;
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, value: unknown) => {
          if (table === "admin_security_settings") {
            return {
              maybeSingle: () => {
                settingsReads++;
                return Promise.resolve(
                  settingsError
                    ? { data: null, error: settingsError }
                    : { data: settingsRow, error: null },
                );
              },
            };
          }
          return Promise.resolve({
            data: roleRows.filter((r) => r.user_id === value),
            error: null,
          });
        },
      }),
    }),
  },
}));

const { assertAdmin } = await import("./admin-gate.server");
const { getRequireMfa, resetRequireMfaCache, REQUIRE_MFA_CACHE_MS } =
  await import("./admin-settings.server");
const {
  MFA_REQUIRED_MESSAGE,
  NOT_ADMIN_MESSAGE,
  PASSWORD_STEP_UP_REQUIRED_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  SETTINGS_UNAVAILABLE_MESSAGE,
  STEP_UP_REQUIRED_MESSAGE,
} = await import("./admin-security");

const now = () => Math.floor(Date.now() / 1000);
function ctx(
  userId: string,
  aal: string,
  {
    signedInAgoS = 600,
    totpAgoS = 60,
    passwordAgoS,
  }: { signedInAgoS?: number; totpAgoS?: number | null; passwordAgoS?: number } = {},
) {
  const amr: { method: string; timestamp: number }[] = [
    { method: "password", timestamp: now() - signedInAgoS },
  ];
  // A later password entry (a password step-up) in the same token.
  if (passwordAgoS !== undefined) amr.push({ method: "password", timestamp: now() - passwordAgoS });
  if (totpAgoS !== null) amr.push({ method: "totp", timestamp: now() - totpAgoS });
  return { supabase: {} as never, userId, claims: { sub: userId, aal, amr } };
}

beforeEach(() => {
  resetRequireMfaCache();
  settingsRow = { require_mfa: true };
  settingsError = null;
  settingsReads = 0;
  roleRows = [
    { user_id: "admin", role: "admin" },
    { user_id: "super", role: "super_admin" },
    { user_id: "student", role: "student" },
  ];
});

describe("assertAdmin (single admin gate), two-factor on (as #122)", () => {
  test("AC-4: an admin at aal1 is refused with 'Two-factor verification required'", async () => {
    await expect(assertAdmin(ctx("admin", "aal1", { totpAgoS: null }))).rejects.toThrow(
      MFA_REQUIRED_MESSAGE,
    );
    await expect(assertAdmin(ctx("super", "aal1", { totpAgoS: null }))).rejects.toThrow(
      MFA_REQUIRED_MESSAGE,
    );
  });

  test("AC-4: a token without an aal claim is refused", async () => {
    await expect(
      assertAdmin({ supabase: {} as never, userId: "admin", claims: {} }),
    ).rejects.toThrow(MFA_REQUIRED_MESSAGE);
  });

  test("AC-5: a non-admin is refused even at aal2", async () => {
    await expect(assertAdmin(ctx("student", "aal2"))).rejects.toThrow(NOT_ADMIN_MESSAGE);
  });

  test("an admin or super admin at aal2 passes", async () => {
    expect((await assertAdmin(ctx("admin", "aal2"))).has("admin")).toBe(true);
    expect((await assertAdmin(ctx("super", "aal2"))).has("super_admin")).toBe(true);
  });

  test("AC-6: more than 12 hours after sign-in is refused", async () => {
    await expect(
      assertAdmin(ctx("admin", "aal2", { signedInAgoS: 12 * 3600 + 60 })),
    ).rejects.toThrow(SESSION_EXPIRED_MESSAGE);
  });

  test("AC-7: sensitive actions need a code from the last 10 minutes", async () => {
    await expect(
      assertAdmin(ctx("super", "aal2", { totpAgoS: 11 * 60 }), { stepUp: true }),
    ).rejects.toThrow(STEP_UP_REQUIRED_MESSAGE);
    // The same session is fine for non-sensitive reads...
    expect(await assertAdmin(ctx("super", "aal2", { totpAgoS: 11 * 60 }))).toBeTruthy();
    // ...and for sensitive ones right after a fresh code.
    expect(
      await assertAdmin(ctx("super", "aal2", { totpAgoS: 30 }), { stepUp: true }),
    ).toBeTruthy();
  });
});

describe("assertAdmin, two-factor off (require_mfa = false)", () => {
  beforeEach(() => {
    settingsRow = { require_mfa: false };
  });

  test("AC-2: an admin or super admin at aal1 passes (also with an enrolled factor)", async () => {
    expect((await assertAdmin(ctx("admin", "aal1", { totpAgoS: null }))).has("admin")).toBe(true);
    expect((await assertAdmin(ctx("super", "aal1", { totpAgoS: null }))).has("super_admin")).toBe(
      true,
    );
    // A session that did verify a code earlier is fine too.
    expect(await assertAdmin(ctx("admin", "aal2"))).toBeTruthy();
  });

  test("AC-2: a non-admin is still refused", async () => {
    await expect(assertAdmin(ctx("student", "aal1", { totpAgoS: null }))).rejects.toThrow(
      NOT_ADMIN_MESSAGE,
    );
    await expect(assertAdmin(ctx("nobody", "aal1", { totpAgoS: null }))).rejects.toThrow(
      NOT_ADMIN_MESSAGE,
    );
  });

  test("a token without an aal claim is still refused", async () => {
    await expect(
      assertAdmin({ supabase: {} as never, userId: "admin", claims: {} }),
    ).rejects.toThrow(MFA_REQUIRED_MESSAGE);
  });

  test("AC-6: the 12-hour limit still applies", async () => {
    await expect(
      assertAdmin(ctx("admin", "aal1", { signedInAgoS: 12 * 3600 + 60, totpAgoS: null })),
    ).rejects.toThrow(SESSION_EXPIRED_MESSAGE);
  });

  test("AC-3: sensitive actions need the password from the last 10 minutes", async () => {
    // Signed in 11 minutes ago, no later password entry: refused with the password message.
    await expect(
      assertAdmin(ctx("super", "aal1", { signedInAgoS: 11 * 60, totpAgoS: null }), {
        stepUp: true,
      }),
    ).rejects.toThrow(PASSWORD_STEP_UP_REQUIRED_MESSAGE);
    // A fresh TOTP code doesn't count while the switch is off.
    await expect(
      assertAdmin(ctx("super", "aal2", { signedInAgoS: 11 * 60, totpAgoS: 30 }), {
        stepUp: true,
      }),
    ).rejects.toThrow(PASSWORD_STEP_UP_REQUIRED_MESSAGE);
    // Signed in (password) 5 minutes ago: fine.
    expect(
      await assertAdmin(ctx("super", "aal1", { signedInAgoS: 5 * 60, totpAgoS: null }), {
        stepUp: true,
      }),
    ).toBeTruthy();
    // Password re-entered 1 minute ago: fine.
    expect(
      await assertAdmin(
        ctx("super", "aal1", { signedInAgoS: 3 * 3600, totpAgoS: null, passwordAgoS: 60 }),
        { stepUp: true },
      ),
    ).toBeTruthy();
    // Non-sensitive reads don't need it.
    expect(
      await assertAdmin(ctx("super", "aal1", { signedInAgoS: 3 * 3600, totpAgoS: null })),
    ).toBeTruthy();
  });

  test("a missing settings row means two-factor off", async () => {
    settingsRow = null;
    expect(await assertAdmin(ctx("admin", "aal1", { totpAgoS: null }))).toBeTruthy();
  });
});

describe("two-factor switch reader (getRequireMfa)", () => {
  test("reads the row; a missing row means false", async () => {
    settingsRow = { require_mfa: true };
    expect(await getRequireMfa()).toBe(true);
    resetRequireMfaCache();
    settingsRow = null;
    expect(await getRequireMfa()).toBe(false);
  });

  test("a read error fails closed: the gate refuses admins with a clear message", async () => {
    settingsError = { message: "permission denied for table admin_security_settings" };
    await expect(getRequireMfa()).rejects.toThrow(SETTINGS_UNAVAILABLE_MESSAGE);
    await expect(assertAdmin(ctx("super", "aal2"))).rejects.toThrow(SETTINGS_UNAVAILABLE_MESSAGE);
    // Errors aren't cached: once the read works again, access is back.
    settingsError = null;
    settingsRow = { require_mfa: false };
    expect(await assertAdmin(ctx("super", "aal1", { totpAgoS: null }))).toBeTruthy();
  });

  test("a value is cached for at most 60 seconds", async () => {
    const t0 = Date.now();
    settingsRow = { require_mfa: false };
    expect(await getRequireMfa(t0)).toBe(false);
    settingsRow = { require_mfa: true };
    expect(await getRequireMfa(t0 + 30_000)).toBe(false);
    expect(settingsReads).toBe(1);
    expect(await getRequireMfa(t0 + REQUIRE_MFA_CACHE_MS)).toBe(true);
    expect(settingsReads).toBe(2);
    expect(REQUIRE_MFA_CACHE_MS).toBeLessThanOrEqual(60_000);
  });

  test("a non-admin is refused before the switch is read", async () => {
    settingsError = { message: "down" };
    await expect(assertAdmin(ctx("student", "aal2"))).rejects.toThrow(NOT_ADMIN_MESSAGE);
  });
});

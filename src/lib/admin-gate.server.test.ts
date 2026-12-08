import { beforeEach, describe, expect, mock, test } from "bun:test";

// The gate reads roles with the service-role client; replace it with an in-memory table.
let roleRows: { user_id: string; role: string }[] = [];
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: (_col: string, userId: string) =>
          Promise.resolve({ data: roleRows.filter((r) => r.user_id === userId), error: null }),
      }),
    }),
  },
}));

const { assertAdmin } = await import("./admin-gate.server");
const {
  MFA_REQUIRED_MESSAGE,
  NOT_ADMIN_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  STEP_UP_REQUIRED_MESSAGE,
} = await import("./admin-security");

const now = () => Math.floor(Date.now() / 1000);
function ctx(
  userId: string,
  aal: string,
  { signedInAgoS = 600, totpAgoS = 60 }: { signedInAgoS?: number; totpAgoS?: number | null } = {},
) {
  const amr: { method: string; timestamp: number }[] = [
    { method: "password", timestamp: now() - signedInAgoS },
  ];
  if (totpAgoS !== null) amr.push({ method: "totp", timestamp: now() - totpAgoS });
  return { supabase: {} as never, userId, claims: { sub: userId, aal, amr } };
}

beforeEach(() => {
  roleRows = [
    { user_id: "admin", role: "admin" },
    { user_id: "super", role: "super_admin" },
    { user_id: "student", role: "student" },
  ];
});

describe("assertAdmin (single admin gate)", () => {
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

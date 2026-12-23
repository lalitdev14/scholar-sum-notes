import { describe, expect, test } from "bun:test";
import {
  ADMIN_ABSOLUTE_LIMIT_MS,
  ADMIN_IDLE_LIMIT_MS,
  ADMIN_IDLE_WARNING_MS,
  STEP_UP_MAX_AGE_MS,
  STEP_UP_REQUIRED_MESSAGE,
  MFA_REQUIRED_MESSAGE,
  amrEntries,
  decodeJwtClaims,
  PASSWORD_STEP_UP_REQUIRED_MESSAGE,
  SETTINGS_UNAVAILABLE_MESSAGE,
  isAalAccepted,
  isAbsoluteExpired,
  isAdminSessionError,
  isPasswordStepUpFresh,
  isStepUpError,
  isStepUpFresh,
  isStepUpFreshFor,
  passwordVerifiedAt,
  stepUpMethod,
  stepUpRequiredMessage,
  msUntilIdleSignOut,
  normalizeTotpCode,
  parseAal,
  sessionPhase,
  signedInAt,
  throttleDecision,
  totpVerifiedAt,
  type SignInAttempt,
} from "./admin-security";

const MIN = 60 * 1000;
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const sec = (ms: number) => Math.floor(ms / 1000);

describe("aal and amr parsing", () => {
  test("parseAal accepts only aal1 / aal2", () => {
    expect(parseAal({ aal: "aal2" })).toBe("aal2");
    expect(parseAal({ aal: "aal1" })).toBe("aal1");
    expect(parseAal({ aal: "aal3" })).toBeNull();
    expect(parseAal({})).toBeNull();
    expect(parseAal(null)).toBeNull();
  });

  test("amrEntries ignores malformed entries and accepts string timestamps", () => {
    expect(
      amrEntries({
        amr: [{ method: "password", timestamp: 10 }, { method: "totp", timestamp: "20" }, "x", {}],
      }),
    ).toEqual([
      { method: "password", timestamp: 10 },
      { method: "totp", timestamp: 20 },
    ]);
    expect(amrEntries({ amr: "nope" })).toEqual([]);
  });

  test("sign-in time is the first factor; TOTP time is the latest code", () => {
    const claims = {
      amr: [
        { method: "totp", timestamp: sec(NOW - 2 * MIN) },
        { method: "password", timestamp: sec(NOW - 60 * MIN) },
      ],
    };
    expect(signedInAt(claims)).toBe(sec(NOW - 60 * MIN) * 1000);
    expect(totpVerifiedAt(claims)).toBe(sec(NOW - 2 * MIN) * 1000);
    expect(totpVerifiedAt({ amr: [{ method: "password", timestamp: 1 }] })).toBeNull();
  });
});

describe("step-up freshness", () => {
  const withTotp = (ageMs: number) => ({
    amr: [
      { method: "password", timestamp: sec(NOW - 3 * 60 * MIN) },
      { method: "totp", timestamp: sec(NOW - ageMs) },
    ],
  });
  test("fresh within 10 minutes", () => {
    expect(isStepUpFresh(withTotp(0), NOW)).toBe(true);
    expect(isStepUpFresh(withTotp(9 * MIN), NOW)).toBe(true);
    expect(isStepUpFresh(withTotp(STEP_UP_MAX_AGE_MS), NOW)).toBe(true);
  });
  test("stale after 10 minutes or without a code", () => {
    expect(isStepUpFresh(withTotp(STEP_UP_MAX_AGE_MS + 1000), NOW)).toBe(false);
    expect(isStepUpFresh({ amr: [{ method: "password", timestamp: sec(NOW) }] }, NOW)).toBe(false);
    expect(isStepUpFresh(null, NOW)).toBe(false);
  });
  test("a code timestamp far in the future is not trusted", () => {
    expect(isStepUpFresh(withTotp(-5 * MIN), NOW)).toBe(false);
  });
});

describe("absolute 12-hour limit", () => {
  const signed = (ageMs: number) => ({
    amr: [{ method: "password", timestamp: sec(NOW - ageMs) }],
  });
  test("within 12 hours is fine", () => {
    expect(isAbsoluteExpired(signed(11 * 60 * MIN), NOW)).toBe(false);
  });
  test("over 12 hours expires, and so does a token without amr", () => {
    expect(isAbsoluteExpired(signed(ADMIN_ABSOLUTE_LIMIT_MS + 1000), NOW)).toBe(true);
    expect(isAbsoluteExpired({}, NOW)).toBe(true);
  });
});

describe("session timers", () => {
  const signed = NOW - 60 * MIN;
  test("active, warning at 25 min, signed out at 30 min", () => {
    expect(sessionPhase({ now: NOW, lastActivity: NOW - 24 * MIN, signedInAt: signed })).toBe(
      "active",
    );
    expect(
      sessionPhase({ now: NOW, lastActivity: NOW - ADMIN_IDLE_WARNING_MS, signedInAt: signed }),
    ).toBe("warning");
    expect(sessionPhase({ now: NOW, lastActivity: NOW - 29 * MIN, signedInAt: signed })).toBe(
      "warning",
    );
    expect(
      sessionPhase({ now: NOW, lastActivity: NOW - ADMIN_IDLE_LIMIT_MS, signedInAt: signed }),
    ).toBe("idle-expired");
  });
  test("absolute limit wins even while active", () => {
    expect(
      sessionPhase({ now: NOW, lastActivity: NOW, signedInAt: NOW - ADMIN_ABSOLUTE_LIMIT_MS }),
    ).toBe("absolute-expired");
  });
  test("countdown never goes negative", () => {
    expect(msUntilIdleSignOut(NOW, NOW - 26 * MIN)).toBe(4 * MIN);
    expect(msUntilIdleSignOut(NOW, NOW - 40 * MIN)).toBe(0);
  });
});

describe("throttle decision", () => {
  const fail = (minsAgo: number, reason = "bad_password"): SignInAttempt => ({
    at: NOW - minsAgo * MIN,
    success: false,
    reason,
  });
  test("4 failures don't lock", () => {
    const d = throttleDecision([fail(1), fail(2), fail(3), fail(4)], NOW);
    expect(d.locked).toBe(false);
    expect(d.recentFailures).toBe(4);
  });
  test("5 failures within 15 minutes lock for 15 minutes from the 5th", () => {
    const attempts = [fail(10), fail(8), fail(6, "bad_code"), fail(4), fail(2)];
    const d = throttleDecision(attempts, NOW);
    expect(d.locked).toBe(true);
    expect(d.lockedUntil).toBe(NOW - 2 * MIN + 15 * MIN);
    // Still locked 12 minutes later, free after 13+.
    expect(throttleDecision(attempts, NOW + 12 * MIN).locked).toBe(true);
    expect(throttleDecision(attempts, NOW + 13 * MIN + 1).locked).toBe(false);
  });
  test("5 failures spread over more than 15 minutes don't lock", () => {
    expect(throttleDecision([fail(20), fail(16), fail(10), fail(5), fail(1)], NOW).locked).toBe(
      false,
    );
  });
  test("refused attempts during a lockout don't extend it", () => {
    const attempts = [fail(14), fail(13), fail(12), fail(11), fail(10), fail(1, "locked")];
    expect(throttleDecision(attempts, NOW).lockedUntil).toBe(NOW + 5 * MIN);
  });
  test("a correct password does not reset failures; a completed sign-in does", () => {
    const base = [fail(9), fail(8), fail(7), fail(6)];
    const pwOk: SignInAttempt = { at: NOW - 5 * MIN, success: true, reason: "password_ok" };
    expect(throttleDecision([...base, pwOk, fail(1, "bad_code")], NOW).locked).toBe(true);
    const done: SignInAttempt = { at: NOW - 5 * MIN, success: true, reason: "totp_ok" };
    expect(throttleDecision([...base, done, fail(1)], NOW).locked).toBe(false);
  });
  test("the default is the two-factor rule (requireMfa: true)", () => {
    const base = [fail(9), fail(8), fail(7), fail(6)];
    const pwOk: SignInAttempt = { at: NOW - 5 * MIN, success: true, reason: "password_ok" };
    const attempts = [...base, pwOk, fail(1)];
    expect(throttleDecision(attempts, NOW, { requireMfa: true }).locked).toBe(
      throttleDecision(attempts, NOW).locked,
    );
  });
  test("two-factor off: a correct password completes the sign-in and resets failures", () => {
    const base = [fail(9), fail(8), fail(7), fail(6)];
    const pwOk: SignInAttempt = { at: NOW - 5 * MIN, success: true, reason: "password_ok" };
    expect(throttleDecision([...base, pwOk, fail(1)], NOW, { requireMfa: false }).locked).toBe(
      false,
    );
    const stepUpOk: SignInAttempt = { at: NOW - 5 * MIN, success: true, reason: "step_up_ok" };
    expect(throttleDecision([...base, stepUpOk, fail(1)], NOW, { requireMfa: false }).locked).toBe(
      false,
    );
  });
  test("two-factor off: 5 wrong passwords (sign-in or step-up) still lock for 15 minutes", () => {
    const attempts = [fail(10), fail(8), fail(6), fail(4), fail(2)];
    const d = throttleDecision(attempts, NOW, { requireMfa: false });
    expect(d.locked).toBe(true);
    expect(d.lockedUntil).toBe(NOW - 2 * MIN + 15 * MIN);
  });
});

describe("two-factor switch (mode-dependent rules)", () => {
  const claims = (pwAgoMin: number | null, totpAgoMin: number | null = null) => ({
    amr: [
      ...(pwAgoMin === null ? [] : [{ method: "password", timestamp: sec(NOW - pwAgoMin * MIN) }]),
      ...(totpAgoMin === null ? [] : [{ method: "totp", timestamp: sec(NOW - totpAgoMin * MIN) }]),
    ],
  });

  test("aal accepted: aal2 only when on; aal1 or aal2 when off", () => {
    expect(isAalAccepted("aal2", true)).toBe(true);
    expect(isAalAccepted("aal1", true)).toBe(false);
    expect(isAalAccepted(null, true)).toBe(false);
    expect(isAalAccepted("aal1", false)).toBe(true);
    expect(isAalAccepted("aal2", false)).toBe(true);
    expect(isAalAccepted(null, false)).toBe(false);
  });

  test("step-up method and refusal message follow the switch", () => {
    expect(stepUpMethod(true)).toBe("totp");
    expect(stepUpMethod(false)).toBe("password");
    expect(stepUpRequiredMessage("totp")).toBe(STEP_UP_REQUIRED_MESSAGE);
    expect(stepUpRequiredMessage("password")).toBe(PASSWORD_STEP_UP_REQUIRED_MESSAGE);
    // admin_set_role raises the same text, so the UI's retry recognises both.
    expect(PASSWORD_STEP_UP_REQUIRED_MESSAGE).toBe("Confirm your password to continue.");
  });

  test("password verified time is the latest password entry", () => {
    expect(
      passwordVerifiedAt({
        amr: [
          { method: "password", timestamp: sec(NOW - 30 * MIN) },
          { method: "password", timestamp: sec(NOW - 2 * MIN) },
        ],
      }),
    ).toBe(sec(NOW - 2 * MIN) * 1000);
    expect(passwordVerifiedAt(claims(null, 1))).toBeNull();
  });

  test("password step-up: fresh within 10 minutes, stale after, future not trusted", () => {
    expect(isPasswordStepUpFresh(claims(9), NOW)).toBe(true);
    expect(isPasswordStepUpFresh(claims(10), NOW)).toBe(true);
    expect(isPasswordStepUpFresh(claims(11), NOW)).toBe(false);
    expect(isPasswordStepUpFresh(claims(null), NOW)).toBe(false);
    expect(isPasswordStepUpFresh(claims(-5), NOW)).toBe(false);
  });

  test("isStepUpFreshFor uses the code when on and the password when off", () => {
    // Fresh code, old password.
    expect(isStepUpFreshFor(claims(60, 2), NOW, "totp")).toBe(true);
    expect(isStepUpFreshFor(claims(60, 2), NOW, "password")).toBe(false);
    // Fresh password, no code.
    expect(isStepUpFreshFor(claims(2), NOW, "password")).toBe(true);
    expect(isStepUpFreshFor(claims(2), NOW, "totp")).toBe(false);
    expect(STEP_UP_MAX_AGE_MS).toBe(10 * MIN);
  });

  test("error classifiers know the password and settings refusals", () => {
    expect(isStepUpError(new Error(PASSWORD_STEP_UP_REQUIRED_MESSAGE))).toBe(true);
    expect(isStepUpError(new Error(STEP_UP_REQUIRED_MESSAGE))).toBe(true);
    expect(isAdminSessionError(new Error(SETTINGS_UNAVAILABLE_MESSAGE))).toBe(true);
    expect(isAdminSessionError(new Error(PASSWORD_STEP_UP_REQUIRED_MESSAGE))).toBe(false);
  });
});

describe("helpers", () => {
  test("decodeJwtClaims reads a base64url payload", () => {
    const payload = { sub: "u1", aal: "aal2", name: "Zoë" };
    const b64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
    expect(decodeJwtClaims(`x.${b64}.y`)).toEqual(payload);
    expect(decodeJwtClaims("bad")).toBeNull();
    expect(decodeJwtClaims("a.!!!.b")).toBeNull();
  });
  test("error classifiers", () => {
    expect(isStepUpError(new Error(STEP_UP_REQUIRED_MESSAGE))).toBe(true);
    expect(isStepUpError(new Error("nope"))).toBe(false);
    expect(isAdminSessionError(new Error(MFA_REQUIRED_MESSAGE))).toBe(true);
  });
  test("normalizeTotpCode", () => {
    expect(normalizeTotpCode("123 456")).toBe("123456");
    expect(normalizeTotpCode("12345")).toBeNull();
    expect(normalizeTotpCode("abcdef")).toBeNull();
  });
});

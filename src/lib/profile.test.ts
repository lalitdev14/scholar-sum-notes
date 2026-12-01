import { describe, expect, test } from "bun:test";
import {
  canSaveName,
  deviceReminderState,
  hasPassword,
  initialsFor,
  memberSinceLabel,
  savedSchoolProgram,
  signInMethod,
  validateFullName,
} from "./profile";

describe("validateFullName", () => {
  test("trims and collapses spaces", () => {
    expect(validateFullName("  Lalit   Dev  ")).toEqual({ ok: true, value: "Lalit Dev" });
  });
  test("rejects empty or blank names", () => {
    expect(validateFullName("").ok).toBe(false);
    expect(validateFullName("    ").ok).toBe(false);
  });
  test("allows 1 and 100 characters, rejects 101", () => {
    expect(validateFullName("A").ok).toBe(true);
    expect(validateFullName("a".repeat(100)).ok).toBe(true);
    const long = validateFullName("a".repeat(101));
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.error).toContain("100");
  });
  test("length is counted after trimming", () => {
    expect(validateFullName(`  ${"a".repeat(100)}  `).ok).toBe(true);
  });
});

describe("canSaveName", () => {
  test("disabled when unchanged (ignoring outer/double spaces)", () => {
    expect(canSaveName("Lalit Dev", "Lalit Dev")).toBe(false);
    expect(canSaveName("  Lalit  Dev ", "Lalit Dev")).toBe(false);
  });
  test("disabled when invalid", () => {
    expect(canSaveName("   ", "Lalit")).toBe(false);
    expect(canSaveName("a".repeat(101), "Lalit")).toBe(false);
  });
  test("enabled when changed and valid", () => {
    expect(canSaveName("Lalit D", "Lalit Dev")).toBe(true);
    expect(canSaveName("lalit dev", "Lalit Dev")).toBe(true);
  });
});

describe("signInMethod", () => {
  test("Google accounts", () => {
    expect(signInMethod({ app_metadata: { provider: "google", providers: ["google"] } })).toBe(
      "google",
    );
    expect(signInMethod({ identities: [{ provider: "google" }] })).toBe("google");
  });
  test("email and password accounts", () => {
    expect(signInMethod({ app_metadata: { provider: "email", providers: ["email"] } })).toBe(
      "email",
    );
  });
  test("both linked", () => {
    expect(
      signInMethod({ app_metadata: { provider: "email", providers: ["email", "google"] } }),
    ).toBe("both");
  });
  test("defaults to email when nothing is known", () => {
    expect(signInMethod(null)).toBe("email");
    expect(signInMethod({})).toBe("email");
  });
  test("password only for non-Google accounts", () => {
    expect(hasPassword("google")).toBe(false);
    expect(hasPassword("email")).toBe(true);
    expect(hasPassword("both")).toBe(true);
  });
});

describe("memberSinceLabel", () => {
  test("formats month and year", () => {
    expect(memberSinceLabel("2026-11-14T10:00:00Z", "UTC")).toBe("Member since Nov 2026");
  });
  test("uses the given time zone", () => {
    expect(memberSinceLabel("2026-12-01T02:00:00Z", "America/New_York")).toBe(
      "Member since Nov 2026",
    );
  });
  test("empty for missing or invalid dates", () => {
    expect(memberSinceLabel(null)).toBe("");
    expect(memberSinceLabel("not a date")).toBe("");
  });
});

describe("initialsFor", () => {
  test("first and last initials", () => {
    expect(initialsFor("Lalit Dev Jakher")).toBe("LJ");
    expect(initialsFor("ada")).toBe("A");
    expect(initialsFor("  ")).toBe("?");
  });
});

describe("savedSchoolProgram", () => {
  test("reads school and program from metadata", () => {
    const r = savedSchoolProgram({ nyu_school: "stern", nyu_program: "Business (BS)" });
    expect(r.school?.id).toBe("stern");
    expect(r.program).toBe("Business (BS)");
  });
  test("accepts Other / undeclared", () => {
    expect(
      savedSchoolProgram({ nyu_school: "cas", nyu_program: "Other / undeclared" }).program,
    ).toBe("Other / undeclared");
  });
  test("drops unknown school or a program from another school", () => {
    expect(savedSchoolProgram({ nyu_school: "nope" }).school).toBeNull();
    expect(savedSchoolProgram({ nyu_school: "cas", nyu_program: "Business (BS)" }).program).toBe(
      "",
    );
    expect(savedSchoolProgram(undefined)).toEqual({ school: null, program: "" });
  });
});

describe("deviceReminderState", () => {
  const base = {
    support: "supported" as const,
    permission: "granted",
    endpoint: "https://push.example/1",
    configured: true,
    thisDevice: true,
  };
  test("on when subscribed and granted", () => {
    expect(deviceReminderState(base)).toBe("on");
  });
  test("off when not registered for this device", () => {
    expect(deviceReminderState({ ...base, thisDevice: false })).toBe("off");
    expect(deviceReminderState({ ...base, endpoint: null })).toBe("off");
  });
  test("denied, unsupported, iOS and unavailable", () => {
    expect(deviceReminderState({ ...base, permission: "denied" })).toBe("denied");
    expect(deviceReminderState({ ...base, support: "unsupported" })).toBe("unsupported");
    expect(deviceReminderState({ ...base, support: "ios-needs-install" })).toBe("ios-install");
    expect(deviceReminderState({ ...base, configured: false })).toBe("unavailable");
  });
  test("loading until known", () => {
    expect(deviceReminderState({ ...base, support: null })).toBe("loading");
    expect(deviceReminderState({ ...base, configured: null })).toBe("loading");
  });
});

import { describe, expect, it } from "bun:test";
import { NYU_ONLY_MESSAGE, friendlyAuthError, isWrongCredentials } from "./auth-errors";

describe("friendlyAuthError", () => {
  it("explains wrong credentials", () => {
    expect(friendlyAuthError("Invalid login credentials")).toContain(
      "That email and password don't match",
    );
  });
  it("explains an unconfirmed email", () => {
    expect(friendlyAuthError("Email not confirmed")).toContain("confirm your email first");
  });
  it("maps the NYU-only database check", () => {
    expect(friendlyAuthError("Database error saving new user")).toBe(NYU_ONLY_MESSAGE);
    expect(friendlyAuthError("check_violation")).toBe(NYU_ONLY_MESSAGE);
  });
  it("maps rate limits", () => {
    expect(friendlyAuthError("email rate limit exceeded")).toContain("a lot of emails");
    expect(
      friendlyAuthError("For security purposes, you can only request this after 30 seconds"),
    ).toContain("wait a minute");
  });
  it("passes other messages through", () => {
    expect(friendlyAuthError("Something else")).toBe("Something else");
  });
});

describe("isWrongCredentials", () => {
  it("matches raw and friendly messages", () => {
    expect(isWrongCredentials("Invalid login credentials")).toBe(true);
    expect(isWrongCredentials(friendlyAuthError("Invalid login credentials"))).toBe(true);
    expect(isWrongCredentials("Email not confirmed")).toBe(false);
  });
});

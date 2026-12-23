import { describe, expect, it } from "bun:test";
import { hasAdminRole, showAdminPortalLink } from "./roles";

describe("hasAdminRole", () => {
  it("is true for admin and super_admin", () => {
    expect(hasAdminRole(["admin"])).toBe(true);
    expect(hasAdminRole(["super_admin"])).toBe(true);
    expect(hasAdminRole(["student", "super_admin"])).toBe(true);
  });
  it("is false for students and no roles", () => {
    expect(hasAdminRole([])).toBe(false);
    expect(hasAdminRole(["student"])).toBe(false);
    expect(hasAdminRole(["Admin", "superadmin"])).toBe(false);
  });
});

describe("showAdminPortalLink", () => {
  it("shows the link for admin accounts once roles have loaded", () => {
    expect(showAdminPortalLink(["admin"], false)).toBe(true);
    expect(showAdminPortalLink(["super_admin"], false)).toBe(true);
  });
  it("hides it while roles are loading", () => {
    expect(showAdminPortalLink(["super_admin"], true)).toBe(false);
    expect(showAdminPortalLink([], true)).toBe(false);
  });
  it("hides it for students", () => {
    expect(showAdminPortalLink([], false)).toBe(false);
    expect(showAdminPortalLink(["student"], false)).toBe(false);
  });
});

import { describe, expect, it } from "bun:test";
import {
  ADMIN_SECTIONS,
  adminRoleLabel,
  adminSectionLabel,
  parseAdminSection,
} from "./admin-sections";

describe("parseAdminSection", () => {
  it("accepts every known section", () => {
    for (const s of ADMIN_SECTIONS) expect(parseAdminSection(s.id)).toBe(s.id);
  });
  it("falls back to the overview", () => {
    expect(parseAdminSection(undefined)).toBe("overview");
    expect(parseAdminSection("nope")).toBe("overview");
    expect(parseAdminSection(3)).toBe("overview");
  });
  it("has unique ids and labels", () => {
    expect(new Set(ADMIN_SECTIONS.map((s) => s.id)).size).toBe(ADMIN_SECTIONS.length);
    expect(adminSectionLabel("audit")).toBe("Audit log");
  });
});

describe("adminRoleLabel", () => {
  it("prefers super admin", () => {
    expect(adminRoleLabel(["admin", "super_admin"])).toBe("Super admin");
    expect(adminRoleLabel(["student", "admin"])).toBe("Admin");
    expect(adminRoleLabel(["student"])).toBeNull();
  });
});

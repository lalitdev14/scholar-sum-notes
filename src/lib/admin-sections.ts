/** The sections of the admin portal (/admin), in nav order. */
export const ADMIN_SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "users", label: "Users" },
  { id: "activity", label: "Sign-ins" },
  { id: "classes", label: "Classes" },
  { id: "shared-slides", label: "Shared slides" },
  { id: "calendar", label: "Academic calendar" },
  { id: "subjects", label: "Upload subjects" },
  { id: "registration", label: "Who can sign up" },
  { id: "plans", label: "Pro plans" },
  { id: "tutor", label: "Concept tutor" },
  { id: "study", label: "Study mode" },
  { id: "announcements", label: "Announcements" },
  { id: "messages", label: "Contact messages" },
  { id: "deleted", label: "Recently deleted" },
  { id: "audit", label: "Audit log" },
] as const;

export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]["id"];

export const DEFAULT_ADMIN_SECTION: AdminSectionId = "overview";

/** Reads `?section=` from the URL; anything unknown falls back to the overview. */
export function parseAdminSection(value: unknown): AdminSectionId {
  return ADMIN_SECTIONS.some((s) => s.id === value)
    ? (value as AdminSectionId)
    : DEFAULT_ADMIN_SECTION;
}

export function adminSectionLabel(id: AdminSectionId): string {
  return ADMIN_SECTIONS.find((s) => s.id === id)?.label ?? "";
}

/** How the admin's role is shown in the portal header. */
export function adminRoleLabel(roles: readonly string[]): string | null {
  if (roles.includes("super_admin")) return "Super admin";
  if (roles.includes("admin")) return "Admin";
  return null;
}

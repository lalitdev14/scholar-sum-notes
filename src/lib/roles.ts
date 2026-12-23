/** Roles that may open the admin portal (/admin). The portal still checks access itself. */
export const ADMIN_ROLES = ["admin", "super_admin"] as const;

export function hasAdminRole(roles: readonly string[]): boolean {
  return roles.some((r) => (ADMIN_ROLES as readonly string[]).includes(r));
}

/**
 * Whether to show the "Admin portal" link in the student app: only for admin accounts, and never
 * while roles are still loading (no flash of the link for students).
 */
export function showAdminPortalLink(roles: readonly string[], isPending: boolean): boolean {
  return !isPending && hasAdminRole(roles);
}

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { hasAdminRole, showAdminPortalLink } from "@/lib/roles";

export function useRoles() {
  const { data, isPending } = useQuery({
    queryKey: ["my-roles"],
    queryFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) return [] as string[];
      const { data: rows, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      if (error) throw error;
      return (rows ?? []).map((r) => r.role as string);
    },
  });

  const roles = data ?? [];
  return {
    roles,
    isAdmin: hasAdminRole(roles),
    isSuperAdmin: roles.includes("super_admin"),
    isPending,
    /** Show the "Admin portal" link: admin accounts only, never while roles load. */
    showAdminLink: showAdminPortalLink(roles, isPending),
  };
}

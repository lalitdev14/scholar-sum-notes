import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { ShieldOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useRoles } from "@/hooks/useRoles";
import { Button } from "@/components/ui/button";
import { AdminBareFrame, AdminSignIn } from "@/components/admin/AdminSignIn";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminOverviewSection } from "@/components/admin/AdminOverviewSection";
import { AdminUsersSection } from "@/components/admin/AdminUsersSection";
import { AdminClassesSection } from "@/components/admin/AdminClassesSection";
import { AdminSubjectsSection } from "@/components/admin/AdminSubjectsSection";
import { AdminRegistrationSection } from "@/components/admin/AdminRegistrationSection";
import { ProPlansAdmin } from "@/components/ProPlansAdmin";
import { AnnouncementsAdmin } from "@/components/AnnouncementsAdmin";
import { ContactMessagesAdmin } from "@/components/ContactMessagesAdmin";
import { DeletedClassesAdmin } from "@/components/DeletedClassesAdmin";
import { AdminAuditLog } from "@/components/AdminAuditLog";
import { adminRoleLabel, parseAdminSection, type AdminSectionId } from "@/lib/admin-sections";

/**
 * The admin portal (lectureloop.org/admin): its own sign-in, its own shell, outside the
 * student app. Admins are ordinary accounts with an admin / super_admin role; every admin
 * server function still checks the role itself (assertAdmin). Online only.
 */
export const Route = createFileRoute("/admin")({
  staticData: { sitemap: false },
  // The session lives in this browser's storage, so the portal is decided in the browser.
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { section?: AdminSectionId } =>
    search["section"] === undefined ? {} : { section: parseAdminSection(search["section"]) },
  head: () => ({
    meta: [{ title: "LectureLoop Admin" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: AdminPortal,
});

const SECTIONS: Record<AdminSectionId, () => React.ReactNode> = {
  overview: () => <AdminOverviewSection />,
  users: () => <AdminUsersSection />,
  classes: () => <AdminClassesSection />,
  subjects: () => <AdminSubjectsSection />,
  registration: () => <AdminRegistrationSection />,
  plans: () => <ProPlansAdmin />,
  announcements: () => <AnnouncementsAdmin />,
  messages: () => <ContactMessagesAdmin />,
  deleted: () => <DeletedClassesAdmin />,
  audit: () => <AdminAuditLog />,
};

function AdminPortal() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { section } = Route.useSearch();
  // undefined: still reading the saved session.
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const userId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const apply = (next: Session | null) => {
      const id = next?.user.id ?? null;
      // A different account (or none): drop everything cached for the previous one, roles too.
      if (userId.current !== undefined && userId.current !== id) queryClient.clear();
      userId.current = id;
      setSession(next);
    };
    void supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => apply(next));
    return () => sub.subscription.unsubscribe();
  }, [queryClient]);

  async function signOut() {
    await supabase.auth.signOut();
    queryClient.clear();
    void navigate({ to: "/admin", search: {} });
  }

  if (session === undefined) return <Checking />;
  if (!session) return <AdminSignIn />;
  return (
    <SignedInPortal
      userId={session.user.id}
      email={session.user.email ?? ""}
      section={parseAdminSection(section)}
      onSignOut={() => void signOut()}
    />
  );
}

function Checking() {
  return (
    <AdminBareFrame>
      <p className="text-center text-muted-foreground" data-testid="admin-checking">
        Checking access…
      </p>
    </AdminBareFrame>
  );
}

function SignedInPortal({
  userId,
  email,
  section,
  onSignOut,
}: {
  userId: string;
  email: string;
  section: AdminSectionId;
  onSignOut: () => void;
}) {
  const { roles, isAdmin, isPending } = useRoles();
  const { data: fullName } = useQuery({
    queryKey: ["admin-portal-name", userId],
    enabled: isAdmin,
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", userId)
        .maybeSingle();
      return data?.full_name ?? "";
    },
  });

  if (isPending) return <Checking />;
  if (!isAdmin) return <NoAdminAccess email={email} onSignOut={onSignOut} />;

  return (
    <AdminShell
      section={section}
      name={fullName || email}
      role={adminRoleLabel(roles) ?? "Admin"}
      onSignOut={onSignOut}
    >
      {SECTIONS[section]()}
    </AdminShell>
  );
}

function NoAdminAccess({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  return (
    <AdminBareFrame>
      <div
        className="rounded-2xl border border-border bg-card p-7 text-center text-card-foreground shadow-sm sm:p-9"
        data-testid="admin-no-access"
      >
        <ShieldOff className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">
          This account doesn't have admin access
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {email ? <>You're signed in as {email}. </> : null}
          Sign out to use an admin account, or go back to LectureLoop.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button onClick={onSignOut} data-testid="admin-no-access-sign-out">
            Sign out
          </Button>
          <Button asChild variant="outline">
            <Link to="/dashboard">Go to LectureLoop</Link>
          </Button>
        </div>
      </div>
    </AdminBareFrame>
  );
}

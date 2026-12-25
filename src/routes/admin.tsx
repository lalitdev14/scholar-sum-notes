import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { ShieldOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { AdminBareFrame, AdminCard, useAdminPortalTheme } from "@/components/admin/AdminBrand";
import { AdminSignIn } from "@/components/admin/AdminSignIn";
import { AdminTotpChallenge, AdminTotpEnrol } from "@/components/admin/AdminMfa";
import { AdminStepUpProvider } from "@/components/admin/AdminStepUp";
import { AdminIdleGuard } from "@/components/admin/AdminIdleGuard";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminOverviewSection } from "@/components/admin/AdminOverviewSection";
import { useRecordActivity } from "@/hooks/use-record-activity";
import { AdminActivitySection } from "@/components/admin/AdminActivitySection";
import { AdminUsersSection } from "@/components/admin/AdminUsersSection";
import { AdminClassesSection } from "@/components/admin/AdminClassesSection";
import { AdminSharedSlidesSection } from "@/components/admin/AdminSharedSlidesSection";
import { AdminSubjectsSection } from "@/components/admin/AdminSubjectsSection";
import { AdminRegistrationSection } from "@/components/admin/AdminRegistrationSection";
import { AdminStudySection } from "@/components/admin/AdminStudySection";
import { AdminTutorSection } from "@/components/admin/AdminTutorSection";
import { AdminCalendarSection } from "@/components/admin/AdminCalendarSection";
import { ProPlansAdmin } from "@/components/ProPlansAdmin";
import { AnnouncementsAdmin } from "@/components/AnnouncementsAdmin";
import { ContactMessagesAdmin } from "@/components/ContactMessagesAdmin";
import { DeletedClassesAdmin } from "@/components/DeletedClassesAdmin";
import { AdminAuditLog } from "@/components/AdminAuditLog";
import { parseAdminSection, type AdminSectionId } from "@/lib/admin-sections";
import { getAdminPortalAccess } from "@/lib/admin-auth.functions";
import { decodeJwtClaims, isAdminSessionError, parseAal } from "@/lib/admin-security";

/**
 * The admin portal (lectureloop.org/admin): its own sign-in, its own shell, outside the
 * student app. Admins are ordinary accounts with an admin / super_admin role. With two-factor
 * on (admin_security_settings.require_mfa) they also need a TOTP factor; with it off the
 * password is enough. The server decides access (getAdminPortalAccess: role, the switch,
 * 12-hour limit, assurance level) before any admin data is requested, and every admin server
 * function checks the same gate.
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
  activity: () => <AdminActivitySection />,
  classes: () => <AdminClassesSection />,
  "shared-slides": () => <AdminSharedSlidesSection />,
  calendar: () => <AdminCalendarSection />,
  subjects: () => <AdminSubjectsSection />,
  registration: () => <AdminRegistrationSection />,
  tutor: () => <AdminTutorSection />,
  study: () => <AdminStudySection />,
  plans: () => <ProPlansAdmin />,
  announcements: () => <AnnouncementsAdmin />,
  messages: () => <ContactMessagesAdmin />,
  deleted: () => <DeletedClassesAdmin />,
  audit: () => <AdminAuditLog />,
};

const IDLE_NOTICE = "You were signed out of the admin portal after 30 minutes without activity.";
const EXPIRED_NOTICE = "Your admin session reached its 12-hour limit. Sign in again to continue.";

function AdminPortal() {
  useAdminPortalTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { section } = Route.useSearch();
  // undefined: still reading the saved session.
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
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

  const signOut = useCallback(
    async (message: string | null = null) => {
      // This device only: other devices' sessions are not touched.
      await supabase.auth.signOut({ scope: "local" });
      queryClient.clear();
      setNotice(message);
      void navigate({ to: "/admin", search: {} });
    },
    [queryClient, navigate],
  );

  if (session === undefined) return <Checking />;
  if (!session) return <AdminSignIn notice={notice} />;
  return (
    <SignedInPortal
      userId={session.user.id}
      email={session.user.email ?? ""}
      aal={parseAal(decodeJwtClaims(session.access_token)) ?? "aal1"}
      section={parseAdminSection(section)}
      onSignOut={(message) => void signOut(message ?? null)}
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
  aal,
  section,
  onSignOut,
}: {
  userId: string;
  email: string;
  aal: string;
  section: AdminSectionId;
  onSignOut: (message?: string) => void;
}) {
  const queryClient = useQueryClient();
  useRecordActivity(userId);
  const fetchAccess = useServerFn(getAdminPortalAccess);
  // Re-asked whenever the session's assurance level changes (after a code is verified).
  const access = useQuery({
    queryKey: ["admin-portal-access", userId, aal],
    queryFn: () => fetchAccess(),
    retry: false,
    staleTime: 60_000,
  });
  const state = access.data?.state;

  // An admin request refused for the session (code needed again, 12 hours reached): re-check.
  useEffect(() => {
    const recheck = (error: unknown) => {
      if (isAdminSessionError(error))
        void queryClient.invalidateQueries({ queryKey: ["admin-portal-access"] });
    };
    const unsubQueries = queryClient.getQueryCache().subscribe((e) => {
      if (e.type === "updated" && e.action.type === "error") recheck(e.action.error);
    });
    const unsubMutations = queryClient.getMutationCache().subscribe((e) => {
      if (e.type === "updated" && e.action.type === "error") recheck(e.action.error);
    });
    return () => {
      unsubQueries();
      unsubMutations();
    };
  }, [queryClient]);

  useEffect(() => {
    if (state === "expired") onSignOut(EXPIRED_NOTICE);
  }, [state, onSignOut]);

  const factors = useQuery({
    queryKey: ["admin-mfa-factors", userId],
    enabled: state === "mfa_required",
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      return data.totp.filter((f) => f.status === "verified").length;
    },
  });

  const onIdleExpire = useCallback(
    (reason: "idle" | "absolute") => onSignOut(reason === "idle" ? IDLE_NOTICE : EXPIRED_NOTICE),
    [onSignOut],
  );
  const onVerified = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["admin-mfa-factors"] });
  }, [queryClient]);

  if (access.isPending || state === "expired") return <Checking />;
  if (access.isError || !access.data)
    return <AccessError onRetry={() => void access.refetch()} onSignOut={() => onSignOut()} />;
  if (access.data.state === "not_admin")
    return <NoAdminAccess email={email} onSignOut={() => onSignOut()} />;
  if (access.data.state === "unavailable")
    return (
      <AccessError
        message={access.data.message}
        onRetry={() => void access.refetch()}
        onSignOut={() => onSignOut()}
      />
    );
  if (access.data.state === "mfa_required") {
    if (factors.isPending) return <Checking />;
    return factors.data ? (
      <AdminTotpChallenge onVerified={onVerified} onSignOut={() => onSignOut()} />
    ) : (
      <AdminTotpEnrol onVerified={onVerified} onSignOut={() => onSignOut()} />
    );
  }
  if (access.data.state !== "ok") return <Checking />;

  return (
    <AdminStepUpProvider method={access.data.stepUp}>
      <AdminShell
        section={section}
        name={access.data.name}
        role={access.data.role === "super_admin" ? "Super admin" : "Admin"}
        onSignOut={() => onSignOut()}
      >
        <AdminIdleGuard signedInAt={access.data.signedInAt} onExpire={onIdleExpire} />
        {SECTIONS[section]()}
      </AdminShell>
    </AdminStepUpProvider>
  );
}

function AccessError({
  message,
  onRetry,
  onSignOut,
}: {
  message?: string;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  return (
    <AdminBareFrame>
      <AdminCard className="text-center" data-testid="admin-access-error">
        <h1 className="text-2xl">Couldn't check your access</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {message ?? "Check your connection and try again."}
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button className="rounded-full font-semibold" onClick={onRetry}>
            Try again
          </Button>
          <Button variant="outline" className="rounded-full" onClick={onSignOut}>
            Sign out
          </Button>
        </div>
      </AdminCard>
    </AdminBareFrame>
  );
}

function NoAdminAccess({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  return (
    <AdminBareFrame>
      <AdminCard className="text-center" data-testid="admin-no-access">
        <ShieldOff className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-4 text-2xl">This account doesn't have admin access</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {email ? <>You're signed in as {email}. </> : null}
          Sign out to use an admin account, or go back to LectureLoop.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button
            className="rounded-full font-semibold"
            onClick={onSignOut}
            data-testid="admin-no-access-sign-out"
          >
            Sign out
          </Button>
          <Button asChild variant="outline" className="rounded-full">
            <Link to="/dashboard">Go to LectureLoop</Link>
          </Button>
        </div>
      </AdminCard>
    </AdminBareFrame>
  );
}

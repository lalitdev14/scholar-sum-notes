import { prepareSignOut } from "@/lib/offline/engine";
import { isOffline } from "@/lib/offline/session";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowRight,
  Bell,
  BookOpen,
  ChevronRight,
  Compass,
  GraduationCap,
  KeyRound,
  Loader2,
  LogOut,
  Shield,
  Sparkles,
  UserRound,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { AuthenticatedHeader } from "@/components/AuthenticatedHeader";
import { startTour } from "@/components/GuidedTour";
import { AvatarUploader } from "@/components/AvatarUploader";
import { SiteFooter } from "@/components/SiteFooter";
import { ThemeToggle } from "@/components/ThemeToggle";
import { REMINDERS_KEY } from "@/components/RemindersCard";
import { useRoles } from "@/hooks/useRoles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { dashboardClassesQueryOptions, myEnrollmentsQueryOptions } from "@/lib/class-queries";
import { formatFullName } from "@/lib/format-name";
import { NYU_SCHOOLS, programsFor } from "@/lib/nyu-schools";
import { PLANS, trialLabel, usePlan } from "@/lib/plan";
import { PRO_SUMMARIES_PER_DAY } from "@/lib/plan-usage";
import {
  FULL_NAME_MAX,
  REMINDER_LABEL,
  SIGN_IN_LABEL,
  canSaveName,
  deviceReminderState,
  hasPassword,
  initialsFor,
  memberSinceLabel,
  savedSchoolProgram,
  signInMethod,
  validateFullName,
} from "@/lib/profile";
import {
  currentSubscription,
  permissionState,
  pushSupport,
  removeDeviceBeforeSignOut,
  vapidPublicKey,
  type PushSupport,
} from "@/lib/push-client";
import { getReminderStatus } from "@/lib/reminders.functions";
import { useTheme } from "@/lib/theme";
import { useViewTransitions } from "@/lib/motion";
import { cn, friendlyError } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/profile")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Your profile — LectureLoop" },
      { name: "description", content: "Your LectureLoop account details." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProfilePage,
});

/** Query keys of everything that shows the student's name (refreshed after a save). */
const NAME_KEYS = [["my-profile"], ["dashboard-profile"], ["welcome-home"]] as const;
const PROFILE_KEY = ["profile-page"] as const;

type ProfileData = {
  user: User;
  fullName: string;
  university: string;
  avatarPath: string | null;
};

async function loadProfile(): Promise<ProfileData | null> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const user = userData.user;
  if (!user) return null;
  // Only the signed-in student's own row (AC-10).
  const { data, error } = await supabase
    .from("profiles")
    .select("full_name, avatar_path, universities(name)")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  const uni = data?.universities as { name?: string } | { name?: string }[] | null | undefined;
  const university = Array.isArray(uni) ? (uni[0]?.name ?? "") : (uni?.name ?? "");
  return {
    user,
    fullName: data?.full_name ?? "",
    university,
    avatarPath: data?.avatar_path ?? null,
  };
}

const accent = "var(--home-accent)";
const fill = "var(--uni-primary, #57068c)";
/** The one content surface; sections inside are split by thin dividers only. */
const surface =
  "motion-rise min-w-0 divide-y divide-home-line rounded-2xl border border-home-line bg-home-block";
const primaryBtn =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
/** Quiet button: no fill, thin line (also the resting state of the name Save). */
const quietBtn =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-home-chip-line bg-transparent px-4 text-sm font-medium text-home-ink transition hover:border-home-chip-line-hover focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:text-home-muted";
const textLink =
  "inline-flex items-center gap-1.5 rounded text-sm font-medium max-sm:min-h-10 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2";

function ProfilePage() {
  const { data, isPending, error } = useQuery({ queryKey: PROFILE_KEY, queryFn: loadProfile });

  return (
    <div className="flex min-h-dvh flex-col bg-home-page">
      <AuthenticatedHeader />
      <main
        className="mx-auto w-full max-w-[100rem] flex-1 px-4 pb-20 pt-10 sm:px-6 sm:pt-14 lg:px-10 xl:px-16"
        data-testid="profile-page"
      >
        <div className="mx-auto min-[87.5rem]:max-w-4xl">
          {isPending ? (
            <ProfileSkeleton />
          ) : error || !data ? (
            <p className="text-home-text" role="alert">
              {friendlyError(error, "Couldn't load your profile")} Please reload the page.
            </p>
          ) : (
            <ProfileContent profile={data} />
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your profile">
      <div className="flex items-center gap-5">
        <Skeleton className="h-20 w-20 rounded-full" />
        <div className="space-y-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-10 w-64" />
        </div>
      </div>
      <Skeleton className="mt-10 h-[32rem] rounded-2xl" />
    </div>
  );
}

function ProfileContent({ profile }: { profile: ProfileData }) {
  const { user } = profile;
  const fullName = formatFullName(profile.fullName);
  const method = signInMethod(user);
  const memberSince = memberSinceLabel(user.created_at);
  const queryClient = useQueryClient();

  /** AC-4: the new photo (or initials) shows here and in the header without a reload. */
  async function updateAvatar(avatarPath: string | null) {
    queryClient.setQueryData<ProfileData | null>(PROFILE_KEY, (prev) =>
      prev ? { ...prev, avatarPath } : prev,
    );
    queryClient.setQueryData<Record<string, unknown> | null>(["my-profile"], (prev) =>
      prev ? { ...prev, avatar_path: avatarPath } : prev,
    );
    await queryClient.invalidateQueries({ queryKey: ["my-profile"] });
  }

  return (
    <>
      {/* Header: avatar, name and member since. */}
      <section aria-labelledby="profile-title" className="motion-rise">
        <AvatarUploader
          userId={user.id}
          path={profile.avatarPath}
          initials={initialsFor(fullName)}
          onChange={updateAvatar}
        >
          <h1
            id="profile-title"
            className="text-xs font-medium uppercase tracking-[0.2em] text-home-label"
          >
            Your profile
          </h1>
          <p
            className="mt-1 text-[1.75rem] font-bold leading-[1.1] tracking-[-0.03em] break-words text-home-ink sm:text-4xl"
            data-testid="profile-name"
          >
            {fullName || "Your name"}
          </p>
          {memberSince && (
            <p className="mt-1 text-sm text-home-muted" data-testid="profile-member-since">
              {memberSince}
            </p>
          )}
        </AvatarUploader>
      </section>

      <div className={cn(surface, "mt-8 sm:mt-10")}>
        <Section title="Account" icon={<UserRound />} testId="profile-account">
          <dl>
            <Row label="Email" testId="profile-email">
              <span className="break-all">{user.email ?? "—"}</span>
            </Row>
            <Row label="Signs in with" testId="profile-sign-in">
              {SIGN_IN_LABEL[method]}
            </Row>
            <Row label="University" testId="profile-university">
              {profile.university || "Not set"}
            </Row>
          </dl>
          <NameForm saved={profile.fullName} />
        </Section>

        <SchoolSection user={user} />
        <PlanSection />
        <ClassesSection />
        <DeviceSection />
        <AdminPortalSection />
        <TourSection />
        <ActionsSection email={user.email ?? ""} canChangePassword={hasPassword(method)} />
      </div>
    </>
  );
}

/** Admin accounts only: a way into the separate admin portal. (REQ-2026-12-22-admin-portal-link-for-admins) */
function AdminPortalSection() {
  const { showAdminLink } = useRoles();
  if (!showAdminLink) return null;
  return (
    <Section title="Admin portal" icon={<Shield />} testId="profile-admin-portal">
      <p className="text-sm text-home-text">
        Your account has admin access. Manage users, classes, subjects and settings in the admin
        portal.
      </p>
      <Link
        to="/admin"
        className={cn(quietBtn, "mt-4")}
        style={{ outlineColor: accent }}
        data-testid="profile-open-admin-portal"
      >
        <Shield className="h-4 w-4" style={{ color: accent }} aria-hidden="true" />
        Open admin portal
      </Link>
    </Section>
  );
}

/** Replay the guided tour any time. (REQ-2026-12-07-guided-tour-for-new-users) */
function TourSection() {
  return (
    <Section title="Guided tour" icon={<Compass />} testId="profile-tour">
      <p className="text-sm text-home-text">
        A quick walk through LectureLoop's main features: subjects, notes, handwriting, slides, AI
        summaries, transcription and more.
      </p>
      <button
        type="button"
        onClick={() => startTour()}
        className={cn(quietBtn, "mt-4")}
        style={{ outlineColor: accent }}
        data-testid="profile-take-tour"
      >
        <Compass className="h-4 w-4" style={{ color: accent }} aria-hidden="true" />
        Take the tour
      </button>
    </Section>
  );
}

/** One section of the surface: small heading (+ optional action) beside or above its rows. */
function Section({
  title,
  icon,
  testId,
  children,
  action,
}: {
  title: string;
  icon: ReactNode;
  testId: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const id = useId();
  return (
    <section
      className="grid min-w-0 gap-3 px-5 py-6 sm:px-8 sm:py-7 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10"
      aria-labelledby={id}
      data-testid={testId}
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 lg:flex-col lg:items-start lg:justify-start">
        <h2
          id={id}
          className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-home-label [&_svg]:h-3.5 [&_svg]:w-3.5"
        >
          <span style={{ color: accent }} aria-hidden="true">
            {icon}
          </span>
          {title}
        </h2>
        {action}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Label/value row: muted label, regular value; two columns from `sm` up. */
function Row({
  label,
  testId,
  children,
}: {
  label: ReactNode;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 gap-0.5 py-2 first:pt-0 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6">
      <dt className="text-sm text-home-muted">{label}</dt>
      <dd className="min-w-0 text-sm text-home-ink" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

/** AC-7: edit the full name (1–100 characters, trimmed). */
function NameForm({ saved }: { saved: string }) {
  const queryClient = useQueryClient();
  const inputId = useId();
  const [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(saved), [saved]);

  const check = validateFullName(draft);
  const changed = canSaveName(draft, saved);
  const shownError = error ?? (!check.ok && draft !== saved ? check.error : null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!check.ok || !changed) return;
    setSaving(true);
    setError(null);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) throw new Error("Sign in again to save your profile.");
      const { error: updateError } = await supabase
        .from("profiles")
        .update({ full_name: check.value })
        .eq("id", userId);
      if (updateError) throw updateError;
      await Promise.all(
        [PROFILE_KEY, ...NAME_KEYS].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey: [...queryKey] }),
        ),
      );
      toast.success("Profile saved");
    } catch (err) {
      const message = friendlyError(err, "Couldn't save your name. Please try again.");
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={save}
      noValidate
      className="grid min-w-0 gap-1.5 pt-2 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6"
      data-testid="profile-name-form"
    >
      <Label htmlFor={inputId} className="text-sm font-normal text-home-muted sm:pt-2.5">
        Full name
      </Label>
      <div className="min-w-0">
        <div className="flex min-w-0 gap-2">
          <Input
            id={inputId}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            maxLength={FULL_NAME_MAX + 20}
            autoComplete="name"
            aria-invalid={shownError ? true : undefined}
            aria-describedby={`${inputId}-hint`}
            className="h-10 min-w-0 flex-1 rounded-lg border-home-chip-line bg-home-block text-home-ink"
            data-testid="profile-name-input"
          />
          <button
            type="submit"
            disabled={!changed || saving}
            className={changed ? primaryBtn : quietBtn}
            style={
              changed ? { backgroundColor: fill, outlineColor: accent } : { outlineColor: accent }
            }
            data-testid="profile-name-save"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Save
          </button>
        </div>
        <p
          id={`${inputId}-hint`}
          className={cn("mt-1.5 text-xs", shownError ? "text-destructive" : "text-home-muted")}
          role={shownError ? "alert" : undefined}
          data-testid="profile-name-hint"
        >
          {shownError ??
            `Shown in the header and on your home page. Up to ${FULL_NAME_MAX} characters.`}
        </p>
      </div>
    </form>
  );
}

/** AC-3 / AC-8: NYU school and program, stored like the subjects dialog does. */
function SchoolSection({ user }: { user: User }) {
  const queryClient = useQueryClient();
  const saved = savedSchoolProgram(user.user_metadata);
  const [editing, setEditing] = useState(false);
  const [school, setSchool] = useState(saved.school?.id ?? "");
  const [program, setProgram] = useState(saved.program);
  const [saving, setSaving] = useState(false);
  const schoolId = useId();
  const programId = useId();

  function startEditing() {
    setSchool(saved.school?.id ?? "");
    setProgram(saved.program);
    setEditing(true);
  }

  const dirty = school !== (saved.school?.id ?? "") || program !== saved.program;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!school || !dirty) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.auth.updateUser({
        data: { nyu_school: school, nyu_program: program || null },
      });
      if (error) throw error;
      if (data.user)
        queryClient.setQueryData<ProfileData | null>(PROFILE_KEY, (prev) =>
          prev ? { ...prev, user: data.user } : prev,
        );
      setEditing(false);
      toast.success("Profile saved");
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't save your school and program. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      title="NYU school and program"
      icon={<GraduationCap />}
      testId="profile-school"
      action={
        !editing && (
          <button
            type="button"
            onClick={startEditing}
            className={textLink}
            style={{ color: accent, outlineColor: accent }}
            data-testid="profile-school-edit"
          >
            {saved.school ? "Change" : "Set school and program"}
          </button>
        )
      }
    >
      {!editing ? (
        <dl>
          <Row label="School" testId="profile-school-value">
            {saved.school?.name ?? "Not set"}
          </Row>
          <Row label="Program" testId="profile-program-value">
            {saved.program || "Not set"}
          </Row>
        </dl>
      ) : (
        <form onSubmit={save} className="max-w-md space-y-4" data-testid="profile-school-form">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={schoolId} className="text-home-ink">
              Your NYU school
            </Label>
            <Select
              value={school}
              onValueChange={(id) => {
                if (id === school) return;
                setSchool(id);
                setProgram("");
              }}
            >
              <SelectTrigger
                id={schoolId}
                className="min-w-0 text-left"
                data-testid="profile-school-select"
              >
                <SelectValue placeholder="Choose your school" />
              </SelectTrigger>
              <SelectContent className="max-h-72 max-w-[calc(100vw-2rem)]">
                {NYU_SCHOOLS.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={programId} className="text-home-ink">
              Your program
            </Label>
            <Select
              key={school || "none"}
              value={program}
              onValueChange={setProgram}
              disabled={!school}
            >
              <SelectTrigger
                id={programId}
                className="min-w-0 text-left"
                data-testid="profile-program-select"
              >
                <SelectValue
                  placeholder={school ? "Choose your program" : "Choose a school first"}
                />
              </SelectTrigger>
              <SelectContent className="max-h-72 max-w-[calc(100vw-2rem)]">
                {programsFor(school).map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={!school || !dirty || saving}
              className={primaryBtn}
              style={{ backgroundColor: fill, outlineColor: accent }}
              data-testid="profile-school-save"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className={quietBtn}
              style={{ outlineColor: accent }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </Section>
  );
}

/** AC-4: plan and this week's AI summaries (same source as /plans and the quota). */
function PlanSection() {
  const { data: plan, isPending } = usePlan();
  const isPro = plan?.plan === "pro";
  const trial = trialLabel(plan);
  const used = plan?.summariesUsedThisWeek ?? 0;
  const limit = plan?.freeSummariesPerWeek ?? 0;
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

  return (
    <Section title="Plan" icon={<Sparkles />} testId="profile-plan">
      {isPending ? (
        <Skeleton className="h-14 rounded-lg" />
      ) : (
        <dl>
          <Row label="Current plan" testId="profile-plan-name">
            <span className="font-semibold">
              {trial ?? (isPro ? PLANS.pro.name : PLANS.free.name)}
            </span>
            {trial && (
              <p className="mt-1.5 text-xs text-home-muted">
                After that you're on Free, with all your notes, cards and summaries.
              </p>
            )}
          </Row>
          <Row label="This week">
            {isPro ? (
              <span data-testid="profile-plan-usage">
                {used} AI summar{used === 1 ? "y" : "ies"} · unlimited (up to{" "}
                {PRO_SUMMARIES_PER_DAY} a day)
              </span>
            ) : (
              <>
                <span data-testid="profile-plan-usage">
                  {used} of {limit} AI summaries used
                </span>
                <div
                  className="mt-2 h-1.5 max-w-xs overflow-hidden rounded-full bg-home-icon-bg"
                  role="progressbar"
                  aria-label="AI summaries used this week"
                  aria-valuemin={0}
                  aria-valuemax={limit}
                  aria-valuenow={Math.min(used, limit)}
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
                    style={{ width: `${pct}%`, backgroundColor: fill }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-home-muted">Resets every Monday (UTC).</p>
              </>
            )}
          </Row>
        </dl>
      )}
      <Link
        to="/plans"
        className={cn(textLink, "mt-3")}
        style={{ color: accent, outlineColor: accent }}
        data-testid="profile-plans-link"
      >
        {isPro && !trial ? "See plans" : "See plans and upgrade"}{" "}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </Section>
  );
}

/** AC-5: enrolled classes (own enrollments only). */
function ClassesSection() {
  const viewTransitions = useViewTransitions();
  const { data: ids } = useQuery(myEnrollmentsQueryOptions());
  const { data: classes, isPending } = useQuery({
    ...dashboardClassesQueryOptions(ids ?? []),
    enabled: ids !== undefined,
  });
  const list = classes ?? [];
  const loading = ids === undefined || isPending;

  return (
    <Section
      title="Classes"
      icon={<BookOpen />}
      testId="profile-classes"
      action={
        !loading && (
          <span className="text-xs text-home-muted" data-testid="profile-classes-count">
            {list.length} class{list.length === 1 ? "" : "es"}
          </span>
        )
      }
    >
      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-9 rounded-lg" />
          <Skeleton className="h-9 rounded-lg" />
        </div>
      ) : list.length === 0 ? (
        <div data-testid="profile-classes-empty">
          <p className="text-sm text-home-text">You haven't added any classes yet.</p>
          <Link
            to="/"
            className={cn(textLink, "mt-3")}
            style={{ color: accent, outlineColor: accent }}
            data-testid="profile-my-subjects-link"
          >
            Add them in My subjects <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <>
          <ul
            className="-mt-2 max-h-80 divide-y divide-home-line overflow-y-auto"
            data-testid="profile-classes-list"
          >
            {list.map((c) => (
              <li key={c.id}>
                <Link
                  to="/class/$classId"
                  params={{ classId: c.id }}
                  viewTransition={viewTransitions}
                  preload="intent"
                  className="group flex min-w-0 items-baseline gap-x-4 rounded-md py-2.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2"
                  style={{ outlineColor: accent }}
                >
                  <span className="shrink-0 font-mono text-xs text-home-muted sm:w-28 sm:truncate">
                    {c.code}
                  </span>
                  <span className="min-w-0 flex-1 break-words text-home-ink underline-offset-4 group-hover:underline sm:truncate">
                    {c.subject}
                  </span>
                  <ChevronRight
                    className="h-4 w-4 shrink-0 self-center text-home-muted opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
          <Link
            to="/dashboard"
            className={cn(textLink, "mt-3")}
            style={{ color: accent, outlineColor: accent }}
            data-testid="profile-dashboard-link"
          >
            Open your dashboard <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </>
      )}
    </Section>
  );
}

/** This device's reminder status, with the same rules and cache as the Reminders card. */
function useDeviceReminders() {
  const [device, setDevice] = useState<{
    support: PushSupport;
    permission: string;
    endpoint: string | null;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let endpoint: string | null = null;
      try {
        endpoint = (await currentSubscription())?.endpoint ?? null;
      } catch {
        endpoint = null;
      }
      if (!cancelled)
        setDevice({ support: pushSupport(), permission: permissionState(), endpoint });
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const { data: status, isError } = useQuery({
    queryKey: [...REMINDERS_KEY, device?.endpoint ?? null],
    queryFn: () => getReminderStatus({ data: { endpoint: device?.endpoint ?? null } }),
    enabled: !!device && device.support === "supported",
    staleTime: 60_000,
    retry: 1,
  });
  return deviceReminderState({
    support: device?.support ?? null,
    permission: device?.permission ?? null,
    endpoint: device?.endpoint ?? null,
    configured: isError ? false : status ? status.configured && !!vapidPublicKey() : null,
    thisDevice: !!status?.thisDevice,
  });
}

/** AC-6: reminders on this device and the theme. */
function DeviceSection() {
  const reminders = useDeviceReminders();
  const theme = useTheme();
  return (
    <Section title="This device" icon={<Bell />} testId="profile-device">
      <dl>
        <Row label="Reminders" testId="profile-reminders">
          <span data-state={reminders}>{REMINDER_LABEL[reminders]}</span>
        </Row>
        <Row label="Theme" testId="profile-theme">
          <span className="inline-flex items-center gap-2">
            {theme === "dark" ? "Dark" : "Light"}
            <ThemeToggle className="-my-1.5 h-8 w-8 text-home-muted hover:text-home-ink" />
          </span>
        </Row>
      </dl>
      <Link
        to="/"
        hash="reminders"
        className={cn(textLink, "mt-3")}
        style={{ color: accent, outlineColor: accent }}
        data-testid="profile-reminders-link"
      >
        Manage reminders <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </Section>
  );
}

/** AC-9: change password (email accounts) and sign out. */
function ActionsSection({
  email,
  canChangePassword,
}: {
  email: string;
  canChangePassword: boolean;
}) {
  const navigate = useNavigate();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function changePassword() {
    if (!email) return;
    setSending(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + "/reset-password",
      });
      if (error) throw error;
      setSent(true);
      toast.success("We've emailed you a link to change your password");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      toast.error(
        /rate limit|after \d+ seconds/i.test(msg)
          ? "Please wait a minute before asking for another email."
          : friendlyError(err, "Could not send the email. Please try again."),
      );
    } finally {
      setSending(false);
    }
  }

  async function signOut() {
    // Same as the account menu: warn about unsynced offline changes and clear this student's
    // offline data, stop this device's reminders, then sign out (locally when offline).
    if (!(await prepareSignOut())) return;
    setSigningOut(true);
    await removeDeviceBeforeSignOut();
    await supabase.auth.signOut(isOffline() ? { scope: "local" } : undefined);
    navigate({ to: "/auth" });
  }

  return (
    <Section title="Account actions" icon={<KeyRound />} testId="profile-actions">
      <div className="flex flex-wrap gap-2">
        {canChangePassword && (
          <button
            type="button"
            onClick={() => void changePassword()}
            disabled={sending || !email}
            className={quietBtn}
            style={{ outlineColor: accent }}
            data-testid="profile-change-password"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            )}
            Change password
          </button>
        )}
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={signingOut}
          className={quietBtn}
          style={{ outlineColor: accent }}
          data-testid="profile-sign-out"
        >
          {signingOut ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <LogOut className="h-4 w-4" aria-hidden="true" />
          )}
          Sign out
        </button>
      </div>
      {sent && (
        <p
          className="mt-3 text-sm text-home-text"
          role="status"
          data-testid="profile-password-sent"
        >
          We've emailed you a link to change your password. Check {email}.
        </p>
      )}
      {!canChangePassword && (
        <p className="mt-3 text-xs text-home-muted" data-testid="profile-google-note">
          You sign in with Google, so there's no LectureLoop password to change.
        </p>
      )}
      <p className="mt-4 text-xs text-home-muted">
        Want to delete your account?{" "}
        <Link
          to="/contact"
          className="font-medium underline underline-offset-4"
          style={{ color: accent }}
        >
          Contact us
        </Link>
        .
      </p>
    </Section>
  );
}

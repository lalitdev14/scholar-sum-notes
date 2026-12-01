import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowRight,
  Bell,
  BookOpen,
  GraduationCap,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Palette,
  Sparkles,
  University,
  UserRound,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { AuthenticatedHeader } from "@/components/AuthenticatedHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { ThemeToggle } from "@/components/ThemeToggle";
import { REMINDERS_KEY } from "@/components/RemindersCard";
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
import { PLANS, usePlan } from "@/lib/plan";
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
};

async function loadProfile(): Promise<ProfileData | null> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const user = userData.user;
  if (!user) return null;
  // Only the signed-in student's own row (AC-10).
  const { data, error } = await supabase
    .from("profiles")
    .select("full_name, universities(name)")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  const uni = data?.universities as { name?: string } | { name?: string }[] | null | undefined;
  const university = Array.isArray(uni) ? (uni[0]?.name ?? "") : (uni?.name ?? "");
  return { user, fullName: data?.full_name ?? "", university };
}

const accent = "var(--home-accent)";
const fill = "var(--uni-primary, #57068c)";
const card = "min-w-0 rounded-2xl border border-home-line bg-home-block p-5 sm:p-6";
const primaryBtn =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const outlineBtn =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-home-chip-line bg-home-block px-4 py-2.5 text-sm font-semibold text-home-ink transition hover:border-home-chip-line-hover focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60";
const textLink =
  "inline-flex items-center gap-1.5 rounded text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2";

function ProfilePage() {
  const { data, isPending, error } = useQuery({ queryKey: PROFILE_KEY, queryFn: loadProfile });

  return (
    <div className="flex min-h-screen flex-col bg-home-page">
      <AuthenticatedHeader />
      <main
        className="mx-auto w-full max-w-[100rem] flex-1 px-4 pb-20 pt-10 sm:px-6 sm:pt-14 lg:px-10 xl:px-16"
        data-testid="profile-page"
      >
        <div className="max-w-5xl">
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
      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-48 rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

function ProfileContent({ profile }: { profile: ProfileData }) {
  const { user } = profile;
  const fullName = formatFullName(profile.fullName);
  const method = signInMethod(user);
  const memberSince = memberSinceLabel(user.created_at);

  return (
    <>
      {/* Hero: avatar, name and the facts that never change here. */}
      <section
        aria-labelledby="profile-title"
        className="motion-rise flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-7"
      >
        <span
          className="grid h-20 w-20 shrink-0 place-items-center rounded-full text-2xl font-bold text-white shadow-[0_18px_40px_-20px_rgba(60,10,90,0.7)] sm:h-24 sm:w-24 sm:text-3xl"
          style={{ backgroundColor: fill }}
          aria-hidden="true"
          data-testid="profile-avatar"
        >
          {initialsFor(fullName)}
        </span>
        <div className="min-w-0">
          <h1
            id="profile-title"
            className="text-xs font-medium uppercase tracking-[0.2em] text-home-label"
          >
            Your profile
          </h1>
          <p
            className="mt-2 text-[2.25rem] font-bold leading-[1.05] tracking-[-0.035em] break-words text-home-ink sm:text-5xl"
            data-testid="profile-name"
          >
            {fullName || "Your name"}
          </p>
          {memberSince && (
            <p className="mt-2 text-sm text-home-muted" data-testid="profile-member-since">
              {memberSince}
            </p>
          )}
        </div>
      </section>

      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        <Card title="Account" icon={<UserRound />} index={0} testId="profile-account">
          <dl className="space-y-4">
            <Fact label="Email" icon={<Mail />} testId="profile-email">
              <span className="break-all">{user.email ?? "—"}</span>
            </Fact>
            <Fact label="Signs in with" icon={<KeyRound />} testId="profile-sign-in">
              {SIGN_IN_LABEL[method]}
            </Fact>
            <Fact label="University" icon={<University />} testId="profile-university">
              {profile.university || "Not set"}
            </Fact>
          </dl>
          <div className="mt-6 border-t border-home-line pt-5">
            <NameForm saved={profile.fullName} />
          </div>
        </Card>

        <SchoolCard user={user} />
        <PlanCard />
        <ClassesCard />
        <DeviceCard />
        <ActionsCard email={user.email ?? ""} canChangePassword={hasPassword(method)} />
      </div>
    </>
  );
}

function Card({
  title,
  icon,
  index,
  testId,
  children,
  action,
}: {
  title: string;
  icon: ReactNode;
  index: number;
  testId: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const id = useId();
  return (
    <section
      className={cn(card, "motion-rise")}
      style={{ "--i": index + 1 } as CSSProperties}
      aria-labelledby={id}
      data-testid={testId}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2
          id={id}
          className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-home-label [&_svg]:h-4 [&_svg]:w-4"
        >
          <span style={{ color: accent }} aria-hidden="true">
            {icon}
          </span>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Fact({
  label,
  icon,
  testId,
  children,
}: {
  label: string;
  icon: ReactNode;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-home-icon-bg [&_svg]:h-4 [&_svg]:w-4"
        style={{ color: accent }}
        aria-hidden="true"
      >
        {icon}
      </span>
      <div className="min-w-0">
        <dt className="text-xs text-home-muted">{label}</dt>
        <dd className="text-[0.95rem] font-medium text-home-ink" data-testid={testId}>
          {children}
        </dd>
      </div>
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
    <form onSubmit={save} noValidate data-testid="profile-name-form">
      <Label htmlFor={inputId} className="text-sm font-semibold text-home-ink">
        Full name
      </Label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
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
          className="h-11 min-w-0 flex-1 rounded-xl border-home-chip-line bg-home-block text-home-ink"
          data-testid="profile-name-input"
        />
        <button
          type="submit"
          disabled={!changed || saving}
          className={primaryBtn}
          style={{ backgroundColor: fill, outlineColor: accent }}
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
    </form>
  );
}

/** AC-3 / AC-8: NYU school and program, stored like the subjects dialog does. */
function SchoolCard({ user }: { user: User }) {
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
    <Card
      title="NYU school and program"
      icon={<GraduationCap />}
      index={1}
      testId="profile-school"
      action={
        !editing && (
          <button
            type="button"
            onClick={startEditing}
            className={cn(textLink, "text-xs")}
            style={{ color: accent, outlineColor: accent }}
            data-testid="profile-school-edit"
          >
            {saved.school ? "Change" : "Set school and program"}
          </button>
        )
      }
    >
      {!editing ? (
        <dl className="space-y-4">
          <Fact label="School" icon={<University />} testId="profile-school-value">
            {saved.school?.name ?? "Not set"}
          </Fact>
          <Fact label="Program" icon={<BookOpen />} testId="profile-program-value">
            {saved.program || "Not set"}
          </Fact>
        </dl>
      ) : (
        <form onSubmit={save} className="space-y-4" data-testid="profile-school-form">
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
              className={outlineBtn}
              style={{ outlineColor: accent }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

/** AC-4: plan and this week's AI summaries (same source as /plans and the quota). */
function PlanCard() {
  const { data: plan, isPending } = usePlan();
  const isPro = plan?.plan === "pro";
  const used = plan?.summariesUsedThisWeek ?? 0;
  const limit = plan?.freeSummariesPerWeek ?? 0;
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

  return (
    <Card title="Plan" icon={<Sparkles />} index={2} testId="profile-plan">
      {isPending ? (
        <Skeleton className="h-16 rounded-xl" />
      ) : (
        <>
          <p
            className="text-2xl font-bold tracking-[-0.02em] text-home-ink"
            data-testid="profile-plan-name"
          >
            {isPro ? PLANS.pro.name : PLANS.free.name}
          </p>
          {isPro ? (
            <p className="mt-1 text-sm text-home-text" data-testid="profile-plan-usage">
              {used} AI summar{used === 1 ? "y" : "ies"} this week · unlimited (up to 20 a day)
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-home-text" data-testid="profile-plan-usage">
                {used} of {limit} AI summaries used this week
              </p>
              <div
                className="mt-3 h-2 overflow-hidden rounded-full bg-home-icon-bg"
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
              <p className="mt-2 text-xs text-home-muted">Resets every Monday (UTC).</p>
            </>
          )}
        </>
      )}
      <Link
        to="/plans"
        className={cn(textLink, "mt-4")}
        style={{ color: accent, outlineColor: accent }}
        data-testid="profile-plans-link"
      >
        {isPro ? "See plans" : "See plans and upgrade"}{" "}
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </Card>
  );
}

/** AC-5: enrolled classes (own enrollments only). */
function ClassesCard() {
  const viewTransitions = useViewTransitions();
  const { data: ids } = useQuery(myEnrollmentsQueryOptions());
  const { data: classes, isPending } = useQuery({
    ...dashboardClassesQueryOptions(ids ?? []),
    enabled: ids !== undefined,
  });
  const list = classes ?? [];
  const loading = ids === undefined || isPending;

  return (
    <Card
      title="Classes"
      icon={<BookOpen />}
      index={3}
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
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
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
            className="max-h-72 space-y-2 overflow-y-auto pr-1"
            data-testid="profile-classes-list"
          >
            {list.map((c) => (
              <li key={c.id}>
                <Link
                  to="/class/$classId"
                  params={{ classId: c.id }}
                  viewTransition={viewTransitions}
                  preload="intent"
                  className="group flex items-center gap-3 rounded-xl border border-home-line px-4 py-3 transition hover:border-home-line-hover focus-visible:outline-2 focus-visible:outline-offset-2"
                  style={{ outlineColor: accent }}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-xs text-home-muted">
                      {c.code}
                    </span>
                    <span className="block truncate font-semibold text-home-ink">{c.subject}</span>
                  </span>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-home-muted transition group-hover:translate-x-0.5 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
          <Link
            to="/dashboard"
            className={cn(textLink, "mt-4")}
            style={{ color: accent, outlineColor: accent }}
            data-testid="profile-dashboard-link"
          >
            Open your dashboard <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </>
      )}
    </Card>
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
function DeviceCard() {
  const reminders = useDeviceReminders();
  const theme = useTheme();
  return (
    <Card title="This device" icon={<Bell />} index={4} testId="profile-device">
      <dl className="space-y-4">
        <Fact label="Reminders" icon={<Bell />} testId="profile-reminders">
          <span data-state={reminders}>{REMINDER_LABEL[reminders]}</span>
        </Fact>
        <Fact label="Theme" icon={<Palette />} testId="profile-theme">
          <span className="inline-flex items-center gap-2">
            {theme === "dark" ? "Dark" : "Light"}
            <ThemeToggle className="h-8 w-8 border border-home-chip-line text-home-ink hover:border-home-chip-line-hover" />
          </span>
        </Fact>
      </dl>
      <Link
        to="/"
        hash="reminders"
        className={cn(textLink, "mt-5")}
        style={{ color: accent, outlineColor: accent }}
        data-testid="profile-reminders-link"
      >
        Manage reminders <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </Card>
  );
}

/** AC-9: change password (email accounts) and sign out. */
function ActionsCard({ email, canChangePassword }: { email: string; canChangePassword: boolean }) {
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
    setSigningOut(true);
    // Same as the account menu: this device stops getting this student's reminders.
    await removeDeviceBeforeSignOut();
    await supabase.auth.signOut();
    navigate({ to: "/auth" });
  }

  return (
    <Card title="Account actions" icon={<KeyRound />} index={5} testId="profile-actions">
      <div className="flex flex-wrap gap-2">
        {canChangePassword && (
          <button
            type="button"
            onClick={() => void changePassword()}
            disabled={sending || !email}
            className={outlineBtn}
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
          className={outlineBtn}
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
    </Card>
  );
}

import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookPlus,
  CalendarDays,
  GraduationCap,
  LayoutGrid,
  NotebookText,
  Plus,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SemesterSubjectsDialog } from "@/components/SemesterSubjectsDialog";
import { NextLectureCard } from "@/components/NextLectureCard";
import { RemindersCard } from "@/components/RemindersCard";
import { supabase } from "@/integrations/supabase/client";
import { campusScene } from "@/lib/campus-scene";
import { homeGreeting } from "@/lib/greetings";
import { useTheme } from "@/lib/theme";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { classTransitionStyle, useViewTransitions } from "@/lib/motion";
import { formatFullName } from "@/lib/format-name";
import { LAST_CLASS_KEY } from "@/lib/last-class";
import { isTourDoneOnDevice, startTour } from "@/components/GuidedTour";
import { shouldAutoStartTour } from "@/lib/tour-steps";
import { CampusPicture } from "@/components/CampusPicture";
import { AskTutorButton } from "@/components/tutor/AskTutorButton";

type Activity = "typed" | "handwriting" | "opened";
const ACTIVITY_LABEL: Record<Activity, string> = {
  typed: "You last typed notes here",
  handwriting: "You last wrote by hand here",
  opened: "You were last here",
};

function lastVisit(): { id: string; at: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_CLASS_KEY) ?? "null");
    return v && typeof v.id === "string" && typeof v.at === "number" ? v : null;
  } catch {
    return null;
  }
}

function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const n = (v: number, unit: string) => `${v} ${unit}${v === 1 ? "" : "s"} ago`;
  if (s < 3600) return n(Math.max(1, Math.round(s / 60)), "minute");
  if (s < 86400) return n(Math.round(s / 3600), "hour");
  if (s < 2 * 86400) return "yesterday";
  if (s < 7 * 86400) return `${Math.round(s / 86400)} days ago`;
  return `on ${new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

/**
 * The home page for a signed-in student: a short welcome note, then the way on to the
 * dashboard and straight into each of their classes.
 */
export function WelcomeHome() {
  const viewTransitions = useViewTransitions();
  // Changes with the picture when the theme does.
  const greeting = homeGreeting(useTheme() === "dark", campusScene(new Date()).hour);
  const { data } = useQuery({
    queryKey: ["welcome-home"],
    queryFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) return { userId: "", name: "", classes: [] };
      const [{ data: profile }, { data: enrollments }] = await Promise.all([
        supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
        supabase.from("enrollments").select("class_id, created_at").eq("user_id", userId),
      ]);
      const ids = (enrollments ?? []).map((e) => e.class_id);
      const addedAt = new Map((enrollments ?? []).map((e) => [e.class_id, e.created_at ?? ""]));
      if (!ids.length) return { userId, name: profile?.full_name ?? "", classes: [] };
      const [{ data: classes }, { data: notes }, { data: pages }] = await Promise.all([
        supabase.from("classes").select("id, subject, code, professor").in("id", ids),
        supabase
          .from("notes")
          .select("class_id, updated_at")
          .eq("user_id", userId)
          .in("class_id", ids),
        supabase
          .from("handwriting_pages")
          .select("class_id, updated_at")
          .eq("user_id", userId)
          .in("class_id", ids)
          .order("updated_at", { ascending: false })
          .limit(200),
      ]);
      const typed = new Map((notes ?? []).map((n) => [n.class_id, n.updated_at]));
      const drawn = new Map<string, string>();
      for (const pg of pages ?? [])
        if (!drawn.has(pg.class_id)) drawn.set(pg.class_id, pg.updated_at);
      const visit = lastVisit();
      const list = (classes ?? [])
        .map((c) => {
          // What happened last in this class: typed notes, handwriting, or just opened it.
          const events: [string, Activity][] = [];
          if (typed.get(c.id)) events.push([typed.get(c.id)!, "typed"]);
          if (drawn.get(c.id)) events.push([drawn.get(c.id)!, "handwriting"]);
          if (visit?.id === c.id) events.push([new Date(visit.at).toISOString(), "opened"]);
          events.sort((a, b) => b[0].localeCompare(a[0]));
          const written = [typed.get(c.id), drawn.get(c.id)].filter(Boolean).sort().pop() ?? null;
          return {
            ...c,
            updatedAt: written,
            addedAt: addedAt.get(c.id) ?? "",
            lastAt: events[0]?.[0] ?? null,
            lastWhat: events[0]?.[1],
          };
        })
        // Most recent first, then alphabetical.
        .sort(
          (a, b) =>
            (b.lastAt ?? "").localeCompare(a.lastAt ?? "") || a.subject.localeCompare(b.subject),
        );
      return { userId, name: profile?.full_name ?? "", classes: list };
    },
  });

  // "Your subjects this semester": opens by itself the first time a student with no
  // classes lands here (once per device), and from the "Update my subjects" button after.
  const [subjectsOpen, setSubjectsOpen] = useState(false);
  // Focus goes back to "My subjects" when the form was opened from it.
  const subjectsButton = useRef<HTMLButtonElement>(null);
  const [openedFromButton, setOpenedFromButton] = useState(false);
  const autoOpened = useRef(false);
  const userId = data?.userId ?? "";
  const hasClasses = (data?.classes.length ?? 0) > 0;
  useEffect(() => {
    if (!userId || hasClasses || autoOpened.current || isSubjectsDone(userId)) return;
    autoOpened.current = true;
    // Wait for any other pop-up (e.g. an admin update) to be closed first.
    let timer: ReturnType<typeof setTimeout>;
    const tryOpen = () => {
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        timer = setTimeout(tryOpen, 500);
      } else setSubjectsOpen(true);
    };
    timer = setTimeout(tryOpen, 600);
    return () => clearTimeout(timer);
  }, [userId, hasClasses]);
  // The guided tour starts by itself for a new student, once the subjects form (if it
  // opens) and any other pop-up are closed. (REQ-2026-12-07-guided-tour-for-new-users)
  const tourTried = useRef(false);
  const tourTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tourTimer.current), []);
  useEffect(() => {
    if (!userId || subjectsOpen || tourTried.current) return;
    // A student with no classes sees the subjects form first.
    if (!hasClasses && !isSubjectsDone(userId)) return;
    tourTried.current = true;
    void supabase.auth.getSession().then(({ data: s }) => {
      const user = s.session?.user;
      if (!shouldAutoStartTour(user, Date.now(), isTourDoneOnDevice(userId))) return;
      const tryStart = () => {
        if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
          tourTimer.current = setTimeout(tryStart, 500);
        } else startTour();
      };
      tourTimer.current = setTimeout(tryStart, 800);
    });
  }, [userId, subjectsOpen, hasClasses]);
  function closeSubjects() {
    setSubjectsOpen(false);
    if (userId) markSubjectsDone(userId);
  }

  const firstName = formatFullName(data?.name ?? "").split(" ")[0];
  const classes = data?.classes ?? [];
  const last = classes[0]?.lastAt ? classes[0] : null;
  // No activity yet: the classes they joined most recently.
  const recent = [...classes]
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.subject.localeCompare(b.subject))
    .slice(0, 3);

  // Lightened in dark mode so it reads on the dark page (src/theme.css).
  const accent = "var(--home-accent)";
  const mono = { fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' };
  const steps = [
    ["01", "Type or handwrite", "Use the Type tab, or the Handwrite tab with a pencil."],
    ["02", "Write on your slides", "Add page → Write on slide to annotate the lecture."],
    ["03", "Summarize", "Turn what you wrote into a study summary in one click."],
  ];

  return (
    <div className="flex-1 bg-home-page">
      <main className="mx-auto w-full max-w-[100rem] px-4 pb-20 pt-10 sm:px-6 sm:pt-14 lg:px-10 xl:px-16 min-[87.5rem]:max-w-6xl min-[87.5rem]:px-10">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-x-10">
          {/* Welcome, and the way back into the last class */}
          <div className="min-w-0">
            <div className="flex min-h-10 items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-campus-ink">
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
                {new Date().toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })}
              </p>
              {userId && (
                <AskTutorButton
                  variant="ghost"
                  className="h-9 max-sm:h-10 shrink-0 rounded-full border border-home-chip-line bg-home-block px-3 text-[0.8125rem] font-medium text-home-text shadow-none hover:border-home-chip-line-hover hover:bg-home-block hover:text-home-ink"
                  data-testid="home-ask-tutor"
                >
                  <GraduationCap className="h-4 w-4" style={{ color: accent }} aria-hidden="true" />
                  Ask the tutor
                </AskTutorButton>
              )}
            </div>
            <h1
              id="welcome-title"
              className="mt-4 text-[2.5rem] font-semibold leading-[1.12] tracking-[-0.015em] text-home-ink sm:text-[3.25rem]"
            >
              {greeting}
              {firstName ? (
                <>
                  ,<br />
                  <span className="relative inline-block max-w-full break-words font-medium italic text-campus-ink">
                    {firstName}.
                    <svg
                      viewBox="0 0 120 10"
                      preserveAspectRatio="none"
                      className="absolute -bottom-1.5 left-0 h-2 w-full text-campus-line"
                      aria-hidden="true"
                    >
                      <path
                        d="M1 7C30 2.500 80 1 119 2.500 85 4 45 5.500 3 9.500Z"
                        fill="currentColor"
                      />
                    </svg>
                  </span>
                </>
              ) : (
                "."
              )}
            </h1>

            {last ? (
              <section
                className={homeCard}
                style={classTransitionStyle(last.id)}
                data-class-morph="card"
                aria-labelledby="continue-title"
                data-testid="continue-card"
              >
                <CardLabel id="continue-title">Continue where you left off</CardLabel>
                <ClassRow
                  title={last.subject}
                  detail={
                    <span title={ACTIVITY_LABEL[last.lastWhat ?? "opened"]}>
                      {last.code} · {timeAgo(last.lastAt!)}
                    </span>
                  }
                >
                  <Link
                    to="/class/$classId"
                    params={{ classId: last.id }}
                    viewTransition={viewTransitions}
                    preload="intent"
                    className={homeButton}
                  >
                    Open note
                  </Link>
                </ClassRow>
              </section>
            ) : classes.length ? (
              <section
                className={homeCard}
                aria-labelledby="your-classes-title"
                data-testid="your-classes-card"
              >
                <CardLabel id="your-classes-title">Your classes</CardLabel>
                <ul>
                  {recent.map((c) => (
                    <li key={c.id} style={classTransitionStyle(c.id)} data-class-morph="card">
                      <ClassRow title={c.subject} detail={c.code}>
                        <Link
                          to="/class/$classId"
                          params={{ classId: c.id }}
                          viewTransition={viewTransitions}
                          preload="intent"
                          className={homeButton}
                          aria-label={`Open ${c.subject}`}
                        >
                          Open
                        </Link>
                      </ClassRow>
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <section className={homeCard} aria-label="Get started">
                <CardLabel>Get started</CardLabel>
                <ClassRow
                  title={data ? "Join your first class" : "Open a class to begin"}
                  detail="Find it by name or code on the dashboard."
                >
                  <Link to="/dashboard" className={homeButton}>
                    Find a class
                  </Link>
                </ClassRow>
              </section>
            )}
          </div>

          {/* Day or night campus, with the theme. Last on phones, so the class card stays up. */}
          <CampusPicture className="mx-auto w-full max-w-[36rem]" />
        </div>

        {/* Countdown to the next lecture (from the student's saved NYU sections) */}
        {userId && (
          <NextLectureCard
            classes={classes}
            onSetSections={() => {
              setOpenedFromButton(false);
              setSubjectsOpen(true);
            }}
          />
        )}

        {/* Start writing, or change what is here */}
        {userId && (
          <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
            <button
              ref={subjectsButton}
              type="button"
              onClick={() => {
                setOpenedFromButton(true);
                setSubjectsOpen(true);
              }}
              aria-label="Update my subjects"
              title="Update my subjects"
              data-testid="update-subjects"
              data-tour="subjects"
              className="inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full border border-home-chip-line bg-home-block px-3 text-sm font-medium text-home-text transition hover:border-home-chip-line-hover hover:text-home-ink focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{ outlineColor: accent }}
            >
              <BookPlus className="h-4 w-4" style={{ color: accent }} aria-hidden="true" />
              <span className="hidden sm:inline">My subjects</span>
            </button>
            {classes.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-home-chip-line bg-home-block px-3.5 text-sm font-semibold text-[var(--home-accent)] transition hover:border-home-chip-line-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--home-accent)]"
                    data-testid="home-new-note"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" /> New note
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-80 w-64 overflow-y-auto">
                  <DropdownMenuLabel>Which class is it for?</DropdownMenuLabel>
                  {classes.map((c) => (
                    <DropdownMenuItem key={c.id} asChild>
                      <Link to="/class/$classId" params={{ classId: c.id }}>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{c.subject}</span>
                          <span className="block text-xs text-muted-foreground">{c.code}</span>
                        </span>
                      </Link>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}

        {/* Push reminders 15 and 5 minutes before each class */}
        {userId && <RemindersCard />}

        {/* On to the dashboard */}
        <Link
          to="/dashboard"
          className="group mt-10 flex items-center gap-4 rounded-2xl border border-home-line bg-home-block p-5 transition hover:border-home-line-hover hover:shadow-[0_10px_30px_-20px_rgba(40,20,60,0.4)] focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{ outlineColor: accent }}
          aria-label="Go to your dashboard"
        >
          <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-home-icon-bg"
            style={{ color: accent }}
          >
            <LayoutGrid className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-home-ink">Go to your dashboard</span>
            <span className="block text-sm text-home-muted">
              {data && !classes.length
                ? "You haven't joined a class yet. Find your classes on the dashboard."
                : "All your classes, notes and summaries are on your dashboard."}
            </span>
          </span>
          <ArrowRight
            className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-0.5"
            style={{ color: accent }}
          />
        </Link>

        {/* How it works */}
        <section className="mt-10" aria-labelledby="how-title">
          <h2
            id="how-title"
            className="text-xs font-semibold uppercase tracking-[0.12em] text-home-label"
          >
            How it works
          </h2>
          <ol className="mt-4 grid overflow-hidden rounded-2xl border border-home-line bg-home-block sm:grid-cols-3">
            {steps.map(([n, title, body], i) => (
              <li
                key={n}
                className={`p-6 ${i > 0 ? "border-t border-home-line sm:border-l sm:border-t-0" : ""}`}
              >
                <span className="text-sm font-medium" style={{ ...mono, color: accent }}>
                  {n}
                </span>
                <p className="mt-3 text-lg font-semibold text-home-ink">{title}</p>
                <p className="mt-1.5 text-[0.95rem] leading-relaxed text-home-body">{body}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
      {userId && (
        <SemesterSubjectsDialog
          open={subjectsOpen}
          onOpenChange={(o) => (o ? setSubjectsOpen(true) : closeSubjects())}
          onDone={closeSubjects}
          returnFocusTo={openedFromButton ? subjectsButton : undefined}
          userId={userId}
          currentClasses={classes.map((c) => ({ id: c.id, subject: c.subject, code: c.code }))}
        />
      )}
    </div>
  );
}

/** Set once a student has pressed Done on (or closed) the subjects form on this device. */
const subjectsDoneKey = (userId: string) => `lectureloop:subjects-done:${userId}`;
function isSubjectsDone(userId: string) {
  try {
    return localStorage.getItem(subjectsDoneKey(userId)) === "1";
  } catch {
    return false;
  }
}
function markSubjectsDone(userId: string) {
  try {
    localStorage.setItem(subjectsDoneKey(userId), "1");
  } catch {
    // Private mode: the pop-up may show again next time, which is harmless.
  }
}

const homeCard =
  "motion-tilt mt-7 min-w-0 rounded-2xl border border-home-line bg-home-block p-5 shadow-[0_12px_32px_-24px_rgba(40,20,60,0.35)]";
const homeButton =
  "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--home-accent)] px-4 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--home-accent)] dark:text-home-page";

function CardLabel({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="text-xs font-semibold uppercase tracking-[0.12em] text-home-label">
      {children}
    </p>
  );
}

/** One class in the card at the top: its name, a short line under it, and a button. */
function ClassRow({
  title,
  detail,
  children,
}: {
  title: string;
  detail: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mt-3 flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-home-icon-bg text-[var(--home-accent)] max-[23rem]:hidden">
        <NotebookText className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 break-words font-semibold leading-snug text-home-ink">{title}</p>
        <p className="mt-0.5 text-sm text-home-muted">{detail}</p>
      </div>
      {children}
    </div>
  );
}

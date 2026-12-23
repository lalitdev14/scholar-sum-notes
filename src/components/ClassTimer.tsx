import { useEffect, useMemo, useRef, useState } from "react";
import { useNow } from "@/hooks/use-now";
import { useMySections } from "@/lib/class-sections";
import { useAcademicCalendar, useMyCompletions } from "@/lib/academic-calendar-client";
import { SplitFlap } from "@/components/SplitFlap";
import { classTimerState, clockParts, formatClock, type ClassTimerState } from "@/lib/class-timer";
import { countdownParts, NYU_TIME_ZONE, type ScheduledClass } from "@/lib/next-lecture";
import { cn } from "@/lib/utils";

/** Screen-reader wording of the timer, at most minute-level detail. */
function spokenText(state: ClassTimerState, clock: string, done: boolean): string {
  switch (state.kind) {
    case "before":
      return `Time ${clock}.`;
    case "none":
      return `Time ${clock}. No class times saved.`;
    case "ended":
      return done
        ? `Time ${clock}. This class is done for you.`
        : `Time ${clock}. No more classes this term.`;
    default:
      return `Time ${clock}. ${state.spoken}.`;
  }
}

/**
 * Class page header timer: the current time (New York, in the reader's 12/24-hour locale
 * format) as a compact split-flap clock, plus, during class, the time left as flaps and a
 * progress bar. Outside class only the clock (no countdown or next-class label). Ticks with the
 * shared 1 s clock; screen readers get a polite update at most once a minute.
 */
export function ClassTimer({
  classId,
  subject,
  onSetTimes,
  className,
}: {
  classId: string;
  subject: string;
  /** Opens the section picker ("Set class times"). */
  onSetTimes: () => void;
  className?: string;
}) {
  const now = useNow();
  const { data: saved, isPending } = useMySections();
  const section = saved?.get(classId);
  const calendar = useAcademicCalendar();
  const { data: completions } = useMyCompletions();
  const completedOn = completions?.[classId] ?? null;

  const item = useMemo<ScheduledClass | null>(
    () =>
      section
        ? {
            classId,
            name: subject,
            meetings: section.meetings,
            startDate: section.startDate,
            endDate: section.endDate,
            skipDates: section.skipDates,
            term: section.term,
            savedAt: section.updatedAt,
            completedOn,
          }
        : null,
    [section, classId, subject, completedOn],
  );

  const state = now ? classTimerState(item, now, NYU_TIME_ZONE, calendar) : null;
  const clock = now ? formatClock(now) : "";
  const spoken = state ? spokenText(state, clock, !!completedOn) : "";

  // Polite live region: changes at most once a minute (or when the state kind changes).
  const [announced, setAnnounced] = useState("");
  const last = useRef<{ at: number; kind: string | null }>({ at: 0, kind: null });
  useEffect(() => {
    if (!state || !now || spoken === announced) return;
    const t = now.getTime();
    if (last.current.kind === state.kind && t - last.current.at < 60_000) return;
    last.current = { at: t, kind: state.kind };
    setAnnounced(spoken);
  }, [spoken, state, now, announced]);

  if (!now || !state || isPending) return null;

  const during = state.kind === "during" ? state : null;
  const urgent = !!during?.lastMinutes;
  // Time left in class as MM:SS flaps (H:MM:SS for a class longer than an hour).
  const left = during ? countdownParts(during.remaining, true) : null;
  const flipClock = clockParts(now);

  return (
    <div
      className={cn(
        "inline-flex min-w-0 max-w-full flex-col gap-1.5 text-sm text-muted-foreground",
        className,
      )}
      data-testid="class-timer"
      data-state={state.kind}
      data-urgent={urgent || undefined}
    >
      <span className="flex min-w-0 flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
        <span
          aria-hidden="true"
          className="inline-flex shrink-0 items-center gap-1"
          data-testid="class-timer-clock"
          data-time={clock}
        >
          <SplitFlap size="sm" value={flipClock.digits} />
          {flipClock.period && (
            <span
              className="text-[11px] font-semibold tracking-wide text-foreground"
              data-testid="class-timer-period"
            >
              {flipClock.period}
            </span>
          )}
        </span>
        {left && (
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 items-center gap-1.5 border-l border-border pl-2.5"
            data-testid="class-timer-left"
          >
            <SplitFlap size="sm" alert={urgent} value={left.clock} />
            <span
              className={cn("text-xs", urgent && "font-semibold text-destructive")}
              data-testid="class-timer-label"
            >
              left
            </span>
          </span>
        )}
        {state.kind === "ended" && (
          <span aria-hidden="true" className="text-xs" data-testid="class-timer-label">
            {completedOn ? "Class done for you" : "No more classes this term"}
          </span>
        )}
        {state.kind === "none" && (
          <button
            type="button"
            onClick={onSetTimes}
            className="rounded-sm text-xs text-primary underline-offset-4 max-sm:-my-2.5 max-sm:inline-flex max-sm:min-h-10 max-sm:items-center max-sm:px-1 max-sm:text-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            data-testid="class-timer-set-times"
          >
            Set class times
          </button>
        )}
      </span>
      {during && (
        <span
          role="progressbar"
          aria-label={`${subject} class progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(during.progress * 100)}
          className="block h-1 w-full min-w-24 overflow-hidden rounded-full bg-muted"
          data-testid="class-timer-progress"
        >
          <span
            className={cn(
              "block h-full rounded-full transition-[width] duration-1000 ease-linear motion-reduce:transition-none",
              urgent ? "bg-destructive" : "bg-primary",
            )}
            style={{ width: `${(during.progress * 100).toFixed(2)}%` }}
          />
        </span>
      )}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {announced}
      </span>
    </div>
  );
}

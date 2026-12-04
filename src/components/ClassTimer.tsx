import { useEffect, useMemo, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { useNow } from "@/hooks/use-now";
import { useMySections } from "@/lib/class-sections";
import { SplitFlap } from "@/components/SplitFlap";
import { classTimerState, formatClock, type ClassTimerState } from "@/lib/class-timer";
import { countdownParts, dayLabel, type ScheduledClass } from "@/lib/next-lecture";
import { cn } from "@/lib/utils";

/** Screen-reader wording of the timer, at most minute-level detail. */
function spokenText(state: ClassTimerState, clock: string): string {
  switch (state.kind) {
    case "none":
      return `Time ${clock}. No class times saved.`;
    case "ended":
      return `Time ${clock}. No more classes this term.`;
    default:
      return `Time ${clock}. ${state.spoken}.`;
  }
}

/**
 * Class page header timer: the current time (New York, in the reader's locale format) and, as
 * compact split-flap digits like the home card, how much of this class is left or how long
 * until it meets next. Ticks with the shared 1 s clock; screen
 * readers get a polite update at most once a minute.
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
          }
        : null,
    [section, classId, subject],
  );

  const state = now ? classTimerState(item, now) : null;
  const clock = now ? formatClock(now) : "";
  const spoken = state ? spokenText(state, clock) : "";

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
  const before = state.kind === "before" ? state : null;
  const urgent = !!during?.lastMinutes;
  // Same digits as the home card: MM:SS under an hour during class, a days group from 24 h on.
  const parts = during
    ? countdownParts(during.remaining, true)
    : before
      ? countdownParts(before.until)
      : null;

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
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span aria-hidden="true" className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn("inline-flex items-center gap-1.5", parts && "mr-1")}>
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span
              className="font-medium tabular-nums text-foreground"
              data-testid="class-timer-clock"
            >
              {clock}
            </span>
          </span>
          {!parts && <span className="opacity-60">·</span>}
          {state.kind === "ended" && <span>No more classes this term</span>}
          {parts && (
            <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
              {parts.days > 0 && (
                <span className="inline-flex items-center gap-1" data-testid="class-timer-days">
                  <SplitFlap size="sm" value={String(parts.days)} />
                  <span className="text-xs">{dayLabel(parts.days)}</span>
                </span>
              )}
              <SplitFlap size="sm" alert={urgent} value={parts.clock} className="shrink-0" />
              <span
                className={cn(
                  "text-xs",
                  urgent && "font-semibold text-destructive",
                  before?.soon && "text-foreground",
                )}
                data-testid="class-timer-label"
              >
                {during ? "left" : `Next: ${before?.when}`}
              </span>
            </span>
          )}
        </span>
        {state.kind === "none" && (
          <button
            type="button"
            onClick={onSetTimes}
            className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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

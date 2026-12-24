import { cn } from "@/lib/utils";
import { useMemo, useState } from "react";
import { useNow } from "@/hooks/use-now";
import { CheckCircle2, MoreHorizontal, Plus } from "lucide-react";
import { SplitFlap } from "@/components/SplitFlap";
import { useMySections } from "@/lib/class-sections";
import { isManualSection, manualLabel } from "@/lib/manual-schedule";
import { albertLabel, isAlbertSection, shortRoom } from "@/lib/albert-import";
import { AlbertImportButton } from "@/components/AlbertImportDialog";
import { MarkClassDoneDialog } from "@/components/ClassDoneDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAcademicCalendar, useMyCompletions } from "@/lib/academic-calendar-client";
import {
  countdownParts,
  dayLabel,
  durationWords,
  findNextLecture,
  formatLectureTime,
  NYU_TIME_ZONE,
  timeLeft,
  type ScheduledClass,
} from "@/lib/next-lecture";

type Status = "loading" | "invite" | "none" | "later" | "soon" | "now";

/**
 * Home page "Next lecture" card: counts down to the soonest lecture across the student's
 * classes with a saved NYU section (New York time). Always split-flap digits: HH:MM:SS within
 * 24 hours ("soon"), with a days group in front from 24 hours on ("later"); "happening now"
 * counts down to the end of the lecture. Uses the university's academic calendar (holidays,
 * substitution days, last day of classes) and the student's own "class done" dates; when no
 * lecture is left it shows "Semester's over" with a link to add next term's classes.
 */
export function NextLectureCard({
  classes,
  onSetSections,
}: {
  classes: { id: string; subject: string; code: string }[];
  /** Opens the place where sections are set (the subjects form). */
  onSetSections: () => void;
}) {
  const now = useNow();
  const { data: saved, isPending, isError } = useMySections();
  const calendar = useAcademicCalendar();
  const { data: completions } = useMyCompletions();
  const [doneFor, setDoneFor] = useState<{ classId: string; subject: string } | null>(null);

  const items = useMemo<ScheduledClass[]>(() => {
    if (!saved) return [];
    return classes.flatMap((c) => {
      const s = saved.get(c.id);
      return s
        ? [
            {
              classId: c.id,
              name: c.subject,
              code: c.code,
              // Times the student entered themselves read "Your times · Tue, Thu 2:00–3:15 pm";
              // imported ones "From Albert · Mon 4:55–6:55 pm, Fri 2:45–3:35 pm".
              sectionNo: isManualSection(s) || isAlbertSection(s) ? "" : s.sectionNo,
              meets: isManualSection(s)
                ? manualLabel(s.meets)
                : isAlbertSection(s)
                  ? albertLabel(s.meets)
                  : s.meets,
              meetings: s.meetings,
              startDate: s.startDate,
              endDate: s.endDate,
              skipDates: s.skipDates,
              term: s.term,
              savedAt: s.updatedAt,
              completedOn: completions?.[c.id] ?? null,
            },
          ]
        : [];
    });
  }, [saved, classes, completions]);

  const next = now && items.length ? findNextLecture(items, now, NYU_TIME_ZONE, calendar) : null;

  let status: Status;
  if (!now || (isPending && !isError)) status = "loading";
  else if (!items.length) status = "invite";
  else if (!next) status = "none";
  else if (next.status === "now") status = "now";
  // "later" from 24 hours on (the days group shows), else "soon"; same seconds as the digits.
  else if (timeLeft(next.start, now).total >= 86400) status = "later";
  else status = "soon";

  // Text/icon colour (lightened in dark theme) and the button fill (white text on it).
  const accent = "var(--home-accent)";
  const fill = "var(--uni-primary, #57068c)";
  const left = now && next ? timeLeft(next.status === "now" ? next.end : next.start, now) : null;
  // "Mon 4:55 pm · Warren Weaver 109" when the room is known.
  const room = next ? shortRoom(next.location) : "";
  const when =
    now && next ? `${formatLectureTime(next.start, now)}${room ? ` · ${room}` : ""}` : "";
  const name = next?.item.name ?? "";
  const detail = next
    ? [next.item.code, next.item.sectionNo && `Section ${next.item.sectionNo}`, next.item.meets]
        .filter(Boolean)
        .join(" · ")
    : "";

  const parts = left ? countdownParts(left.total, status === "now") : null;

  // Screen readers get the time in words, changing once a minute (not announced every second).
  const spoken =
    (status === "soon" || status === "later") && left
      ? `${name} starts in ${durationWords(left.total)}, ${when}.`
      : status === "now" && left
        ? `${name} is happening now and ends in ${durationWords(left.total)}.`
        : "";

  return (
    <section
      className="mt-10 flex items-start gap-4 rounded-2xl border border-home-line bg-home-block p-5 sm:gap-6 sm:p-6"
      aria-labelledby="next-lecture-title"
      data-testid="next-lecture-card"
      data-tour="next-lecture"
      data-status={status}
    >
      {/* A phone needs the whole width for the countdown digits, which name the day below. */}
      <CalendarTile
        date={next?.start ?? now}
        accent={fill}
        className={next ? "max-sm:hidden" : ""}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="next-lecture-title"
            className="text-xs font-semibold uppercase tracking-[0.12em] text-home-label"
          >
            Next lecture
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            {(status === "soon" || status === "now" || status === "later") && (
              <button
                type="button"
                onClick={onSetSections}
                className="shrink-0 text-xs font-medium text-home-label max-sm:-my-3 max-sm:inline-flex max-sm:min-h-10 max-sm:items-center max-sm:px-1 max-sm:text-sm underline-offset-4 hover:text-home-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{ outlineColor: accent }}
                data-testid="next-lecture-change-sections"
              >
                Change sections
              </button>
            )}
            {(status === "soon" || status === "now" || status === "later") && next && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="grid h-8 w-8 place-items-center rounded-full text-home-label hover:bg-home-line/40 hover:text-home-ink focus-visible:outline-2 focus-visible:outline-offset-2 max-sm:-my-2 max-sm:h-10 max-sm:w-10"
                    style={{ outlineColor: accent }}
                    aria-label={`More options for ${next.item.name}`}
                    data-testid="next-lecture-menu"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onSelect={() =>
                      setDoneFor({ classId: next.item.classId, subject: next.item.name })
                    }
                    data-testid="next-lecture-mark-done"
                  >
                    <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                    This class is over for me
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
        {doneFor && (
          <MarkClassDoneDialog
            open={!!doneFor}
            onOpenChange={(open) => !open && setDoneFor(null)}
            classId={doneFor.classId}
            subject={doneFor.subject}
          />
        )}

        {status === "loading" && (
          <p className="mt-3 h-[4.5rem] text-sm text-home-muted" aria-busy="true">
            Loading your timetable…
          </p>
        )}

        {status === "invite" && (
          <div className="mt-3" data-testid="next-lecture-invite">
            <p className="text-lg font-semibold text-home-ink">See when your next lecture starts</p>
            <p className="mt-1 text-sm text-home-body">
              {classes.length
                ? "Pick your NYU section (or enter your class times) for each class and we'll count down to your next lecture."
                : "Add your subjects and pick your NYU section or enter your class times, and we'll count down to your next lecture."}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onSetSections}
                className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{ backgroundColor: fill, outlineColor: accent }}
                data-testid="next-lecture-set-sections"
              >
                Set your sections
              </button>
              <AlbertImportButton
                variant="outline"
                size="default"
                className="h-10 rounded-xl"
                testId="next-lecture-albert-import"
              />
            </div>
            <p className="mt-2 text-xs text-home-muted">
              Have your NYU Albert class calendar? Import it to set up every class at once (Albert →
              Student Center → Class Calendar → Download).
            </p>
          </div>
        )}

        {status === "none" && (
          <div
            className="mt-1.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3"
            data-testid="next-lecture-none"
          >
            <div className="min-w-0">
              <p
                className="text-lg font-semibold text-home-ink"
                data-testid="next-lecture-semester-over"
              >
                That's a wrap for the semester.
              </p>
              <p className="mt-0.5 text-sm text-home-body">
                Add next term's classes when you have your schedule.
              </p>
            </div>
            <button
              type="button"
              onClick={onSetSections}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-home-chip-line px-4 text-sm font-semibold transition hover:border-home-chip-line-hover hover:bg-home-icon-bg focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{ color: accent, outlineColor: accent }}
              data-testid="next-lecture-add-next-term"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Add classes
            </button>
          </div>
        )}

        {(status === "soon" || status === "later" || status === "now") && parts && (
          <div className="mt-3" data-testid="next-lecture-countdown">
            <p
              className="text-[0.95rem] font-semibold text-home-ink"
              data-testid="next-lecture-title"
              aria-hidden="true"
            >
              {status === "now" ? (
                <>
                  {name} · <span style={{ color: accent }}>happening now</span> · ends in
                </>
              ) : (
                <>{name} starts in</>
              )}
            </p>
            {/* The days group wraps above the clock when the card is too narrow for both. */}
            <div
              className="mt-2.5 flex max-w-full flex-wrap items-center gap-x-3 gap-y-2"
              data-testid="next-lecture-digits"
            >
              {parts.days > 0 && (
                <span className="flex items-center gap-2" data-testid="next-lecture-days">
                  <SplitFlap value={String(parts.days)} />
                  <span
                    className="text-sm font-medium text-home-muted"
                    data-testid="next-lecture-days-label"
                    aria-hidden="true"
                  >
                    {dayLabel(parts.days)}
                  </span>
                </span>
              )}
              <SplitFlap value={parts.clock} />
            </div>
            <p className="mt-2.5 text-sm text-home-muted" data-testid="next-lecture-when">
              {status === "now" ? `Started ${when}` : when}
              {detail ? ` · ${detail}` : ""}
            </p>
          </div>
        )}

        {spoken && (
          <p className="sr-only" data-testid="next-lecture-sr">
            {spoken}
            {detail ? ` ${detail}.` : ""}
          </p>
        )}
      </div>
    </section>
  );
}

/** A tear-off calendar page: the next lecture's date (New York time), or today's. */
function CalendarTile({
  date,
  accent,
  className,
}: {
  date: Date | null;
  accent: string;
  className?: string;
}) {
  const part = (options: Intl.DateTimeFormatOptions) =>
    date?.toLocaleDateString("en-US", { ...options, timeZone: NYU_TIME_ZONE });
  return (
    <span
      className={cn(
        "w-12 shrink-0 overflow-hidden rounded-xl border border-home-line bg-home-page text-center shadow-sm sm:w-14",
        className,
      )}
      aria-hidden="true"
      data-testid="next-lecture-date"
    >
      <span
        className="block py-1 text-[0.65rem] font-bold uppercase leading-none tracking-wider text-white"
        style={{ backgroundColor: accent }}
      >
        {part({ month: "short" }) ?? "\u00a0"}
      </span>
      <span className="block py-1.5 font-display text-xl font-bold leading-none text-home-ink sm:py-2 sm:text-2xl">
        {part({ day: "numeric" }) ?? "\u00a0"}
      </span>
    </span>
  );
}

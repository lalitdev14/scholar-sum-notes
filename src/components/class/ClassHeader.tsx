import { Link } from "@tanstack/react-router";
import { ArrowLeft, Layers, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClassOptionsMenu } from "@/components/class/ClassOptionsMenu";
import { useClassDone } from "@/components/ClassDoneDialog";
import { ClassTimer } from "@/components/ClassTimer";
import { AskTutorButton } from "@/components/tutor/AskTutorButton";
import { useStudyAccess } from "@/hooks/useStudyAccess";
import { useMySections } from "@/lib/class-sections";
import { classTransitionStyle, useViewTransitions } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Klass = {
  id: string;
  subject: string;
  code: string;
  professor: string | null;
  term: string | null;
};

/** The quiet line under the class name: professor and class times, or that the class is done. */
function ClassDetails({ klass }: { klass: Klass }) {
  const { data: sections, isPending } = useMySections();
  const done = useClassDone(klass.id, klass.subject);
  const meets = sections?.get(klass.id)?.meets;
  const text = [
    klass.professor,
    done.on ? `Class done · ${done.label}` : meets || (isPending ? null : "No class times yet"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <p
      className="min-h-4 truncate text-xs leading-4 text-muted-foreground max-sm:text-sm max-sm:leading-5"
      title={text}
      data-testid="class-header-meta"
    >
      {/* The site header hides the class code on phones; it shows here instead. */}
      {klass.code && <span className="font-medium sm:hidden">{klass.code} · </span>}
      {text}
    </p>
  );
}

/**
 * The class page's header: one row from 1024 px (name | clock | actions), so the notes and slides
 * get the height. It shares a View Transition name with the class card, so opening a class morphs
 * the card. The side columns share the free space equally, which keeps the clock on the centre
 * line; the name shortens first. Narrower screens put the actions on a row of their own.
 */
export function ClassHeader({
  classId,
  klass,
  summarizing,
  summariesLeft,
  freeSummaries,
  offline,
  onSummarize,
}: {
  classId: string;
  klass: Klass | undefined;
  summarizing: boolean;
  /** Free summaries left this week, or null when there's no limit to show. */
  summariesLeft: number | null;
  freeSummaries: number;
  offline: boolean;
  onSummarize: () => void;
}) {
  const study = useStudyAccess();
  const viewTransitions = useViewTransitions();
  // 1024–1279 px: words only, so the class name keeps its room.
  const action =
    "gap-1.5 max-lg:h-11 max-lg:flex-1 max-sm:px-2 max-[23rem]:[&>svg]:hidden lg:max-xl:[&>svg]:hidden";

  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:grid lg:min-h-11 lg:grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)]"
      style={classTransitionStyle(classId)}
      data-class-morph="header"
      data-testid="class-header"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 max-sm:basis-full">
        <Button
          asChild
          variant="ghost"
          size="icon"
          className="-ml-2 h-9 w-9 shrink-0 text-muted-foreground max-lg:h-10 max-lg:w-10"
          title="Back to dashboard"
        >
          <Link
            to="/dashboard"
            viewTransition={viewTransitions}
            preload="intent"
            aria-label="Back to dashboard"
          >
            <ArrowLeft />
          </Link>
        </Button>
        <div className="min-w-0 max-sm:flex-1">
          <h1
            className="line-clamp-2 break-words text-xl leading-6 sm:line-clamp-none sm:truncate sm:text-2xl sm:leading-7"
            title={klass?.subject}
          >
            {klass?.subject ?? "Class"}
          </h1>
          {klass ? <ClassDetails klass={klass} /> : <p className="h-4" />}
        </div>
        {klass && (
          <ClassOptionsMenu
            classId={klass.id}
            code={klass.code}
            subject={klass.subject}
            term={klass.term}
          />
        )}
      </div>
      {klass && (
        <div
          className="flex min-w-0 justify-center max-sm:basis-full"
          data-testid="class-header-timer"
          data-tour="class-timer"
        >
          <ClassTimer classId={klass.id} subject={klass.subject} />
        </div>
      )}
      <div className="flex shrink-0 items-center gap-2 max-lg:basis-full max-[23rem]:flex-wrap lg:col-start-3 lg:justify-end">
        {klass && (study.open || study.likely) && (
          <Button
            asChild
            variant="outline"
            size="sm"
            className={cn(action, study.likely && "invisible")}
          >
            <Link to="/study/$classId" params={{ classId: klass.id }} data-testid="class-study">
              <Layers /> Study
            </Link>
          </Button>
        )}
        {klass && (
          <AskTutorButton
            subject={{ classId: klass.id, subject: klass.subject, code: klass.code }}
            className={action}
          />
        )}
        <Button
          size="sm"
          className={cn(action, "max-lg:flex-[1.4]")}
          onClick={onSummarize}
          disabled={summarizing}
          title={
            offline
              ? "Needs internet — your request is queued and the summary is made when you're back online"
              : summariesLeft === null
                ? undefined
                : `${summariesLeft} of ${freeSummaries} free AI summaries left this week`
          }
          data-testid="summarize-button"
          data-tour="summarize"
        >
          <Sparkles className="max-sm:hidden" />
          {summarizing ? (
            "Summarizing…"
          ) : (
            <span>
              Summarize<span className="max-sm:sr-only"> my notes</span>
            </span>
          )}
          {offline && !summarizing && (
            <span
              className="rounded-full bg-white/20 px-1.5 text-[0.7rem]"
              data-testid="needs-internet"
            >
              Needs internet
            </span>
          )}
          {!offline && summariesLeft !== null && !summarizing && (
            <span
              className="rounded-full bg-white/20 px-1.5 text-[0.7rem] tabular-nums"
              data-testid="summaries-left"
            >
              {summariesLeft === 0 ? "Pro" : `${summariesLeft} left`}
            </span>
          )}
        </Button>
      </div>
    </div>
  );
}

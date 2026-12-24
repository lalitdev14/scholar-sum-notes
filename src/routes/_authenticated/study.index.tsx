import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { BookOpen, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AiCardsLeft } from "@/components/study/AiCardsLeft";
import { StudyGate, StudyMessage, StudyPage, studyBlocker } from "@/components/study/StudyPage";
import { useStudyCards, useToday } from "@/hooks/useStudyCards";
import { boldBlock, boldPrimary, headingFont } from "@/lib/bold-theme";
import { dashboardClassesQueryOptions, myEnrollmentsQueryOptions } from "@/lib/class-queries";
import { purgeDeletedCards } from "@/lib/study-cards";
import { daysUntilDue, dueLabel, isDue } from "@/lib/study-schedule";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/study/")({
  staticData: { sitemap: false },
  head: () => ({ meta: [{ title: "Study — LectureLoop" }] }),
  component: () => (
    <StudyGate>
      <StudyHome />
    </StudyGate>
  ),
});

function StudyHome() {
  const today = useToday();
  const study = useStudyCards();
  const { data: enrolled } = useQuery(myEnrollmentsQueryOptions());
  const { data: classes } = useQuery({
    ...dashboardClassesQueryOptions(enrolled ?? []),
    enabled: enrolled !== undefined,
  });

  useEffect(() => {
    if (study.ready) void purgeDeletedCards();
  }, [study.ready]);

  const rows = (classes ?? [])
    .map((klass) => {
      const cards = study.cards.filter((c) => c.class_id === klass.id);
      const due = cards.filter((c) => isDue(c, today)).length;
      const next = cards.length ? Math.min(...cards.map((c) => daysUntilDue(c, today))) : null;
      return { klass, total: cards.length, due, next };
    })
    .sort((a, b) => b.due - a.due || a.klass.subject.localeCompare(b.klass.subject));
  const due = rows.reduce((n, r) => n + r.due, 0);

  return (
    <StudyPage>
      <h1
        className="text-[2.5rem] font-bold leading-[1.08] tracking-[-0.015em] text-bold-ink sm:text-[3.25rem]"
        style={headingFont}
      >
        Study
      </h1>
      <p className="mt-4 max-w-2xl text-[0.95rem] text-bold-text" data-testid="study-intro">
        {due > 0 ? (
          <>
            <span className="font-semibold text-bold-ink">
              {due} {due === 1 ? "card" : "cards"} due today.
            </span>{" "}
            A few minutes now keeps them in your head.
          </>
        ) : (
          "Flashcards from your own notes, shown again just before you'd forget them."
        )}
      </p>
      <AiCardsLeft className="mt-3" />

      <section className="mt-10" aria-label="Your classes">
        {studyBlocker(study) ??
          (classes?.length === 0 ? (
            <StudyMessage
              icon={BookOpen}
              title="No classes yet"
              testId="study-no-classes"
              actions={
                <Button asChild className={cn("h-11 px-6", boldPrimary)}>
                  <Link to="/dashboard">Go to your dashboard</Link>
                </Button>
              }
            >
              Enroll in a class and take some notes, then make flashcards from them here.
            </StudyMessage>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {rows.map(({ klass, total, due, next }, i) => (
                <li
                  key={klass.id}
                  className={cn(
                    boldBlock,
                    "motion-rise relative flex min-w-0 flex-col p-5 transition-shadow hover:shadow-[0_24px_50px_-28px_rgba(13,13,18,0.45)] has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-[#6d4aff] sm:p-6",
                  )}
                  style={{ "--i": i } as React.CSSProperties}
                  data-testid="study-class"
                >
                  <h2
                    className="line-clamp-2 text-2xl font-bold tracking-tight text-bold-ink"
                    style={headingFont}
                  >
                    {/* The link covers the whole block; "Study now" sits above it. */}
                    <Link
                      to="/study/$classId"
                      params={{ classId: klass.id }}
                      className="outline-none after:absolute after:inset-0 after:rounded-[1.25rem]"
                    >
                      {klass.subject}
                    </Link>
                  </h2>
                  <p className="mt-1 truncate text-sm text-bold-subtle">{klass.code}</p>
                  <div className="mt-auto flex min-h-10 items-end justify-between gap-3 pt-6">
                    <p className="text-sm text-bold-text">
                      {total === 0 ? (
                        "No cards yet"
                      ) : (
                        <>
                          <span
                            className={cn("font-semibold", due > 0 && "text-bold-violet-text")}
                            data-testid="study-due"
                          >
                            {due} due
                          </span>
                          <span className="mx-1.5 opacity-50">·</span>
                          <span data-testid="study-total">
                            {total} {total === 1 ? "card" : "cards"}
                          </span>
                        </>
                      )}
                    </p>
                    {due > 0 ? (
                      <Button
                        asChild
                        className={cn("relative z-10 h-11 px-5 sm:h-10", boldPrimary)}
                        data-testid="study-now"
                      >
                        <Link
                          to="/study/$classId"
                          params={{ classId: klass.id }}
                          search={{ view: "review" }}
                          aria-label={`Study now: ${klass.subject}, ${due} due`}
                        >
                          <Play className="h-4 w-4" aria-hidden="true" /> Study now
                        </Link>
                      </Button>
                    ) : (
                      <span className="text-sm font-semibold text-bold-violet-text">
                        {next === null ? "Make cards" : `Next ${dueLabel(next)}`}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ))}
      </section>
    </StudyPage>
  );
}

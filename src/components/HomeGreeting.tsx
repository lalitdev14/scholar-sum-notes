import { useEffect, useState } from "react";
import { useNow } from "@/hooks/use-now";
import { useScheduledClasses } from "@/hooks/use-scheduled-classes";
import { classPhase, isoToday } from "@/lib/academic-calendar";
import { greetingLines, homeGreeting, pickLine, type GreetingFacts } from "@/lib/greetings";
import { lecturesToday, NYU_TIME_ZONE } from "@/lib/next-lecture";

type HomeClass = { id: string; subject: string; code: string; addedAt: string };

const LAST_LINE_KEY = "lectureloop:greeting-line";

/** "Good morning", changing by itself when the part of the day does. */
export function Greeting() {
  return homeGreeting((useNow() ?? new Date()).getHours());
}

/**
 * One line under the greeting about the student's own classes today or a course they take: a
 * random one on each visit, never the same twice in a row.
 */
export function GreetingLine({
  classes,
}: {
  /** Undefined while loading. */
  classes: HomeClass[] | undefined;
}) {
  const now = useNow();
  const { items, calendar, completions, settled } = useScheduledClasses(classes ?? []);
  const [random] = useState(() => [Math.random(), Math.random()] as const);
  const [lastId] = useState(() => {
    try {
      return localStorage.getItem(LAST_LINE_KEY);
    } catch {
      return null;
    }
  });
  function factsFor(now: Date, classes: HomeClass[]): GreetingFacts {
    const today = isoToday(now, NYU_TIME_ZONE);
    const byClass = new Map(items.map((i) => [i.classId, i]));
    return {
      now,
      hour: now.getHours(),
      classes: classes.map((c) => {
        const item = byClass.get(c.id);
        // Without saved times, the term the class was added in decides.
        const dates = item ?? {
          startDate: null,
          endDate: null,
          savedAt: c.addedAt,
          completedOn: completions?.[c.id] ?? null,
        };
        return {
          id: c.id,
          subject: c.subject,
          scheduled: !!item?.meetings.length,
          ...classPhase(calendar, dates, today),
        };
      }),
      today: lecturesToday(items, now, calendar),
      dayOff: calendar?.noClass.get(today) ?? null,
      nextTerm: calendar?.terms.find((t) => t.start > today) ?? null,
    };
  }
  const line =
    now && classes && settled
      ? pickLine(greetingLines(factsFor(now, classes)), random, lastId)
      : null;
  const id = line?.id;
  useEffect(() => {
    if (!id) return;
    try {
      localStorage.setItem(LAST_LINE_KEY, id);
    } catch {
      // Private mode: the same line can come twice.
    }
  }, [id]);

  return (
    // Keeps its line of room while loading, so the card below doesn't jump.
    <p className="mt-4 min-h-6 text-base text-home-body" data-testid="greeting-line">
      {line && (
        <span className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500">
          {line.text}
        </span>
      )}
    </p>
  );
}

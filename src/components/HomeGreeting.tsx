import { useEffect, useState } from "react";
import { useNow } from "@/hooks/use-now";
import { useScheduledClasses } from "@/hooks/use-scheduled-classes";
import { greetingLines, homeGreeting, pickLine } from "@/lib/greetings";
import { findNextLecture, lecturesToday } from "@/lib/next-lecture";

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
  classes: { id: string; subject: string; code: string }[] | undefined;
}) {
  const now = useNow();
  const { items, calendar, settled } = useScheduledClasses(classes ?? []);
  const [random] = useState(() => [Math.random(), Math.random()] as const);
  const [lastId] = useState(() => {
    try {
      return localStorage.getItem(LAST_LINE_KEY);
    } catch {
      return null;
    }
  });
  const line =
    now && classes && settled
      ? pickLine(
          greetingLines({
            now,
            hour: now.getHours(),
            classes,
            today: lecturesToday(items, now, calendar),
            allScheduled: items.length === classes.length,
            semesterOver:
              items.length > 0 &&
              items.length === classes.length &&
              !findNextLecture(items, now, undefined, calendar),
          }),
          random,
          lastId,
        )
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

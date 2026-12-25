import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ACADEMIC_CALENDAR_KEY,
  useAcademicCalendar,
  useMyCompletions,
} from "@/lib/academic-calendar-client";
import { albertLabel, isAlbertSection } from "@/lib/albert-import";
import { useMySections } from "@/lib/class-sections";
import { isManualSection, manualLabel } from "@/lib/manual-schedule";
import type { ScheduledClass } from "@/lib/next-lecture";

/** The student's classes that have saved times, with what decides when they meet. */
export function useScheduledClasses(classes: { id: string; subject: string; code: string }[]) {
  const { data: saved, isPending, isError, isLoading } = useMySections();
  const calendar = useAcademicCalendar();
  const { data: completions, isLoading: completionsLoading } = useMyCompletions();
  const calendarState = useQueryClient().getQueryState(ACADEMIC_CALENDAR_KEY);
  // Not while offline: then nothing more is coming.
  const calendarLoading =
    calendarState?.status === "pending" && calendarState.fetchStatus === "fetching";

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

  return {
    items,
    calendar,
    completions,
    isPending,
    isError,
    /** The times, holidays and "class done" dates are all in (or can't be read). */
    settled: !isLoading && !completionsLoading && !calendarLoading,
  };
}

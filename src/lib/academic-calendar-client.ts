/**
 * Browser side of the university academic calendar and the student's "class done" dates
 * (REQ-2026-12-22-university-academic-calendar). Calendar events are public to signed-in users
 * (RLS: read only); completions are the student's own rows. Both are cached with React Query
 * (and kept for offline use by the offline engine, see offline/persist.ts).
 */

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  buildAcademicCalendar,
  eventFromRow,
  type AcademicCalendar,
  type CalendarEvent,
} from "@/lib/academic-calendar";

export const ACADEMIC_CALENDAR_KEY = ["academic-calendar"] as const;
export const CLASS_COMPLETION_KEY = ["class-completion"] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/**
 * Calendar events of the student's university. LectureLoop is NYU-only, so a profile without a
 * university uses NYU's calendar (by its email domain).
 */
export async function loadMyCalendarEvents(): Promise<CalendarEvent[]> {
  const userId = await currentUserId();
  if (!userId) return [];
  const { data: profile } = await supabase
    .from("profiles")
    .select("university_id")
    .eq("id", userId)
    .maybeSingle();
  let universityId = profile?.university_id ?? null;
  if (!universityId) {
    const { data: nyu } = await supabase
      .from("universities")
      .select("id")
      .eq("email_domain", "nyu.edu")
      .maybeSingle();
    universityId = nyu?.id ?? null;
  }
  if (!universityId) return [];
  const { data, error } = await supabase
    .from("university_calendar_events")
    .select("id, term, kind, start_date, end_date, follows_weekday, label")
    .eq("university_id", universityId)
    .order("start_date");
  if (error) throw error;
  return (data ?? []).flatMap((r) => {
    const e = eventFromRow(r);
    return e ? [e] : [];
  });
}

/**
 * The student's university calendar, refreshed daily. While it loads (or if it can't be read)
 * the calendar is null and only the sections' own dates apply.
 */
export function useAcademicCalendar(enabled = true): AcademicCalendar | null {
  const { data } = useQuery({
    queryKey: ACADEMIC_CALENDAR_KEY,
    enabled,
    staleTime: DAY_MS,
    refetchInterval: DAY_MS,
    retry: 1,
    queryFn: loadMyCalendarEvents,
  });
  return useMemo(() => (data ? buildAcademicCalendar(data) : null), [data]);
}

/** The student's "class done" dates: class id → "YYYY-MM-DD". */
export async function loadMyCompletions(): Promise<Record<string, string>> {
  const userId = await currentUserId();
  if (!userId) return {};
  const { data, error } = await supabase
    .from("class_completion")
    .select("class_id, completed_on")
    .eq("user_id", userId);
  if (error) throw error;
  const out: Record<string, string> = {};
  for (const r of data ?? []) out[r.class_id] = r.completed_on;
  return out;
}

export function useMyCompletions(enabled = true) {
  return useQuery({
    queryKey: CLASS_COMPLETION_KEY,
    enabled,
    staleTime: 60 * 1000,
    retry: 1,
    queryFn: loadMyCompletions,
  });
}

/** Marks a class done for the student from `completedOn` ("YYYY-MM-DD"). */
export async function markClassDone(classId: string, completedOn: string): Promise<void> {
  const userId = await currentUserId();
  if (!userId) throw new Error("Not signed in");
  const { error } = await supabase
    .from("class_completion")
    .upsert(
      { user_id: userId, class_id: classId, completed_on: completedOn },
      { onConflict: "user_id,class_id" },
    );
  if (error) throw error;
}

/** Undoes "class done": the class counts down and reminds again. */
export async function undoClassDone(classId: string): Promise<void> {
  const userId = await currentUserId();
  if (!userId) throw new Error("Not signed in");
  const { error } = await supabase
    .from("class_completion")
    .delete()
    .eq("user_id", userId)
    .eq("class_id", classId);
  if (error) throw error;
}

/**
 * Mark done / undo, updating the cached dates right away (so the countdown and timer change at
 * once) and re-reading them afterwards.
 */
export function useClassCompletionMutations() {
  const queryClient = useQueryClient();
  const set = (classId: string, completedOn: string | null) =>
    queryClient.setQueryData<Record<string, string>>(CLASS_COMPLETION_KEY, (old) => {
      const next = { ...(old ?? {}) };
      if (completedOn) next[classId] = completedOn;
      else delete next[classId];
      return next;
    });
  const settle = () => void queryClient.invalidateQueries({ queryKey: CLASS_COMPLETION_KEY });

  const mark = useMutation({
    mutationFn: (v: { classId: string; completedOn: string }) =>
      markClassDone(v.classId, v.completedOn),
    onMutate: (v) => {
      const prev = queryClient.getQueryData<Record<string, string>>(CLASS_COMPLETION_KEY);
      set(v.classId, v.completedOn);
      return { prev };
    },
    onError: (_e, _v, ctx) => queryClient.setQueryData(CLASS_COMPLETION_KEY, ctx?.prev),
    onSettled: settle,
  });
  const undo = useMutation({
    mutationFn: (v: { classId: string }) => undoClassDone(v.classId),
    onMutate: (v) => {
      const prev = queryClient.getQueryData<Record<string, string>>(CLASS_COMPLETION_KEY);
      set(v.classId, null);
      return { prev };
    },
    onError: (_e, _v, ctx) => queryClient.setQueryData(CLASS_COMPLETION_KEY, ctx?.prev),
    onSettled: settle,
  });
  return { mark, undo };
}

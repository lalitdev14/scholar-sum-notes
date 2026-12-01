/**
 * The NYU section each student picked for their classes (table `class_sections`, own rows
 * only). Browser-side helpers around the Supabase client.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { asMeetings, type Meeting } from "@/lib/meeting-times";
import type { NyuSection } from "@/lib/nyu-courses.functions";
import { syncGoogleClass } from "@/lib/google-calendar.functions";

export type SavedSection = {
  classId: string;
  term: string;
  sectionNo: string;
  scheduleType: string;
  meets: string;
  meetings: Meeting[];
  startDate: string | null;
  endDate: string | null;
  /** "YYYY-MM-DD" dates without class (from an Albert class calendar import). */
  skipDates: string[];
};

/** A section to save, optionally with dates without class (an Albert import). */
export type SectionToSave = NyuSection & { skipDates?: string[] };

/** React Query key of the signed-in student's saved sections. */
export const CLASS_SECTIONS_KEY = ["class-sections"] as const;
/** React Query key of the Google Calendar status + events (GoogleCalendarCard). */
export const GOOGLE_CALENDAR_KEY = ["google-calendar"] as const;

/**
 * Outcome of updating Google Calendar after a class change: "failed" means the class was saved
 * but Google wasn't updated (the server retries it automatically).
 */
export type GoogleSyncOutcome = "ok" | "failed" | "not_connected";

/** Warning shown when a class change saved but Google Calendar couldn't be updated. */
export const GOOGLE_SYNC_WARNING = "Couldn't update Google Calendar — we'll retry";

/**
 * Brings the class's event in the student's "LectureLoop classes" Google calendar in line with
 * its saved times (create / update / delete). Does nothing when Google Calendar isn't
 * connected. Never throws: saving or removing a class must not fail because of Google.
 */
export async function syncClassToGoogle(classId: string): Promise<GoogleSyncOutcome> {
  try {
    const r = await syncGoogleClass({ data: { classId } });
    if (!r.ok) {
      console.warn("[sections] Google Calendar sync failed");
      return "failed";
    }
    return r.result === "not_connected" ? "not_connected" : "ok";
  } catch (err) {
    console.warn("[sections] Google Calendar sync failed", err);
    return "failed";
  }
}

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/** The student's saved sections, keyed by class id. */
export async function loadMySections(): Promise<Map<string, SavedSection>> {
  const userId = await currentUserId();
  const out = new Map<string, SavedSection>();
  if (!userId) return out;
  const { data, error } = await supabase
    .from("class_sections")
    .select(
      "class_id, term, section_no, schedule_type, meets, meetings, start_date, end_date, skip_dates",
    )
    .eq("user_id", userId);
  if (error) throw error;
  for (const r of data ?? []) {
    out.set(r.class_id, {
      classId: r.class_id,
      term: r.term,
      sectionNo: r.section_no,
      scheduleType: r.schedule_type,
      meets: r.meets,
      meetings: asMeetings(r.meetings),
      startDate: r.start_date,
      endDate: r.end_date,
      skipDates: Array.isArray(r.skip_dates) ? r.skip_dates : [],
    });
  }
  return out;
}

export function useMySections(enabled = true) {
  return useQuery({
    queryKey: CLASS_SECTIONS_KEY,
    enabled,
    staleTime: 60 * 1000,
    retry: 1,
    queryFn: loadMySections,
  });
}

export function useRefreshSections() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: CLASS_SECTIONS_KEY });
    void queryClient.invalidateQueries({ queryKey: GOOGLE_CALENDAR_KEY });
  };
}

/**
 * Saves (or replaces) the student's section for a class, then syncs it to Google Calendar.
 * Replacing clears any skipped dates unless the new section has its own (an Albert import).
 * Throws only if saving fails; returns whether Google was updated.
 */
export async function saveSection(
  classId: string,
  section: SectionToSave,
): Promise<GoogleSyncOutcome> {
  const userId = await currentUserId();
  if (!userId) throw new Error("Not signed in");
  const { error } = await supabase.from("class_sections").upsert(
    {
      user_id: userId,
      class_id: classId,
      term: section.term,
      section_no: section.no,
      schedule_type: section.type,
      meets: section.meets,
      meetings: section.meetings as unknown as Json,
      start_date: section.startDate,
      end_date: section.endDate,
      skip_dates: section.skipDates ?? [],
    },
    { onConflict: "user_id,class_id" },
  );
  if (error) throw error;
  return syncClassToGoogle(classId);
}

/**
 * Forgets the student's section for a class, and removes its Google Calendar event (also after
 * the class was removed). Never throws: removing a class must not fail because of this (the
 * database also removes the section when the enrollment is deleted).
 */
export async function deleteSection(classId: string, userId?: string): Promise<GoogleSyncOutcome> {
  try {
    const uid = userId ?? (await currentUserId());
    if (!uid) return "not_connected";
    const { error } = await supabase
      .from("class_sections")
      .delete()
      .eq("user_id", uid)
      .eq("class_id", classId);
    if (error) console.warn("[sections] could not delete saved section", error);
  } catch (err) {
    console.warn("[sections] could not delete saved section", err);
  }
  return syncClassToGoogle(classId);
}

/**
 * Saves sections picked for courses just added in the subjects form, finding each class by
 * its code among the student's enrollments. Returns how many could not be saved, and how many
 * saved but couldn't be updated in Google Calendar.
 */
export async function savePendingSections(
  userId: string,
  pending: { code: string; section: NyuSection }[],
): Promise<{ failed: number; googleFailed: number }> {
  if (!pending.length) return { failed: 0, googleFailed: 0 };
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  let failed = 0;
  let googleFailed = 0;
  try {
    const { data: enrollments, error } = await supabase
      .from("enrollments")
      .select("class_id")
      .eq("user_id", userId);
    if (error) throw error;
    const ids = (enrollments ?? []).map((e) => e.class_id);
    const { data: classes, error: classesError } = ids.length
      ? await supabase.from("classes").select("id, code").in("id", ids).is("deleted_at", null)
      : { data: [], error: null };
    if (classesError) throw classesError;
    for (const p of pending) {
      const klass = (classes ?? []).find((c) => norm(c.code) === norm(p.code));
      if (!klass) {
        failed++;
        continue;
      }
      try {
        if ((await saveSection(klass.id, p.section)) === "failed") googleFailed++;
      } catch (err) {
        console.error("[sections] could not save", p.code, err);
        failed++;
      }
    }
  } catch (err) {
    console.error("[sections] could not save sections", err);
    return { failed: pending.length, googleFailed };
  }
  return { failed, googleFailed };
}

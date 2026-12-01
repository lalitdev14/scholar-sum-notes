/**
 * Enrolling the student in the LectureLoop class for an NYU course (creating the class when
 * nobody has added it yet). Used by "Your subjects this semester" and the Albert import.
 */

import { supabase } from "@/integrations/supabase/client";
import type { NyuCourse } from "@/lib/nyu-courses.functions";

export type EnrollOutcome = "added" | "enrolled" | "already" | "failed";

/** Enrolls the student in the class for an NYU course, creating it if needed. */
export async function addCourseWithId(
  course: NyuCourse,
  termLabel: string,
  userId: string,
  universityId: string | null,
): Promise<{ outcome: EnrollOutcome; classId: string | null }> {
  const findByCode = async () => {
    const { data, error } = await supabase
      .from("classes")
      .select("id")
      .eq("code", course.code)
      .is("deleted_at", null)
      .limit(1);
    if (error) throw error;
    return data?.[0]?.id ?? null;
  };
  const enroll = async (classId: string): Promise<boolean> => {
    const { error } = await supabase
      .from("enrollments")
      .insert({ user_id: userId, class_id: classId });
    if (error?.code === "23505") return false; // already enrolled
    if (error) throw error;
    return true;
  };

  let classId = await findByCode();
  if (classId) return { outcome: (await enroll(classId)) ? "enrolled" : "already", classId };

  const { data: created, error } = await supabase
    .from("classes")
    .insert({
      subject: course.title,
      code: course.code,
      term: termLabel,
      professor: course.instructor || "TBA",
      created_by: userId,
      university_id: universityId,
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    // Someone added the same code a moment ago: use theirs.
    classId = await findByCode();
    if (!classId) return { outcome: "failed", classId: null };
    return { outcome: (await enroll(classId)) ? "enrolled" : "already", classId };
  }
  if (error || !created) throw error ?? new Error("Class not created");
  await enroll(created.id);
  return { outcome: "added", classId: created.id };
}

/** Same as addCourseWithId, returning only the outcome. */
export async function addCourse(
  course: NyuCourse,
  termLabel: string,
  userId: string,
  universityId: string | null,
): Promise<EnrollOutcome> {
  return (await addCourseWithId(course, termLabel, userId, universityId)).outcome;
}

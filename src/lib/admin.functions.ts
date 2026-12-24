import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { noteToPlainText } from "@/lib/note-format";
import { slideStorageFiles } from "@/lib/slide-copy-path";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { GateOptions } from "@/lib/admin-security";
import {
  EMPTY_TUTOR_CLASS_SETTINGS,
  EMPTY_TUTOR_GLOBAL_SETTINGS,
  TUTOR_MIGRATION_NOTICE,
  TutorClassSettingsInput,
  TutorGlobalSettingsInput,
  TutorPreviewRequestSchema,
  auditDiff,
  classSettingsFromRow,
  globalSettingsToRow,
  normalizeGlobalSettings,
  resolveTutorConfigFrom,
  type TutorClassSettings,
} from "@/lib/tutor-settings";
import { PLANS, type PaidPlan, type PlanTier } from "@/lib/plan-constants";
import {
  PLUS_MIGRATION_FILE,
  STUDY_MIGRATION_FILE,
  TRIAL_MIGRATION_FILE,
  isMissingTableError,
  migrationFileFor,
} from "@/lib/missing-migration";
import {
  STUDY_MIGRATION_NOTICE,
  StudySettingsInput,
  normalizeStudySettings,
  studySettingsToRow,
} from "@/lib/study-settings";

/**
 * Every admin server function goes through one gate (src/lib/admin-gate.server.ts): an admin
 * role, a session within 12 hours of sign-in at the level the two-factor switch asks for (aal2
 * when admin_security_settings.require_mfa is on, aal1 when off), and for sensitive actions a
 * fresh TOTP code (on) or password (off) from the last 10 minutes (`{ stepUp: true }`). Loaded inside handlers so the
 * server-only module never reaches the browser bundle.
 */
async function adminScope(context: unknown, options: GateOptions = {}) {
  const gate = await import("@/lib/admin-gate.server");
  return gate.adminScope(context as never, options);
}

const SENSITIVE: GateOptions = { stepUp: true };

function assertSuper(scope: { isSuper: boolean }) {
  if (!scope.isSuper) throw new Error("Only the super admin can do this.");
}

export const getAdminOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin, universityId, memberIds } = await adminScope(context);
    const members = await memberIds();

    let classQuery = supabaseAdmin
      .from("classes")
      .select("id, subject, professor, code, term, created_at, university_id, created_by")
      .is("deleted_at", null)
      .order("subject");
    // University admins manage their university's classes plus unassigned ones
    // (classes students add without a university are visible to everyone).
    if (universityId)
      classQuery = classQuery.or(`university_id.eq.${universityId},university_id.is.null`);

    let profileQuery = supabaseAdmin.from("profiles").select("id, full_name, university_id");
    if (universityId) profileQuery = profileQuery.eq("university_id", universityId);

    const [
      classesRes,
      notesRes,
      profilesRes,
      universityRes,
      feedbackRes,
      enrollRes,
      allNamesRes,
      adminRolesRes,
    ] = await Promise.all([
      classQuery,
      supabaseAdmin
        .from("notes")
        .select("id, class_id, user_id, content, updated_at")
        .order("updated_at", { ascending: false })
        .limit(500),
      profileQuery,
      universityId
        ? supabaseAdmin.from("universities").select("id, name").eq("id", universityId).maybeSingle()
        : Promise.resolve({ data: null, error: null } as never),
      supabaseAdmin.from("feedback").select("user_id"),
      supabaseAdmin.from("enrollments").select("class_id"),
      supabaseAdmin.from("profiles").select("id, full_name"),
      supabaseAdmin.from("user_roles").select("user_id").eq("role", "admin"),
    ]);

    if (classesRes.error) throw new Error(classesRes.error.message);
    if (notesRes.error) throw new Error(notesRes.error.message);
    if (profilesRes.error) throw new Error(profilesRes.error.message);

    const classIds = new Set((classesRes.data ?? []).map((c) => c.id));
    const names = new Map((profilesRes.data ?? []).map((p) => [p.id, p.full_name]));
    const notes = (notesRes.data ?? []).filter(
      (n) => classIds.has(n.class_id) && (!members || members.has(n.user_id)),
    );

    const allNames = new Map((allNamesRes.data ?? []).map((p) => [p.id, p.full_name]));
    const adminIds = new Set((adminRolesRes.data ?? []).map((r) => r.user_id));
    const enrolled = new Map<string, number>();
    for (const e of enrollRes.data ?? [])
      enrolled.set(e.class_id, (enrolled.get(e.class_id) ?? 0) + 1);

    const classes = (classesRes.data ?? []).map((c) => {
      const classNotes = notes.filter((n) => n.class_id === c.id);
      return {
        ...c,
        created_by_name: c.created_by ? allNames.get(c.created_by) || "Unknown user" : null,
        created_by_admin: c.created_by ? adminIds.has(c.created_by) : true,
        enrolled: enrolled.get(c.id) ?? 0,
        notes_count: classNotes.length,
        contributors: new Set(classNotes.map((n) => n.user_id)).size,
        last_note_at: classNotes[0]?.updated_at ?? null,
      };
    });

    const activity = notes.slice(0, 40).map((n) => ({
      id: n.id,
      class_id: n.class_id,
      author: names.get(n.user_id) ?? "Unknown student",
      updated_at: n.updated_at,
      excerpt: noteToPlainText(n.content).slice(0, 160),
      length: noteToPlainText(n.content).length,
    }));

    return {
      scope: {
        universityId,
        universityName: (universityRes as { data: { name: string } | null })?.data?.name ?? null,
      },
      stats: {
        classes: classes.length,
        notes: notes.length,
        students: profilesRes.data?.length ?? 0,
        contributors: new Set(notes.map((n) => n.user_id)).size,
        feedback: (feedbackRes.data ?? []).filter((f) => !members || members.has(f.user_id)).length,
      },
      classes,
      activity,
    };
  });

/**
 * Read-only "Tutor usage today" card (REQ-2026-12-22-tutor-token-cost-guard): today's tutor
 * tokens, active users, top 5 users and the site-wide budget left. University admins see
 * their own students' figures; the budget line is site-wide.
 */
export const getTutorUsageToday = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin, memberIds } = await adminScope(context);
    const members = await memberIds();
    const { tutorUsageToday } = await import("@/lib/tutor.server");
    return tutorUsageToday(supabaseAdmin, members);
  });

const SubjectRow = z.object({
  subject: z.string().min(1).max(200),
  code: z.string().min(1).max(50),
  professor: z.string().min(1).max(200),
  term: z.string().max(100).optional().default(""),
});

export const uploadSubjects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ rows: z.array(SubjectRow).min(1).max(500) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, universityId, audit } = await adminScope(context);

    let existingQuery = supabaseAdmin
      .from("classes")
      .select("code, university_id")
      .is("deleted_at", null);
    if (universityId) existingQuery = existingQuery.eq("university_id", universityId);
    const { data: existing, error: existingError } = await existingQuery;
    if (existingError) throw new Error(existingError.message);
    const seen = new Set((existing ?? []).map((c) => c.code.trim().toLowerCase()));

    const fresh = data.rows.filter((r) => {
      const key = r.code.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (fresh.length) {
      const { error } = await supabaseAdmin.from("classes").insert(
        fresh.map((r) => ({
          subject: r.subject.trim(),
          code: r.code.trim(),
          professor: r.professor.trim(),
          term: r.term?.trim() ?? "",
          created_by: context.userId,
          university_id: universityId,
        })),
      );
      if (error) throw new Error(error.message);
    }

    await audit("classes.import", `${fresh.length} classes`, {
      inserted: fresh.length,
      skipped: data.rows.length - fresh.length,
      codes: fresh.slice(0, 50).map((r) => r.code.trim()),
    });
    return { inserted: fresh.length, skipped: data.rows.length - fresh.length };
  });

/** University admins may manage their own university's classes and unassigned ones. */
function canManageClass(adminUniversityId: string | null, classUniversityId: string | null) {
  return !adminUniversityId || !classUniversityId || classUniversityId === adminUniversityId;
}

const ClassIds = z.object({ classIds: z.array(z.string().uuid()).min(1).max(200) });

/** Loads classes the admin may manage; `deleted` selects active or Recently deleted ones. */
async function manageableClasses(
  scope: Awaited<ReturnType<typeof adminScope>>,
  ids: string[],
  deleted: boolean,
) {
  let query = scope.supabaseAdmin
    .from("classes")
    .select("id, university_id, code, subject")
    .in("id", ids);
  query = deleted ? query.not("deleted_at", "is", null) : query.is("deleted_at", null);
  const { data: targets, error } = await query;
  if (error) throw new Error(error.message);
  if ((targets ?? []).length !== ids.length)
    throw new Error("One or more classes have changed. Refresh and try again.");
  if ((targets ?? []).some((t) => !canManageClass(scope.universityId, t.university_id))) {
    throw new Error("One or more classes belong to another university.");
  }
  return targets ?? [];
}

/**
 * "Deletes" classes by moving them to Recently deleted: hidden from students, but notes,
 * slides, transcripts and enrollments are kept so an admin can restore them.
 */
export const deleteClasses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ClassIds.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const ids = [...new Set(data.classIds)];
    const targets = await manageableClasses(scope, ids, false);
    const { error } = await scope.supabaseAdmin
      .from("classes")
      .update({ deleted_at: new Date().toISOString(), deleted_by: context.userId })
      .in("id", ids);
    if (error) throw new Error(error.message);
    await scope.audit("classes.trash", `${ids.length} classes`, {
      classes: targets.map((t) => `${t.code} ${t.subject}`),
    });
    return { deleted: ids.length };
  });

/** Single-class version of deleteClasses (moves the class to Recently deleted). */
export const deleteClass = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ classId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context);
    const [target] = await manageableClasses(scope, [data.classId], false);
    const { error } = await scope.supabaseAdmin
      .from("classes")
      .update({ deleted_at: new Date().toISOString(), deleted_by: context.userId })
      .eq("id", data.classId);
    if (error) throw new Error(error.message);
    await scope.audit("classes.trash", `${target!.code} ${target!.subject}`);
    return { ok: true };
  });

/** Classes in Recently deleted, with what restoring them would bring back. */
export const getDeletedClasses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin, universityId } = await adminScope(context);
    let query = supabaseAdmin
      .from("classes")
      .select("id, subject, code, professor, term, university_id, deleted_at, deleted_by")
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false });
    if (universityId) query = query.or(`university_id.eq.${universityId},university_id.is.null`);
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);
    const ids = (rows ?? []).map((r) => r.id);
    if (!ids.length) return [];

    const [enrollRes, notesRes, slidesRes, namesRes] = await Promise.all([
      supabaseAdmin.from("enrollments").select("class_id").in("class_id", ids),
      supabaseAdmin.from("notes").select("class_id").in("class_id", ids),
      supabaseAdmin.from("lecture_slides").select("class_id").in("class_id", ids),
      supabaseAdmin
        .from("profiles")
        .select("id, full_name")
        .in(
          "id",
          (rows ?? []).map((r) => r.deleted_by).filter((x): x is string => Boolean(x)),
        ),
    ]);
    const count = (list: { class_id: string }[] | null, id: string) =>
      (list ?? []).filter((x) => x.class_id === id).length;
    const names = new Map((namesRes.data ?? []).map((p) => [p.id, p.full_name]));

    // A class can't be restored while an active class uses the same code.
    const { data: active } = await supabaseAdmin
      .from("classes")
      .select("code")
      .is("deleted_at", null)
      .in(
        "code",
        (rows ?? []).map((r) => r.code),
      );
    const taken = new Set((active ?? []).map((a) => a.code));

    return (rows ?? []).map((r) => ({
      id: r.id,
      subject: r.subject,
      code: r.code,
      professor: r.professor,
      term: r.term,
      deleted_at: r.deleted_at as string,
      deleted_by_name: r.deleted_by ? (names.get(r.deleted_by) ?? "an admin") : "an admin",
      enrolled: count(enrollRes.data, r.id),
      notes: count(notesRes.data, r.id),
      slides: count(slidesRes.data, r.id),
      code_taken: taken.has(r.code),
    }));
  });

/** Brings classes back from Recently deleted, exactly as they were, for every student. */
export const restoreClasses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ClassIds.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context);
    const ids = [...new Set(data.classIds)];
    const targets = await manageableClasses(scope, ids, true);

    const { data: clash, error: clashError } = await scope.supabaseAdmin
      .from("classes")
      .select("code")
      .is("deleted_at", null)
      .in(
        "code",
        targets.map((t) => t.code),
      );
    if (clashError) throw new Error(clashError.message);
    if (clash && clash.length) {
      throw new Error(
        `Another active class already uses the code ${clash.map((c) => `"${c.code}"`).join(", ")}. Rename or delete it first.`,
      );
    }

    const { error } = await scope.supabaseAdmin
      .from("classes")
      .update({ deleted_at: null, deleted_by: null })
      .in("id", ids);
    if (error) throw new Error(error.message);
    await scope.audit("classes.restore", `${ids.length} classes`, {
      classes: targets.map((t) => `${t.code} ${t.subject}`),
    });
    return { restored: ids.length };
  });

/**
 * Permanently deletes classes from Recently deleted with everything in them: files in
 * storage, notes, then the class rows (which cascade to enrollments, slides, transcripts…).
 */
export const purgeClasses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ClassIds.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const { supabaseAdmin } = scope;
    const ids = [...new Set(data.classIds)];
    const targets = await manageableClasses(scope, ids, true);

    const [{ data: slides }, { data: pages }] = await Promise.all([
      supabaseAdmin.from("lecture_slides").select("file_path").in("class_id", ids),
      supabaseAdmin.from("handwriting_pages").select("image_path").in("class_id", ids),
    ]);
    const slidePaths = (slides ?? []).flatMap((x) => slideStorageFiles(x.file_path));
    const pagePaths = (pages ?? []).map((x) => x.image_path);
    for (let i = 0; i < slidePaths.length; i += 100) {
      await supabaseAdmin.storage.from("lecture-slides").remove(slidePaths.slice(i, i + 100));
    }
    for (let i = 0; i < pagePaths.length; i += 100) {
      await supabaseAdmin.storage.from("handwriting").remove(pagePaths.slice(i, i + 100));
    }
    // Saved lecture recordings live at lecture-audio/<user>/<class>/…
    const { data: audioOwners } = await supabaseAdmin
      .from("audio_transcripts")
      .select("user_id, class_id")
      .in("class_id", ids);
    const folders = [...new Set((audioOwners ?? []).map((r) => `${r.user_id}/${r.class_id}`))];
    for (const folder of folders) {
      const { data: files } = await supabaseAdmin.storage
        .from("lecture-audio")
        .list(folder, { limit: 1000 });
      if (files?.length)
        await supabaseAdmin.storage
          .from("lecture-audio")
          .remove(files.map((f: { name: string }) => `${folder}/${f.name}`));
    }

    const { error: notesError } = await supabaseAdmin.from("notes").delete().in("class_id", ids);
    if (notesError) throw new Error(notesError.message);
    const { error } = await supabaseAdmin.from("classes").delete().in("id", ids);
    if (error) throw new Error(error.message);
    await scope.audit("classes.purge", `${ids.length} classes`, {
      classes: targets.map((t) => `${t.code} ${t.subject}`),
      files: slidePaths.length + pagePaths.length,
    });
    return { deleted: ids.length, files: slidePaths.length + pagePaths.length };
  });

export const getUserDirectory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin, universityId, memberIds } = await adminScope(context);
    const members = await memberIds();

    const { data: usersRes, error: usersError } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (usersError) throw new Error(usersError.message);

    let profileQuery = supabaseAdmin.from("profiles").select("id, full_name, university_id");
    if (universityId) profileQuery = profileQuery.eq("university_id", universityId);

    const [profilesRes, rolesRes, notesRes, feedbackRes] = await Promise.all([
      profileQuery,
      supabaseAdmin.from("user_roles").select("user_id, role"),
      supabaseAdmin.from("notes").select("user_id, updated_at"),
      supabaseAdmin.from("feedback").select("user_id, created_at"),
    ]);

    const names = new Map((profilesRes.data ?? []).map((p) => [p.id, p.full_name]));
    const roles = new Map<string, string[]>();
    for (const r of rolesRes.data ?? []) {
      roles.set(r.user_id, [...(roles.get(r.user_id) ?? []), r.role as string]);
    }
    const notes = notesRes.data ?? [];
    const feedback = feedbackRes.data ?? [];

    return (usersRes.users ?? [])
      .filter((u) => !members || members.has(u.id))
      .map((u) => {
        const own = notes.filter((n) => n.user_id === u.id);
        const ownFeedback = feedback.filter((f) => f.user_id === u.id);
        const last = own
          .map((n) => n.updated_at)
          .sort()
          .at(-1);
        const lastFeedback = ownFeedback
          .map((f) => f.created_at)
          .sort()
          .at(-1);
        return {
          id: u.id,
          email: u.email ?? "",
          full_name: names.get(u.id) ?? "",
          provider: (u.app_metadata?.provider as string) ?? "email",
          email_confirmed: Boolean(u.email_confirmed_at),
          created_at: u.created_at,
          last_sign_in_at: u.last_sign_in_at ?? null,
          roles: roles.get(u.id) ?? [],
          notes_count: own.length,
          last_note_at: last ?? null,
          feedback_count: ownFeedback.length,
          last_feedback_at: lastFeedback ?? null,
        };
      });
  });

/**
 * Grants or removes a role through the database's admin_set_role function, called with the
 * admin's own token: it re-checks the assurance level and fresh code or password (by the
 * two-factor switch), the super-admin and university rules, and the user_roles trigger
 * writes the audit row in the same transaction.
 */
export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        role: z.enum(["admin", "student"]),
        grant: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    if (data.userId === context.userId && data.role === "admin" && !data.grant) {
      throw new Error("You cannot remove your own admin role.");
    }
    if (data.role === "admin") assertSuper(scope);
    if (data.userId !== context.userId) await scope.assertCanManageAccount(data.userId);
    const members = await scope.memberIds();
    if (members && !members.has(data.userId)) {
      throw new Error("This account belongs to another university.");
    }
    const { error } = await context.supabase.rpc("admin_set_role", {
      _target: data.userId,
      _role: data.role,
      _grant: data.grant,
      _ip_hash: scope.fingerprint.ipHash,
      _user_agent: scope.fingerprint.userAgent,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        password: z.string().min(8).max(72),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const { supabaseAdmin, memberIds } = scope;
    const members = await memberIds();
    if (members && !members.has(data.userId)) {
      throw new Error("This account belongs to another university.");
    }
    if (data.userId !== context.userId) await scope.assertCanManageAccount(data.userId);

    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
      password: data.password,
    });
    if (error) throw new Error(error.message);
    await scope.audit("account.password_reset", await scope.emailOf(data.userId));
    return { ok: true };
  });

const ClassEdit = z.object({
  classId: z.string().uuid(),
  subject: z.string().trim().min(1).max(200),
  code: z.string().trim().min(1).max(50),
  professor: z.string().trim().min(1).max(200),
  term: z.string().trim().max(100).default(""),
});

export const updateClass = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ClassEdit.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, universityId, audit } = await adminScope(context);

    const { data: target, error: targetError } = await supabaseAdmin
      .from("classes")
      .select("id, university_id, subject, code, professor, term")
      .eq("id", data.classId)
      .is("deleted_at", null)
      .maybeSingle();
    if (targetError) throw new Error(targetError.message);
    if (!target) throw new Error("Class not found.");
    if (!canManageClass(universityId, target.university_id)) {
      throw new Error("This class belongs to another university.");
    }

    // Class codes must stay unique (case-insensitive) within the same university.
    let dupQuery = supabaseAdmin
      .from("classes")
      .select("id")
      .ilike("code", data.code)
      .neq("id", data.classId)
      .is("deleted_at", null);
    dupQuery = target.university_id
      ? dupQuery.eq("university_id", target.university_id)
      : dupQuery.is("university_id", null);
    const { data: dup, error: dupError } = await dupQuery.limit(1);
    if (dupError) throw new Error(dupError.message);
    if (dup && dup.length) throw new Error(`Another class already uses the code "${data.code}".`);

    const { error } = await supabaseAdmin
      .from("classes")
      .update({
        subject: data.subject,
        code: data.code,
        professor: data.professor,
        term: data.term,
      })
      .eq("id", data.classId);
    if (error) throw new Error(error.message);
    await audit("class.update", `${data.code} ${data.subject}`, {
      before: {
        subject: target.subject,
        code: target.code,
        professor: target.professor,
        term: target.term,
      },
      after: { subject: data.subject, code: data.code, professor: data.professor, term: data.term },
    });
    return { ok: true };
  });

/** Removes every file under `<userId>/` in a storage bucket (files live at <userId>/<classId>/<file>). */
async function removeUserFiles(
  supabaseAdmin: Pick<SupabaseClient, "storage">,
  bucket: string,
  userId: string,
) {
  const paths: string[] = [];
  const walk = async (prefix: string, depth: number) => {
    const { data: items, error } = await supabaseAdmin.storage
      .from(bucket)
      .list(prefix, { limit: 1000 });
    if (error) throw new Error(`${bucket}: ${error.message}`);
    for (const item of items ?? []) {
      const path = `${prefix}/${item.name}`;
      if (item.id)
        paths.push(path); // a file
      else if (depth < 3) await walk(path, depth + 1); // a folder
    }
  };
  await walk(userId, 0);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await supabaseAdmin.storage.from(bucket).remove(paths.slice(i, i + 100));
    if (error) throw new Error(`${bucket}: ${error.message}`);
  }
  return paths.length;
}

export const deleteUserAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ userId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const { supabaseAdmin, memberIds } = scope;
    if (data.userId === context.userId) throw new Error("You cannot delete your own account.");
    await scope.assertCanManageAccount(data.userId);
    const members = await memberIds();
    if (members && !members.has(data.userId)) {
      throw new Error("This account belongs to another university.");
    }

    const { data: roles, error: rolesError } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin");
    if (rolesError) throw new Error(rolesError.message);
    const adminIds = new Set((roles ?? []).map((r) => r.user_id));
    if (adminIds.has(data.userId) && adminIds.size <= 1) {
      throw new Error("This is the last admin account and cannot be deleted.");
    }

    // Uploaded files first (storage is not covered by database cascades).
    const files =
      (await removeUserFiles(supabaseAdmin, "lecture-slides", data.userId)) +
      (await removeUserFiles(supabaseAdmin, "handwriting", data.userId)) +
      // Lecture recordings (skipped if audio storage was never set up).
      (await removeUserFiles(supabaseAdmin, "lecture-audio", data.userId).catch((e: Error) =>
        /not found/i.test(e.message) ? 0 : Promise.reject(e),
      ));

    // notes.user_id has no foreign key to auth.users, so delete notes explicitly.
    const { error: notesError } = await supabaseAdmin
      .from("notes")
      .delete()
      .eq("user_id", data.userId);
    if (notesError) throw new Error(notesError.message);

    // Clear reviewer references that would otherwise point at a deleted account.
    await supabaseAdmin
      .from("faculty_requests")
      .update({ reviewed_by: null })
      .eq("reviewed_by", data.userId);

    // Deleting the auth user cascades to profile, roles, enrollments, slides, bookmarks,
    // handwriting pages, transcripts, feedback, faculty requests and update reads.
    const email = await scope.emailOf(data.userId);
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error(error.message);
    await scope.audit("account.delete", email, { files });
    return { ok: true, files };
  });

/** Who may register: allowed NYU email domains and individually allowed emails (super admin only). */
export const getRegistrationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const scope = await adminScope(context);
    const [domains, emails] = await Promise.all([
      scope.supabaseAdmin
        .from("allowed_email_domains")
        .select("domain, created_at")
        .order("domain"),
      scope.supabaseAdmin
        .from("registration_allowlist")
        .select("email, note, created_at")
        .order("email"),
    ]);
    if (domains.error) throw new Error(domains.error.message);
    if (emails.error) throw new Error(emails.error.message);
    return { isSuper: scope.isSuper, domains: domains.data ?? [], emails: emails.data ?? [] };
  });

const RegistrationChange = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("domain"),
    action: z.enum(["add", "remove"]),
    value: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Enter a domain like nyu.edu"),
  }),
  z.object({
    kind: z.literal("email"),
    action: z.enum(["add", "remove"]),
    value: z.string().trim().toLowerCase().email(),
    note: z.string().trim().max(200).optional(),
  }),
]);

export const updateRegistrationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => RegistrationChange.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    assertSuper(scope);
    const db = scope.supabaseAdmin;
    if (data.kind === "domain") {
      if (data.action === "add") {
        const { data: nyu } = await db
          .from("universities")
          .select("id")
          .eq("email_domain", "nyu.edu")
          .maybeSingle();
        const { error } = await db
          .from("allowed_email_domains")
          .upsert({ domain: data.value, university_id: nyu?.id ?? null });
        if (error) throw new Error(error.message);
      } else {
        const { count } = await db
          .from("allowed_email_domains")
          .select("domain", { count: "exact", head: true });
        if ((count ?? 0) <= 1) throw new Error("Keep at least one allowed domain.");
        const { error } = await db.from("allowed_email_domains").delete().eq("domain", data.value);
        if (error) throw new Error(error.message);
      }
    } else if (data.action === "add") {
      const { error } = await db
        .from("registration_allowlist")
        .upsert({ email: data.value, note: data.note ?? "" });
      if (error) throw new Error(error.message);
    } else {
      const { error } = await db.from("registration_allowlist").delete().eq("email", data.value);
      if (error) throw new Error(error.message);
    }
    await scope.audit(`registration.${data.kind}.${data.action}`, data.value);
    return { ok: true };
  });

/** Trials listed by name in the portal; the count covers all of them. */
const TRIALS_SHOWN = 50;

/**
 * Pro plans (within the admin's university): open upgrade requests with the plan asked for, the
 * members an admin gave Pro or Pro Plus and, apart from them, the accounts on the new-account trial. `missingFile`: the SQL file that
 * still has to be run for all of it to work.
 */
export const getProPlans = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin, memberIds } = await adminScope(context);
    const members = await memberIds();
    const [{ data: requests, error: reqError }, { data: plans, error: planError }, trialRes, own] =
      await Promise.all([
        supabaseAdmin
          .from("pro_requests")
          // "*": the column with the plan asked for doesn't exist before the Pro Plus SQL file.
          .select("*")
          .eq("status", "pending")
          .order("created_at", { ascending: true })
          .limit(200),
        supabaseAdmin
          .from("user_plans")
          .select("*")
          .eq("plan", "pro")
          .order("updated_at", { ascending: false })
          .limit(500),
        supabaseAdmin.rpc("running_trials"),
        supabaseAdmin.rpc("plan_info", { _user_id: context.userId }),
      ]);
    const failed = reqError ?? planError ?? trialRes.error ?? own.error;
    const tier = (own.data as { tier?: unknown } | null)?.tier;
    const missingFile = failed ? migrationFileFor(failed) : tier ? null : PLUS_MIGRATION_FILE;
    if (failed && missingFile !== TRIAL_MIGRATION_FILE) {
      if (!missingFile) throw new Error(failed.message);
      return { requests: [], members: [], trials: null, missingFile };
    }
    const inScope = (id: string) => !members || members.has(id);
    const running = ((trialRes.data ?? []) as { user_id: string; ends_at: string }[]).filter((t) =>
      inScope(t.user_id),
    );
    const trials = running.slice(0, TRIALS_SHOWN);
    const ids = [
      ...new Set(
        [...(requests ?? []), ...(plans ?? []), ...trials].map((r) => r.user_id).filter(inScope),
      ),
    ];
    const { data: profiles } = ids.length
      ? await supabaseAdmin.from("profiles").select("id, full_name").in("id", ids)
      : { data: [] as { id: string; full_name: string | null }[] };
    const nameOf = new Map((profiles ?? []).map((p) => [p.id, p.full_name ?? ""]));
    const emails = new Map<string, string>();
    await Promise.all(
      ids.map(async (id) => {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(id);
        emails.set(id, u?.user?.email ?? "");
      }),
    );
    const person = (id: string) => ({ name: nameOf.get(id) ?? "", email: emails.get(id) ?? "" });
    return {
      requests: (requests ?? [])
        .filter((r) => inScope(r.user_id))
        .map((r) => ({
          id: r.id,
          userId: r.user_id,
          createdAt: r.created_at,
          plan: paidPlan(r.plan),
          ...person(r.user_id),
        })),
      members: (plans ?? [])
        .filter((r) => inScope(r.user_id))
        .map((r) => ({
          userId: r.user_id,
          since: r.updated_at,
          plan: paidPlan(r.tier),
          ...person(r.user_id),
        })),
      /** Null until the trial's SQL file has run. */
      trials:
        missingFile === TRIAL_MIGRATION_FILE
          ? null
          : {
              count: running.length,
              shown: trials.map((t) => ({
                userId: t.user_id,
                endsAt: t.ends_at,
                ...person(t.user_id),
              })),
            },
      missingFile,
    };
  });

/** Anything but Pro Plus is Pro, also what the database says before the Pro Plus SQL file has run. */
const paidPlan = (value: unknown): PaidPlan => (value === "pro_plus" ? "pro_plus" : "pro");

/**
 * Approve or decline a student's request for Pro or Pro Plus. Declining changes no plan, and
 * approving Pro never takes Pro Plus away.
 */
export const handleProRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; approve: boolean }) => {
    if (typeof d?.id !== "string" || !/^[0-9a-f-]{36}$/i.test(d.id)) throw new Error("Bad request");
    return { id: d.id, approve: Boolean(d.approve) };
  })
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const { supabaseAdmin } = scope;
    const { data: req, error } = await supabaseAdmin
      .from("pro_requests")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!req || req.status !== "pending") throw new Error("This request was already handled.");
    const members = await scope.memberIds();
    if (members && !members.has(req.user_id))
      throw new Error("This account belongs to another university.");
    const wanted = paidPlan(req.plan);
    const now = new Date().toISOString();
    if (data.approve) {
      const { error: planError } = await supabaseAdmin.from("user_plans").upsert({
        user_id: req.user_id,
        plan: "pro",
        ...(wanted === "pro_plus" && { tier: wanted }),
        updated_at: now,
        updated_by: context.userId,
      });
      if (planError) throw new Error(planError.message);
    }
    const { error: updError } = await supabaseAdmin
      .from("pro_requests")
      .update({
        status: data.approve ? "approved" : "declined",
        handled_at: now,
        handled_by: context.userId,
      })
      .eq("id", req.id);
    if (updError) throw new Error(updError.message);
    await scope.audit(
      `plan.${wanted}_${data.approve ? "approve" : "decline"}`,
      await scope.emailOf(req.user_id),
    );
    return { ok: true };
  });

/** Switch an account between Free, Pro and Pro Plus directly. */
export const setUserPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { userId: string; plan: PlanTier }) => {
    if (typeof d?.userId !== "string" || !/^[0-9a-f-]{36}$/i.test(d.userId))
      throw new Error("Bad request");
    if (!Object.hasOwn(PLANS, d.plan)) throw new Error("Bad request");
    return { userId: d.userId, plan: d.plan };
  })
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const members = await scope.memberIds();
    if (members && !members.has(data.userId))
      throw new Error("This account belongs to another university.");
    const now = new Date().toISOString();
    // Before the Pro Plus SQL file has run there is no such column, and Free and Pro still work.
    const probe = await scope.supabaseAdmin.from("user_plans").select("tier").limit(1);
    const plus = probe.error?.code !== "42703";
    if (!plus && data.plan === "pro_plus")
      throw new Error(`Run ${PLUS_MIGRATION_FILE.split("/").pop()} first.`);
    const { error } = await scope.supabaseAdmin.from("user_plans").upsert({
      user_id: data.userId,
      plan: data.plan === "free" ? "free" : "pro",
      ...(plus && { tier: data.plan === "pro_plus" ? "pro_plus" : null }),
      updated_at: now,
      updated_by: context.userId,
    });
    if (error) throw new Error(error.message);
    if (data.plan !== "free") {
      // Also closes an open request for this plan or a lower one.
      let open = scope.supabaseAdmin
        .from("pro_requests")
        .update({ status: "approved", handled_at: now, handled_by: context.userId })
        .eq("user_id", data.userId)
        .eq("status", "pending");
      if (plus && data.plan === "pro") open = open.eq("plan", "pro");
      const { error: closeError } = await open;
      if (closeError) console.error("[plans] close request", closeError.message);
    }
    await scope.audit(`plan.set_${data.plan}`, await scope.emailOf(data.userId));
    return { ok: true };
  });

// ---------------------------------------------------------------- Announcements (updates)

/** Updates for the portal, hidden ones included (the browser only sees active ones). */
export const getAnnouncements = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await adminScope(context);
    const { data, error } = await supabaseAdmin
      .from("announcements")
      .select("id, title, body, active, created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const createAnnouncement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        title: z.string().trim().min(1, "Give the update a title.").max(200),
        body: z.string().trim().max(5000).default(""),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context);
    const { data: row, error } = await scope.supabaseAdmin
      .from("announcements")
      .insert({ title: data.title, body: data.body, created_by: context.userId })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    await scope.audit("announcements.insert", data.title, { id: row.id });
    return { ok: true };
  });

export const updateAnnouncement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        action: z.enum(["show", "hide", "delete"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context);
    const db = scope.supabaseAdmin;
    const { data: row, error: findError } = await db
      .from("announcements")
      .select("id, title")
      .eq("id", data.id)
      .maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!row) throw new Error("This update no longer exists.");
    const { error } =
      data.action === "delete"
        ? await db.from("announcements").delete().eq("id", data.id)
        : await db
            .from("announcements")
            .update({ active: data.action === "show" })
            .eq("id", data.id);
    if (error) throw new Error(error.message);
    await scope.audit(
      data.action === "delete" ? "announcements.delete" : "announcements.update",
      row.title,
      { id: row.id, ...(data.action === "delete" ? {} : { active: data.action === "show" }) },
    );
    return { ok: true };
  });

// ---------------------------------------------------------------- Contact messages

export const getContactMessages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await adminScope(context);
    const { data, error } = await supabaseAdmin
      .from("contact_messages")
      .select("id, created_at, name, email, topic, message, status, user_id")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const updateContactMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        action: z.enum(["resolve", "reopen", "delete"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context);
    const db = scope.supabaseAdmin;
    const { data: row, error: findError } = await db
      .from("contact_messages")
      .select("id, email")
      .eq("id", data.id)
      .maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!row) throw new Error("This message no longer exists.");
    const { error } =
      data.action === "delete"
        ? await db.from("contact_messages").delete().eq("id", data.id)
        : await db
            .from("contact_messages")
            .update({
              status: data.action === "resolve" ? "resolved" : "new",
              resolved_at: data.action === "resolve" ? new Date().toISOString() : null,
            })
            .eq("id", data.id);
    if (error) throw new Error(error.message);
    await scope.audit(
      data.action === "delete" ? "contact_messages.delete" : "contact_messages.update",
      row.email,
      { id: row.id, ...(data.action === "delete" ? {} : { status: data.action }) },
    );
    return { ok: true };
  });

// ---------------------------------------------------------------- Audit log

const AuditFilters = z.object({
  actor: z.string().trim().max(320).optional(),
  action: z.string().trim().max(80).optional(),
  /** yyyy-mm-dd, inclusive (UTC). */
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

/** The admin activity log with the who / what / when / aal / IP hash columns, filterable. */
export const getAuditLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => AuditFilters.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await adminScope(context);
    let query = supabaseAdmin
      .from("admin_audit_log")
      .select("id, created_at, actor_email, action, target, details, aal, ip_hash, user_agent")
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.actor) query = query.ilike("actor_email", `%${data.actor.replace(/[%_\\]/g, "")}%`);
    if (data.action) query = query.eq("action", data.action);
    if (data.from) query = query.gte("created_at", `${data.from}T00:00:00Z`);
    if (data.to) query = query.lte("created_at", `${data.to}T23:59:59.999Z`);
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/** Admin sign-in attempts (super admin only). Known admin emails are labelled by their hash. */
export const getSignInAttempts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    AuditFilters.pick({ from: true, to: true })
      .extend({ outcome: z.enum(["all", "success", "failure", "locked"]).default("all") })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context);
    assertSuper(scope);
    let query = scope.supabaseAdmin
      .from("admin_sign_in_attempts")
      .select("id, created_at, email_hash, success, reason, ip_hash, user_agent")
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.outcome === "success") query = query.eq("success", true);
    if (data.outcome === "failure") query = query.eq("success", false).neq("reason", "locked");
    if (data.outcome === "locked") query = query.eq("reason", "locked");
    if (data.from) query = query.gte("created_at", `${data.from}T00:00:00Z`);
    if (data.to) query = query.lte("created_at", `${data.to}T23:59:59.999Z`);
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);

    // Label attempts made with a current admin's email (the table only stores hashes).
    const { emailHash } = await import("@/lib/admin-auth.server");
    const { data: admins } = await scope.supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .in("role", ["admin", "super_admin"]);
    const labels = new Map<string, string>();
    for (const id of new Set((admins ?? []).map((a) => a.user_id))) {
      const email = await scope.emailOf(id);
      if (email.includes("@")) labels.set(emailHash(email), email);
    }
    return (rows ?? []).map((r) => ({ ...r, admin_email: labels.get(r.email_hash) ?? null }));
  });

/* ---------- Concept tutor settings (REQ-2026-12-22-tutor-settings-in-admin-panel) ---------- */

/**
 * The global tutor settings, the effective values with their source (setting / env / default)
 * and whether the migration has been applied. Every admin can read; only the super admin
 * changes the site-wide settings.
 */
export const getTutorSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const scope = await adminScope(context);
    const { loadTutorGlobalSettings } = await import("@/lib/tutor-settings.server");
    const loaded = await loadTutorGlobalSettings(scope.supabaseAdmin);
    const resolved = resolveTutorConfigFrom(process.env, loaded.settings, loaded.migrated);
    const { updatedAt, updatedBy, ...settings } = loaded.settings ?? {
      ...EMPTY_TUTOR_GLOBAL_SETTINGS,
      updatedAt: null,
      updatedBy: null,
    };
    return {
      migrated: loaded.migrated,
      plus: loaded.plus,
      canEditGlobal: scope.isSuper,
      settings,
      updatedAt,
      updatedBy: updatedBy ? await scope.emailOf(updatedBy) : null,
      effective: resolved.sources,
      envDisabled: resolved.envDisabled,
    };
  });

export const updateTutorSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => TutorGlobalSettingsInput.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    assertSuper(scope);
    const server = await import("@/lib/tutor-settings.server");
    const normalized = normalizeGlobalSettings(data);
    if (!normalized.ok) throw new Error(normalized.error);
    const before = await server.loadTutorGlobalSettings(scope.supabaseAdmin);
    if (!before.migrated) throw new Error(TUTOR_MIGRATION_NOTICE);
    // Not sent (a page opened before this version): keep what is saved, don't empty it.
    for (const key of ["dailyMessages", "dailyTokens"] as const)
      if (data[key].pro_plus === undefined)
        normalized.value[key].pro_plus = before.settings?.[key].pro_plus ?? null;
    const row = globalSettingsToRow(normalized.value, before.plus);
    const { error } = await scope.supabaseAdmin.from("tutor_settings").upsert({
      id: true,
      ...row,
      updated_at: new Date().toISOString(),
      updated_by: context.userId,
    });
    if (error) throw new Error(error.message);
    server.invalidateTutorSettingsCache();
    const {
      updatedAt: _a,
      updatedBy: _b,
      ...prev
    } = before.settings ?? { ...EMPTY_TUTOR_GLOBAL_SETTINGS, updatedAt: null, updatedBy: null };
    const changes = auditDiff(prev, normalized.value);
    await scope.audit("tutor.settings.update", "Concept tutor (global)", {
      changed: Object.keys(changes),
      changes,
    });
    return { ok: true, settings: normalized.value, changed: Object.keys(changes) };
  });

/* ---------- Study mode (REQ-2026-12-23-study-mode…) ---------- */

/** The study mode settings and today's use. Every admin can read; only the super admin saves. */
export const getStudySettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const scope = await adminScope(context);
    const server = await import("@/lib/study-settings.server");
    const loaded = await server.loadStudySettings(scope.supabaseAdmin);
    return {
      ...loaded,
      missingFile: loaded.migrated
        ? await server.missingStudyFile(context.userId, scope.supabaseAdmin)
        : STUDY_MIGRATION_FILE,
      updatedBy: loaded.updatedBy ? await scope.emailOf(loaded.updatedBy) : null,
      usage: loaded.migrated ? await server.loadStudyUsage(scope.supabaseAdmin) : null,
      canEdit: scope.isSuper,
      envDisabled: !server.studyEnvEnabled(),
    };
  });

export const updateStudySettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => StudySettingsInput.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    assertSuper(scope);
    const { loadStudySettings, missingStudyFile } = await import("@/lib/study-settings.server");
    const before = await loadStudySettings(scope.supabaseAdmin);
    if (!before.migrated) throw new Error(STUDY_MIGRATION_NOTICE);
    const settings = normalizeStudySettings(data);
    // Not sent (a page opened before this version): keep what is saved.
    if (data.daily.pro_plus === undefined) settings.daily.pro_plus = before.settings.daily.pro_plus;
    if (settings.daily.free === 0) {
      // The database refuses 0 until the Free number counts cards.
      const file = await missingStudyFile(context.userId, scope.supabaseAdmin);
      if (file && file !== PLUS_MIGRATION_FILE)
        throw new Error(`To use 0 for Free, run ${file.split("/").pop()} first.`);
    }
    const { error } = await scope.supabaseAdmin.from("study_settings").upsert({
      id: true,
      ...studySettingsToRow(settings, before.plus),
      updated_at: new Date().toISOString(),
      updated_by: context.userId,
    });
    if (error) throw new Error(error.message);
    const changes = auditDiff(before.settings, settings);
    await scope.audit("study.settings.update", "Study mode", {
      changed: Object.keys(changes),
      changes,
    });
    return { ok: true, settings, changed: Object.keys(changes) };
  });

/** Classes in the admin's scope with their tutor settings, filtered by a search text. */
export const listTutorClassSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ search: z.string().max(200).default("") }).parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, universityId } = await adminScope(context);
    let query = supabaseAdmin
      .from("classes")
      .select("id, subject, code, professor, term, university_id")
      .is("deleted_at", null)
      .order("subject");
    if (universityId) query = query.or(`university_id.eq.${universityId},university_id.is.null`);
    const { data: classes, error } = await query;
    if (error) throw new Error(error.message);
    const needle = data.search.trim().toLowerCase();
    const matches = (classes ?? []).filter(
      (c) =>
        canManageClass(universityId, c.university_id) &&
        (!needle ||
          [c.subject, c.code, c.professor, c.term].some((v) =>
            (v ?? "").toLowerCase().includes(needle),
          )),
    );
    const shown = matches.slice(0, 100);
    let migrated = true;
    const settings = new Map<string, TutorClassSettings>();
    const updated = new Map<string, string | null>();
    if (shown.length) {
      const { data: rows, error: rowsError } = await supabaseAdmin
        .from("tutor_class_settings")
        .select("*")
        .in(
          "class_id",
          shown.map((c) => c.id),
        );
      if (rowsError) {
        if (!isMissingTableError(rowsError, "tutor_class_settings"))
          throw new Error(rowsError.message);
        migrated = false;
      }
      for (const r of rows ?? []) {
        settings.set(r.class_id, classSettingsFromRow(r));
        updated.set(r.class_id, r.updated_at ?? null);
      }
    }
    return {
      migrated,
      total: matches.length,
      classes: shown.map((c) => ({
        id: c.id,
        subject: c.subject,
        code: c.code,
        professor: c.professor,
        term: c.term,
        settings: settings.get(c.id) ?? { ...EMPTY_TUTOR_CLASS_SETTINGS },
        customized: settings.has(c.id),
        updatedAt: updated.get(c.id) ?? null,
      })),
    };
  });

export const updateTutorClassSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => TutorClassSettingsInput.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const server = await import("@/lib/tutor-settings.server");
    const { data: target, error: targetError } = await scope.supabaseAdmin
      .from("classes")
      .select("id, subject, code, university_id")
      .eq("id", data.classId)
      .is("deleted_at", null)
      .maybeSingle();
    if (targetError) throw new Error(targetError.message);
    if (!target) throw new Error("Class not found.");
    if (!canManageClass(scope.universityId, target.university_id)) {
      throw new Error("This class belongs to another university.");
    }
    const before = await server.loadTutorClassSettings(data.classId, scope.supabaseAdmin);
    if (!before.migrated) throw new Error(TUTOR_MIGRATION_NOTICE);
    const next = {
      enabled: data.enabled,
      subjectContext: data.subjectContext.trim(),
      extraRules: data.extraRules.trim(),
    };
    const { error } = await scope.supabaseAdmin.from("tutor_class_settings").upsert({
      class_id: data.classId,
      enabled: next.enabled,
      subject_context: next.subjectContext,
      extra_rules: next.extraRules,
      updated_at: new Date().toISOString(),
      updated_by: context.userId,
    });
    if (error) throw new Error(error.message);
    server.invalidateTutorSettingsCache(data.classId);
    const changes = auditDiff(before.settings ?? EMPTY_TUTOR_CLASS_SETTINGS, next);
    await scope.audit("tutor.class.update", `${target.code} ${target.subject}`, {
      classId: data.classId,
      changed: Object.keys(changes),
      changes,
    });
    return { ok: true, settings: next };
  });

/** The exact system prompt a student would get for a class, level and test question. */
export const previewTutorPrompt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => TutorPreviewRequestSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, universityId } = await adminScope(context);
    if (data.classId) {
      const { data: target } = await supabaseAdmin
        .from("classes")
        .select("university_id")
        .eq("id", data.classId)
        .maybeSingle();
      if (!target) throw new Error("Class not found.");
      if (!canManageClass(universityId, target.university_id)) {
        throw new Error("This class belongs to another university.");
      }
    }
    const { buildTutorPreview } = await import("@/lib/tutor.server");
    const p = await buildTutorPreview(data);
    return {
      system: p.system,
      maxOutputTokens: p.maxOutputTokens,
      enabled: p.enabled,
      envDisabled: p.runtime.envDisabled,
      classEnabled: p.classEnabled,
      blockedTopic: p.blockedTopic,
    };
  });

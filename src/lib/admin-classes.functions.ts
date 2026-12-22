import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { GateOptions } from "@/lib/admin-security";
import {
  findDuplicateGroups,
  planDuplicateDrop,
  type DuplicateCandidate,
  type DuplicateGroup,
} from "@/lib/class-duplicates";

/**
 * Admin → Classes: class roster and duplicate cleanup
 * (REQ-2026-12-22-admin-class-roster-and-duplicate-cleanup). Every function goes through the
 * admin gate (src/lib/admin-gate.server.ts); the server-only module is loaded inside handlers
 * so it never reaches the browser bundle. Note contents are never read here, only counts.
 */
async function adminScope(context: unknown, options: GateOptions = {}) {
  const gate = await import("@/lib/admin-gate.server");
  return gate.adminScope(context as never, options);
}
type Scope = Awaited<ReturnType<typeof adminScope>>;

const SENSITIVE: GateOptions = { stepUp: true };
const PAGE = 1000;
const ID_CHUNK = 100;

/** University admins may see their own university's classes and unassigned ones. */
function canManageClass(adminUniversityId: string | null, classUniversityId: string | null) {
  return !adminUniversityId || !classUniversityId || classUniversityId === adminUniversityId;
}

type QueryResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Reads every row of a query page by page (PostgREST caps a response at 1000 rows). */
async function allRows<T>(page: (from: number, to: number) => QueryResult<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return out;
  }
}

function chunks<T>(list: T[], size = ID_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Row counts per class for `table`, reading only the class_id column. */
async function countByClass(
  scope: Scope,
  table: "enrollments" | "notes" | "lecture_slides",
  classIds: string[] | null,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const tally = (rows: { class_id: string }[]) => {
    for (const r of rows) counts.set(r.class_id, (counts.get(r.class_id) ?? 0) + 1);
  };
  if (classIds === null) {
    tally(
      await allRows<{ class_id: string }>((from, to) =>
        scope.supabaseAdmin.from(table).select("class_id").order("id").range(from, to),
      ),
    );
    return counts;
  }
  for (const ids of chunks(classIds)) {
    tally(
      await allRows<{ class_id: string }>((from, to) =>
        scope.supabaseAdmin
          .from(table)
          .select("class_id")
          .in("class_id", ids)
          .order("id")
          .range(from, to),
      ),
    );
  }
  return counts;
}

type ClassRow = {
  id: string;
  subject: string;
  professor: string;
  code: string;
  term: string;
  university_id: string | null;
  created_at: string;
};

export type DuplicateClass = DuplicateCandidate & {
  subject: string;
  code: string;
  professor: string;
  term: string;
  university_name: string | null;
};

/** Active classes in the admin's scope, grouped into duplicate groups with current counts. */
async function loadDuplicateGroups(
  scope: Scope,
): Promise<{ groups: DuplicateGroup<DuplicateClass>[]; activeIds: Set<string> }> {
  const classes = await allRows<ClassRow>((from, to) => {
    let q = scope.supabaseAdmin
      .from("classes")
      .select("id, subject, professor, code, term, university_id, created_at")
      .is("deleted_at", null)
      .order("id")
      .range(from, to);
    if (scope.universityId)
      q = q.or(`university_id.eq.${scope.universityId},university_id.is.null`);
    return q;
  });
  const activeIds = new Set(classes.map((c) => c.id));
  // Students from every university count: a class with any student is never dropped here.
  const enrolled = await countByClass(scope, "enrollments", null);
  const base = classes.map((c): DuplicateClass => ({
    ...c,
    enrolled: enrolled.get(c.id) ?? 0,
    notes: 0,
    slides: 0,
    university_name: null,
  }));
  const firstPass = findDuplicateGroups(base);
  const inGroups = firstPass.flatMap((g) => g.members.map((m) => m.id));
  if (!inGroups.length) return { groups: [], activeIds };

  const uniIds = [
    ...new Set(
      classes
        .filter((c) => inGroups.includes(c.id))
        .map((c) => c.university_id)
        .filter((x): x is string => Boolean(x)),
    ),
  ];
  const [notes, slides, unis] = await Promise.all([
    countByClass(scope, "notes", inGroups),
    countByClass(scope, "lecture_slides", inGroups),
    uniIds.length
      ? scope.supabaseAdmin.from("universities").select("id, name").in("id", uniIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
  ]);
  const uniNames = new Map((unis.data ?? []).map((u) => [u.id, u.name]));
  const wanted = new Set(inGroups);
  const counted = base
    .filter((c) => wanted.has(c.id))
    .map((c) => ({
      ...c,
      notes: notes.get(c.id) ?? 0,
      slides: slides.get(c.id) ?? 0,
      university_name: c.university_id ? (uniNames.get(c.university_id) ?? null) : null,
    }));
  return { groups: findDuplicateGroups(counted), activeIds };
}

const label = (c: { code: string; subject: string }) => `${c.code} ${c.subject}`.trim();

/** Duplicate groups among the classes in the admin's scope (AC-3, AC-4). */
export const getClassDuplicates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const scope = await adminScope(context);
    const { groups } = await loadDuplicateGroups(scope);
    return { groups };
  });

/**
 * Drops (soft-deletes) duplicate classes with no students (AC-5, AC-6). Re-checks on the
 * server, from current data, that each class still has 0 students, is still a duplicate and
 * is not the copy kept in its group; refuses and reports any that changed. Dropped classes go
 * to Recently deleted and can be restored.
 */
export const dropDuplicateClasses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ classIds: z.array(z.string().uuid()).min(1).max(200) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const { groups, activeIds } = await loadDuplicateGroups(scope);
    const plan = planDuplicateDrop(groups, data.classIds, activeIds);

    const byId = new Map(groups.flatMap((g) => g.members.map((m) => [m.id, { m, g }] as const)));
    const refused = [...plan.refused];
    let dropped = plan.drop;

    if (dropped.length) {
      const now = new Date().toISOString();
      const { error } = await scope.supabaseAdmin
        .from("classes")
        .update({ deleted_at: now, deleted_by: context.userId })
        .in("id", dropped)
        .is("deleted_at", null);
      if (error) throw new Error(error.message);

      // A student may have joined between the check and the update: put those classes back.
      const late = await countByClass(scope, "enrollments", dropped);
      const lateIds = dropped.filter((id) => (late.get(id) ?? 0) > 0);
      if (lateIds.length) {
        const { error: undoError } = await scope.supabaseAdmin
          .from("classes")
          .update({ deleted_at: null, deleted_by: null })
          .in("id", lateIds);
        if (undoError) throw new Error(undoError.message);
        for (const id of lateIds)
          refused.push({ id, reason: "A student enrolled while dropping; kept" });
        dropped = dropped.filter((id) => !lateIds.includes(id));
      }
    }

    for (const id of dropped) {
      const hit = byId.get(id)!;
      const keep = hit.g.members.find((m) => m.status !== "drop");
      await scope.audit("class.drop_duplicate", label(hit.m), {
        class_id: id,
        kept: keep ? label(keep) : null,
        group: hit.g.members.filter((m) => m.id !== id).map(label),
        notes: hit.m.notes,
        slides: hit.m.slides,
        refused_in_request: refused.length,
      });
    }

    const describe = (id: string) => {
      const m = byId.get(id)?.m;
      return m ? label(m) : "A class";
    };
    return {
      dropped: dropped.map((id) => ({ id, label: describe(id) })),
      refused: refused.map((r) => ({ ...r, label: describe(r.id) })),
    };
  });

export type RosterStudent = {
  id: string;
  name: string;
  email: string;
  university: string | null;
  joined_at: string;
  notes: number;
};

/** Emails of accounts: one lookup each for small classes, the user list for big ones. */
async function emailsOf(scope: Scope, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  if (ids.length <= 40) {
    for (const part of chunks(ids, 10)) {
      const found = await Promise.all(
        part.map(async (id) => {
          const { data } = await scope.supabaseAdmin.auth.admin.getUserById(id);
          return [id, data?.user?.email ?? ""] as const;
        }),
      );
      for (const [id, email] of found) out.set(id, email);
    }
    return out;
  }
  const wanted = new Set(ids);
  for (let page = 1; page < 100; page++) {
    const { data, error } = await scope.supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw new Error(error.message);
    const users = data?.users ?? [];
    for (const u of users) if (wanted.has(u.id)) out.set(u.id, u.email ?? "");
    if (users.length < 1000 || out.size === wanted.size) break;
  }
  return out;
}

/**
 * Students enrolled in a class (AC-1, AC-2): name, email, university, date joined and how many
 * notes they have in the class. University admins only see classes in their scope, and only
 * their own university's students (the rest are counted, not listed).
 */
export const getClassRoster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ classId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context);
    const { data: cls, error } = await scope.supabaseAdmin
      .from("classes")
      .select("id, subject, code, professor, term, university_id")
      .eq("id", data.classId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!cls) throw new Error("This class no longer exists. Refresh and try again.");
    if (!canManageClass(scope.universityId, cls.university_id))
      throw new Error("This class belongs to another university.");

    const enrollments = await allRows<{ user_id: string; created_at: string }>((from, to) =>
      scope.supabaseAdmin
        .from("enrollments")
        .select("user_id, created_at")
        .eq("class_id", cls.id)
        .order("id")
        .range(from, to),
    );
    const userIds = [...new Set(enrollments.map((e) => e.user_id))];
    const profiles: { id: string; full_name: string; university_id: string | null }[] = [];
    for (const ids of chunks(userIds)) {
      const { data: rows, error: pErr } = await scope.supabaseAdmin
        .from("profiles")
        .select("id, full_name, university_id")
        .in("id", ids);
      if (pErr) throw new Error(pErr.message);
      profiles.push(...(rows ?? []));
    }
    const profileOf = new Map(profiles.map((p) => [p.id, p]));
    const visible = enrollments.filter(
      (e) => !scope.universityId || profileOf.get(e.user_id)?.university_id === scope.universityId,
    );

    const visibleIds = visible.map((e) => e.user_id);
    const uniIds = [
      ...new Set(
        visibleIds
          .map((id) => profileOf.get(id)?.university_id)
          .filter((x): x is string => Boolean(x)),
      ),
    ];
    const [noteRows, emails, unis] = await Promise.all([
      allRows<{ user_id: string }>((from, to) =>
        scope.supabaseAdmin
          .from("notes")
          .select("user_id")
          .eq("class_id", cls.id)
          .order("id")
          .range(from, to),
      ),
      emailsOf(scope, visibleIds),
      uniIds.length
        ? scope.supabaseAdmin.from("universities").select("id, name").in("id", uniIds)
        : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
    ]);
    const noteCount = new Map<string, number>();
    for (const n of noteRows) noteCount.set(n.user_id, (noteCount.get(n.user_id) ?? 0) + 1);
    const uniNames = new Map((unis.data ?? []).map((u) => [u.id, u.name]));

    const students: RosterStudent[] = visible
      .map((e) => {
        const p = profileOf.get(e.user_id);
        return {
          id: e.user_id,
          name: p?.full_name?.trim() || "",
          email: emails.get(e.user_id) ?? "",
          university: p?.university_id ? (uniNames.get(p.university_id) ?? null) : null,
          joined_at: e.created_at,
          notes: noteCount.get(e.user_id) ?? 0,
        };
      })
      .sort(
        (a, b) =>
          (a.name || a.email).localeCompare(b.name || b.email, undefined, {
            sensitivity: "base",
          }) || a.id.localeCompare(b.id),
      );

    return {
      class: {
        id: cls.id,
        subject: cls.subject,
        code: cls.code,
        professor: cls.professor,
        term: cls.term,
      },
      students,
      hidden: enrollments.length - visible.length,
    };
  });

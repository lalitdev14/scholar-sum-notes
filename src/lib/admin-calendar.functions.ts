import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { GateOptions } from "@/lib/admin-security";
import { CALENDAR_EVENT_KINDS, NO_CLASS_KINDS, isIsoDate } from "@/lib/academic-calendar";

/**
 * Admin portal "Academic calendar" (REQ-2026-12-22-university-academic-calendar): list, add,
 * edit and delete a university's calendar events. Every call passes the admin gate
 * (admin-gate.server.ts); writes need a fresh step-up code and are audit-logged. A university
 * admin manages only their own university's calendar; the super admin any university.
 */
async function adminScope(context: unknown, options: GateOptions = {}) {
  const gate = await import("@/lib/admin-gate.server");
  return gate.adminScope(context as never, options);
}

const SENSITIVE: GateOptions = { stepUp: true };

export type AdminCalendarEvent = {
  id: string;
  universityId: string;
  term: string;
  kind: string;
  startDate: string;
  endDate: string | null;
  followsWeekday: number | null;
  label: string;
  sourceUrl: string | null;
  updatedAt: string;
};

const SELECT =
  "id, university_id, term, kind, start_date, end_date, follows_weekday, label, source_url, updated_at";

type Row = {
  id: string;
  university_id: string;
  term: string;
  kind: string;
  start_date: string;
  end_date: string | null;
  follows_weekday: number | null;
  label: string;
  source_url: string | null;
  updated_at: string;
};

const toEvent = (r: Row): AdminCalendarEvent => ({
  id: r.id,
  universityId: r.university_id,
  term: r.term,
  kind: r.kind,
  startDate: r.start_date,
  endDate: r.end_date,
  followsWeekday: r.follows_weekday,
  label: r.label,
  sourceUrl: r.source_url,
  updatedAt: r.updated_at,
});

/** Universities the admin may see (own, or all for the super admin) and their events. */
export const getCalendarAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin, universityId } = await adminScope(context);
    let uq = supabaseAdmin.from("universities").select("id, name").order("name");
    if (universityId) uq = uq.eq("id", universityId);
    let eq = supabaseAdmin
      .from("university_calendar_events")
      .select(SELECT)
      .order("start_date")
      .order("kind")
      .limit(2000);
    if (universityId) eq = eq.eq("university_id", universityId);
    const [unis, events] = await Promise.all([uq, eq]);
    if (unis.error) throw new Error(unis.error.message);
    if (events.error) throw new Error(events.error.message);
    return {
      universities: (unis.data ?? []).map((u) => ({ id: u.id, name: u.name })),
      events: ((events.data ?? []) as Row[]).map(toEvent),
      scopedTo: universityId,
    };
  });

const isoDate = z
  .string()
  .trim()
  .refine((s) => isIsoDate(s), "Enter a date as YYYY-MM-DD.");

const EventInput = z
  .object({
    universityId: z.string().uuid(),
    term: z
      .string()
      .trim()
      .min(1, "Enter the term, e.g. Fall 2026.")
      .max(40)
      .transform((s) => s.replace(/\s+/g, " ")),
    kind: z.enum(CALENDAR_EVENT_KINDS),
    startDate: isoDate,
    endDate: isoDate.nullable().optional(),
    followsWeekday: z.number().int().min(0).max(6).nullable().optional(),
    label: z.string().trim().max(200).default(""),
    sourceUrl: z
      .string()
      .trim()
      .max(500)
      .refine((s) => !s || /^https?:\/\/\S+$/i.test(s), "Enter a link starting with https://")
      .nullable()
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "classes_follow" && (v.followsWeekday ?? null) === null)
      ctx.addIssue({ code: "custom", message: "Pick whose classes meet that day." });
    if (v.endDate) {
      if (!NO_CLASS_KINDS.includes(v.kind))
        ctx.addIssue({ code: "custom", message: "Only breaks and holidays can span days." });
      else if (v.endDate < v.startDate)
        ctx.addIssue({ code: "custom", message: "The end date is before the start date." });
      else if ((Date.parse(v.endDate) - Date.parse(v.startDate)) / 86_400_000 > 120)
        ctx.addIssue({ code: "custom", message: "A break can be at most 120 days." });
    }
  })
  .transform((v) => ({
    university_id: v.universityId,
    term: v.term,
    kind: v.kind,
    start_date: v.startDate,
    end_date: NO_CLASS_KINDS.includes(v.kind) ? (v.endDate ?? null) : null,
    follows_weekday: v.kind === "classes_follow" ? (v.followsWeekday ?? null) : null,
    label: v.label,
    source_url: v.sourceUrl || null,
  }));

type EventValues = z.output<typeof EventInput>;

function assertUniversity(scope: { universityId: string | null }, id: string) {
  if (scope.universityId && scope.universityId !== id)
    throw new Error("You can only change your own university's calendar.");
}

function friendlyDbError(message: string): string {
  if (/university_calendar_events_key|duplicate key/i.test(message))
    return "This term already has that kind of event on that date.";
  return message;
}

const auditDetails = (v: EventValues) => ({
  university_id: v.university_id,
  term: v.term,
  kind: v.kind,
  start_date: v.start_date,
  end_date: v.end_date,
  follows_weekday: v.follows_weekday,
  label: v.label,
  source_url: v.source_url,
});

export const createCalendarEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => EventInput.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    assertUniversity(scope, data.university_id);
    const { data: row, error } = await scope.supabaseAdmin
      .from("university_calendar_events")
      .insert({ ...data, updated_by: context.userId })
      .select(SELECT)
      .single();
    if (error) throw new Error(friendlyDbError(error.message));
    await scope.audit("calendar.event.create", `${data.term} ${data.kind} ${data.start_date}`, {
      id: row.id,
      after: auditDetails(data),
    });
    return toEvent(row as Row);
  });

async function loadEvent(scope: Awaited<ReturnType<typeof adminScope>>, id: string) {
  const { data, error } = await scope.supabaseAdmin
    .from("university_calendar_events")
    .select(SELECT)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("That calendar event no longer exists.");
  assertUniversity(scope, data.university_id);
  return data as Row;
}

export const updateCalendarEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const { id, ...rest } = z.object({ id: z.string().uuid() }).passthrough().parse(input);
    return { id, values: EventInput.parse(rest) };
  })
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const before = await loadEvent(scope, data.id);
    assertUniversity(scope, data.values.university_id);
    const { data: row, error } = await scope.supabaseAdmin
      .from("university_calendar_events")
      .update({ ...data.values, updated_by: context.userId })
      .eq("id", data.id)
      .select(SELECT)
      .single();
    if (error) throw new Error(friendlyDbError(error.message));
    await scope.audit(
      "calendar.event.update",
      `${data.values.term} ${data.values.kind} ${data.values.start_date}`,
      {
        id: data.id,
        before: {
          university_id: before.university_id,
          term: before.term,
          kind: before.kind,
          start_date: before.start_date,
          end_date: before.end_date,
          follows_weekday: before.follows_weekday,
          label: before.label,
          source_url: before.source_url,
        },
        after: auditDetails(data.values),
      },
    );
    return toEvent(row as Row);
  });

export const deleteCalendarEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const scope = await adminScope(context, SENSITIVE);
    const before = await loadEvent(scope, data.id);
    const { error } = await scope.supabaseAdmin
      .from("university_calendar_events")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    await scope.audit(
      "calendar.event.delete",
      `${before.term} ${before.kind} ${before.start_date}`,
      {
        id: data.id,
        before: {
          university_id: before.university_id,
          term: before.term,
          kind: before.kind,
          start_date: before.start_date,
          end_date: before.end_date,
          follows_weekday: before.follows_weekday,
          label: before.label,
          source_url: before.source_url,
        },
      },
    );
    return { ok: true };
  });

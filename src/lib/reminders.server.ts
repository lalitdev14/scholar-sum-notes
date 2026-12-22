/**
 * Push reminders, server side only (REQ-2026-11-30-class-and-meeting-push-reminders; classes
 * only since REQ-2026-12-01-remove-google-calendar-sync):
 * saving/deleting device subscriptions, settings, the test notification and the scheduler tick.
 *
 * The tick (`runReminderTick`, called by POST /api/reminders/tick about once a minute):
 *   1. loads every student with at least one device, their settings and saved class sections,
 *   2. works out the due reminders (pure, reminders.ts),
 *   3. inserts them into `reminder_log` (unique key; duplicates are ignored) and sends only the
 *      ones this tick inserted, so a reminder goes out once even if two ticks overlap,
 *   4. deletes subscriptions the push service reports as gone (404/410).
 *
 * `reminder_settings.meetings` (the old Google meetings toggle) is no longer read or written.
 */

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { asMeetings } from "@/lib/meeting-times";
import {
  buildAcademicCalendar,
  eventFromRow,
  type AcademicCalendar,
  type CalendarEvent,
} from "@/lib/academic-calendar";
import { isPushConfigured, sendPush, type StoredSubscription } from "@/lib/push.server";
import {
  DEFAULT_REMINDER_SETTINGS,
  computeDueReminders,
  reminderKey,
  testPayload,
  type DueReminder,
  type ReminderClass,
  type ReminderSettings,
} from "@/lib/reminders";

const CHUNK = 200;
const chunks = <T>(arr: T[], n = CHUNK) =>
  Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

// ---------------------------------------------------------------------------------------------
// Subscriptions and settings (called by the server functions for the signed-in student)

export async function saveSubscription(
  userId: string,
  sub: StoredSubscription,
  userAgent: string,
): Promise<void> {
  // One row per device endpoint. If another account used this browser before, the device now
  // belongs to the student who turned reminders on.
  const { error } = await supabaseAdmin.from("push_subscriptions").upsert(
    {
      user_id: userId,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      user_agent: userAgent.slice(0, 500),
    },
    { onConflict: "endpoint" },
  );
  if (error) throw new Error(`Could not save this device: ${error.message}`);
}

export async function deleteSubscription(userId: string, endpoint: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from("push_subscriptions")
    .delete()
    .eq("user_id", userId)
    .eq("endpoint", endpoint);
  if (error) throw new Error(`Could not remove this device: ${error.message}`);
}

export async function hasSubscription(userId: string, endpoint: string): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from("push_subscriptions")
    .select("id")
    .eq("user_id", userId)
    .eq("endpoint", endpoint)
    .maybeSingle();
  return !!data;
}

export async function countSubscriptions(userId: string): Promise<number> {
  const { count } = await supabaseAdmin
    .from("push_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  return count ?? 0;
}

export async function loadSettings(userId: string): Promise<ReminderSettings> {
  const { data } = await supabaseAdmin
    .from("reminder_settings")
    .select("classes")
    .eq("user_id", userId)
    .maybeSingle();
  return data ? { classes: data.classes } : DEFAULT_REMINDER_SETTINGS;
}

export async function saveSettings(
  userId: string,
  patch: { classes?: boolean | undefined },
): Promise<ReminderSettings> {
  const current = await loadSettings(userId);
  const next: ReminderSettings = { classes: patch.classes ?? current.classes };
  const { error } = await supabaseAdmin
    .from("reminder_settings")
    .upsert({ user_id: userId, ...next }, { onConflict: "user_id" });
  if (error) throw new Error(`Could not save reminder settings: ${error.message}`);
  return next;
}

/** Sends the test notification to one of the student's own devices. */
export async function sendTestToDevice(
  userId: string,
  endpoint: string,
): Promise<"sent" | "not_found" | "gone" | "failed"> {
  const { data } = await supabaseAdmin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userId)
    .eq("endpoint", endpoint)
    .maybeSingle();
  if (!data) return "not_found";
  const r = await sendPush(data, testPayload(), { ttlSeconds: 120 });
  if (r.gone) {
    await supabaseAdmin.from("push_subscriptions").delete().eq("id", data.id);
    return "gone";
  }
  if (!r.ok) return "failed";
  await supabaseAdmin
    .from("push_subscriptions")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id);
  return "sent";
}

// ---------------------------------------------------------------------------------------------
// Scheduler tick

type SubRow = StoredSubscription & { id: string; user_id: string };

export type TickSummary = {
  now: string;
  students: number;
  due: number;
  claimed: number;
  sent: number;
  failed: number;
  removedSubscriptions: number;
};

async function loadAllSubscriptions(): Promise<SubRow[]> {
  const out: SubRow[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await supabaseAdmin
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth")
      .order("id")
      .range(from, from + page - 1);
    if (error) throw new Error(`Could not read push subscriptions: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < page) break;
  }
  return out;
}

async function loadInputs(userIds: string[], now: Date) {
  const settings = new Map<string, ReminderSettings>();
  const classes: ReminderClass[] = [];
  const universityOf = new Map<string, string | null>();
  for (const ids of chunks(userIds)) {
    const [st, sections, profiles, completions] = await Promise.all([
      supabaseAdmin.from("reminder_settings").select("user_id, classes").in("user_id", ids),
      supabaseAdmin
        .from("class_sections")
        .select("user_id, class_id, term, meetings, start_date, end_date, skip_dates, updated_at")
        .in("user_id", ids),
      supabaseAdmin.from("profiles").select("id, university_id").in("id", ids),
      supabaseAdmin
        .from("class_completion")
        .select("user_id, class_id, completed_on")
        .in("user_id", ids),
    ]);
    if (st.error) throw new Error(`Could not read reminder settings: ${st.error.message}`);
    if (sections.error) throw new Error(`Could not read class times: ${sections.error.message}`);
    if (profiles.error) throw new Error(`Could not read profiles: ${profiles.error.message}`);
    if (completions.error)
      throw new Error(`Could not read class completions: ${completions.error.message}`);
    for (const s of st.data ?? []) settings.set(s.user_id, { classes: s.classes });
    for (const p of profiles.data ?? []) universityOf.set(p.id, p.university_id);
    const doneOn = new Map(
      (completions.data ?? []).map((c) => [`${c.user_id}|${c.class_id}`, c.completed_on]),
    );

    const withTimes = (sections.data ?? []).filter((s) => asMeetings(s.meetings).length > 0);
    const classIds = [...new Set(withTimes.map((s) => s.class_id))];
    const info = new Map<string, { subject: string; code: string }>();
    for (const cids of chunks(classIds)) {
      const { data, error } = await supabaseAdmin
        .from("classes")
        .select("id, subject, code, deleted_at")
        .in("id", cids);
      if (error) throw new Error(`Could not read classes: ${error.message}`);
      for (const c of data ?? []) {
        if (!c.deleted_at) info.set(c.id, { subject: c.subject, code: c.code ?? "" });
      }
    }
    for (const s of withTimes) {
      const c = info.get(s.class_id);
      if (!c) continue;
      classes.push({
        userId: s.user_id,
        classId: s.class_id,
        subject: c.subject,
        code: c.code,
        meetings: asMeetings(s.meetings),
        startDate: s.start_date,
        endDate: s.end_date,
        skipDates: s.skip_dates ?? [],
        term: s.term,
        savedAt: s.updated_at,
        completedOn: doneOn.get(`${s.user_id}|${s.class_id}`) ?? null,
      });
    }
  }
  const calendars = await loadCalendars();
  // LectureLoop is NYU-only: a profile without a university uses NYU's calendar.
  const calendarFor = (userId: string): AcademicCalendar | null => {
    const id = universityOf.get(userId) ?? calendars.fallbackId;
    return id ? (calendars.byUniversity.get(id) ?? null) : null;
  };
  return { settings, classes, calendarFor };
}

/** Every university's academic calendar (a small table), plus NYU's id as the fallback. */
async function loadCalendars() {
  const [events, nyu] = await Promise.all([
    supabaseAdmin
      .from("university_calendar_events")
      .select("university_id, term, kind, start_date, end_date, follows_weekday, label")
      .limit(5000),
    supabaseAdmin.from("universities").select("id").eq("email_domain", "nyu.edu").maybeSingle(),
  ]);
  if (events.error) throw new Error(`Could not read academic calendars: ${events.error.message}`);
  const grouped = new Map<string, CalendarEvent[]>();
  for (const r of events.data ?? []) {
    const e = eventFromRow(r);
    if (e) grouped.set(r.university_id, [...(grouped.get(r.university_id) ?? []), e]);
  }
  const byUniversity = new Map<string, AcademicCalendar>();
  for (const [id, list] of grouped) byUniversity.set(id, buildAcademicCalendar(list));
  return { byUniversity, fallbackId: nyu.data?.id ?? null };
}

/** Inserts the reminders into reminder_log; returns the ones this call inserted (claimed). */
async function claim(due: DueReminder[]): Promise<DueReminder[]> {
  if (!due.length) return [];
  const byKey = new Map(due.map((r) => [reminderKey(r), r]));
  const claimed: DueReminder[] = [];
  for (const part of chunks(due, 500)) {
    const { data, error } = await supabaseAdmin
      .from("reminder_log")
      .upsert(
        part.map((r) => ({
          user_id: r.userId,
          kind: r.kind,
          ref_id: r.refId,
          starts_at: r.startsAt,
          offset_min: r.offsetMin,
        })),
        { onConflict: "user_id,kind,ref_id,starts_at,offset_min", ignoreDuplicates: true },
      )
      .select("user_id, kind, ref_id, starts_at, offset_min");
    if (error) throw new Error(`Could not record reminders: ${error.message}`);
    for (const row of data ?? []) {
      const r = byKey.get(
        reminderKey({
          userId: row.user_id,
          kind: row.kind as DueReminder["kind"],
          refId: row.ref_id,
          startsAt: row.starts_at,
          offsetMin: row.offset_min as DueReminder["offsetMin"],
        }),
      );
      if (r) claimed.push(r);
    }
  }
  return claimed;
}

async function releaseClaim(r: DueReminder) {
  await supabaseAdmin
    .from("reminder_log")
    .delete()
    .eq("user_id", r.userId)
    .eq("kind", r.kind)
    .eq("ref_id", r.refId)
    .eq("starts_at", r.startsAt)
    .eq("offset_min", r.offsetMin);
}

export async function runReminderTick(opts: { now?: Date | undefined } = {}): Promise<TickSummary> {
  const now = opts.now ?? new Date();
  const summary: TickSummary = {
    now: now.toISOString(),
    students: 0,
    due: 0,
    claimed: 0,
    sent: 0,
    failed: 0,
    removedSubscriptions: 0,
  };
  if (!isPushConfigured()) return summary;

  // 1. Students with at least one device.
  const subs = await loadAllSubscriptions();
  const byUser = new Map<string, SubRow[]>();
  for (const s of subs) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);
  const userIds = [...byUser.keys()];
  summary.students = userIds.length;
  if (!userIds.length) return summary;

  // 2. Due reminders.
  const inputs = await loadInputs(userIds, now);
  const due = computeDueReminders({ ...inputs, now });
  summary.due = due.length;

  // 3. Claim (dedupe) then send.
  const claimed = await claim(due);
  summary.claimed = claimed.length;
  const gone = new Set<string>();
  const used = new Set<string>();
  for (const r of claimed) {
    const ttlSeconds = Math.max(60, (new Date(r.startsAt).getTime() - now.getTime()) / 1000);
    const devices = byUser.get(r.userId) ?? [];
    const results = await Promise.all(
      devices.map(async (d) => ({ d, res: await sendPush(d, r.payload, { ttlSeconds }) })),
    );
    let delivered = 0;
    let retryable = 0;
    for (const { d, res } of results) {
      if (res.ok) {
        delivered++;
        summary.sent++;
        used.add(d.id);
      } else {
        summary.failed++;
        if (res.gone) gone.add(d.id);
        else retryable++;
      }
    }
    // Nothing delivered because of temporary errors: let the next tick try again.
    if (!delivered && retryable) await releaseClaim(r);
  }

  // 4. Clean up.
  if (gone.size) {
    const { error } = await supabaseAdmin
      .from("push_subscriptions")
      .delete()
      .in("id", [...gone]);
    if (!error) summary.removedSubscriptions = gone.size;
  }
  if (used.size) {
    await supabaseAdmin
      .from("push_subscriptions")
      .update({ last_used_at: now.toISOString() })
      .in("id", [...used]);
  }
  if (now.getUTCMinutes() === 0) {
    await supabaseAdmin
      .from("reminder_log")
      .delete()
      .lt("sent_at", new Date(now.getTime() - 30 * 86400_000).toISOString());
  }
  return summary;
}

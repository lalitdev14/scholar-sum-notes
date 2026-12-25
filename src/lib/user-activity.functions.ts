import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isIsoDate } from "@/lib/academic-calendar";
import { activityReport, type ActivityRow, type ActivityUser } from "@/lib/user-activity";

const PAGE = 1000;

/**
 * Admin → Sign-ins (REQ-2026-12-24-admin-sign-ins-and-active-users): who uses the app and when
 * they last signed in; with `day`, also that day's times. University admins see their own
 * university's accounts.
 */
export const getUserActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ day: z.string().refine(isIsoDate).nullable() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { adminScope } = await import("@/lib/admin-gate.server");
    const { supabaseAdmin, memberIds } = await adminScope(context as never);

    // The admin looking at this is active: saved before the list is read, so they are on it.
    const { error: recordError } = await context.supabase.rpc("record_activity");
    if (recordError) console.error("[activity]", recordError.code, recordError.message);

    const readAccounts = async () => {
      const out = [];
      for (let page = 1; ; page++) {
        const { data: res, error } = await supabaseAdmin.auth.admin.listUsers({
          page,
          perPage: PAGE,
        });
        if (error) throw new Error(error.message);
        out.push(...res.users);
        if (res.users.length < PAGE) return out;
      }
    };
    const readNames = async () => {
      const out = new Map<string, string>();
      for (let from = 0; ; from += PAGE) {
        const { data: rows, error } = await supabaseAdmin
          .from("profiles")
          .select("id, full_name")
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) throw new Error(error.message);
        for (const r of rows) out.set(r.id, r.full_name ?? "");
        if (rows.length < PAGE) return out;
      }
    };
    /** Null while the migration hasn't run. */
    const readActivity = async (): Promise<ActivityRow[] | null> => {
      const out: ActivityRow[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data: rows, error } = await supabaseAdmin
          .from("user_activity_days")
          .select("user_id, day, first_seen, last_seen, signed_in_at")
          .order("day")
          .order("user_id")
          .range(from, from + PAGE - 1);
        if (error) {
          if (error.code === "PGRST205" || error.code === "42P01") return null;
          throw new Error(error.message);
        }
        out.push(...rows);
        if (rows.length < PAGE) return out;
      }
    };

    const [members, accounts, names, roles, rows] = await Promise.all([
      memberIds(),
      readAccounts(),
      readNames(),
      supabaseAdmin.from("user_roles").select("user_id").in("role", ["admin", "super_admin"]),
      readActivity(),
    ]);
    if (roles.error) throw new Error(roles.error.message);
    const admins = new Set(roles.data.map((r) => r.user_id));
    const users: ActivityUser[] = accounts
      .filter((u) => !members || members.has(u.id))
      .map((u) => ({
        id: u.id,
        name: names.get(u.id) ?? "",
        email: u.email ?? "",
        isAdmin: admins.has(u.id),
        lastSignIn: u.last_sign_in_at ?? null,
      }));
    const visible = new Set(users.map((u) => u.id));
    return {
      ...activityReport(users, rows, new Date()),
      /** Why the visit couldn't be saved; null when it was, or before the migration has run. */
      recordError:
        rows && recordError ? `${recordError.code}: ${recordError.message}`.slice(0, 200) : null,
      onDay: data.day
        ? (rows ?? []).filter((r) => r.day === data.day && visible.has(r.user_id))
        : null,
    };
  });

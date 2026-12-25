/** Admin → Sign-ins: counts from the accounts and their daily activity rows. Pure. */
import { addIsoDays, isoToday } from "@/lib/academic-calendar";
import { NYU_TIME_ZONE } from "@/lib/next-lecture";

/** A person is "using it now" when seen this recently (the app reports every 5 minutes). */
export const ACTIVE_NOW_MS = 10 * 60_000;
/** Days shown, today included. */
export const ACTIVITY_DAYS = 30;

/** A row of `user_activity_days`; days are New York days. */
export type ActivityRow = {
  user_id: string;
  day: string;
  first_seen: string;
  last_seen: string;
  signed_in_at: string | null;
};

export type ActivityUser = {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  lastSignIn: string | null;
};

export type ActivityReport = ReturnType<typeof activityReport>;

const later = (a: string | null, b: string | null) =>
  !a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b;

/** `rows` is null while the database has no activity table: then only sign-ins are known. */
export function activityReport(users: ActivityUser[], rows: ActivityRow[] | null, now: Date) {
  const today = isoToday(now, NYU_TIME_ZONE);
  const since = (days: number) => addIsoDays(today, 1 - days);
  const dayOf = (iso: string | null) => (iso ? isoToday(new Date(iso), NYU_TIME_ZONE) : "");
  const byUser = new Map<string, ActivityRow[]>(users.map((u) => [u.id, []]));
  for (const r of rows ?? []) byUser.get(r.user_id)?.push(r);
  const known = [...byUser.values()].flat();

  const people = users
    .map((u) => {
      const own = byUser.get(u.id)!;
      const lastActive = own.reduce((l, r) => later(l, r.last_seen), u.lastSignIn);
      return {
        ...u,
        lastActive,
        activeNow: !!lastActive && now.getTime() - Date.parse(lastActive) < ACTIVE_NOW_MS,
        daysActive: own.filter((r) => r.day >= since(ACTIVITY_DAYS)).length,
      };
    })
    // Most recently active first, then those who never signed in.
    .sort(
      (a, b) =>
        (Date.parse(b.lastActive ?? "") || 0) - (Date.parse(a.lastActive ?? "") || 0) ||
        a.email.localeCompare(b.email),
    );

  const activeSince = (days: number) =>
    people.filter((p) => dayOf(p.lastActive) >= since(days)).length;
  const firstDay = known.reduce((f, r) => (r.day < f ? r.day : f), today);
  const from = firstDay > since(ACTIVITY_DAYS) ? firstDay : since(ACTIVITY_DAYS);
  const days: { day: string; active: number; signedIn: number }[] = [];
  for (let day = today; rows && day >= from; day = addIsoDays(day, -1)) {
    const on = known.filter((r) => r.day === day);
    days.push({ day, active: on.length, signedIn: on.filter((r) => r.signed_in_at).length });
  }

  return {
    /** False until the migration has run. */
    tracking: rows !== null,
    today,
    accounts: people.length,
    activeNow: people.filter((p) => p.activeNow).length,
    activeToday: activeSince(1),
    active7: activeSince(7),
    active30: activeSince(30),
    signedInToday: people.filter((p) => dayOf(p.lastSignIn) === today).length,
    days,
    people,
  };
}

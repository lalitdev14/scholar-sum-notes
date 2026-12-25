import { expect, test } from "bun:test";
import { activityReport, type ActivityRow, type ActivityUser } from "./user-activity";

const user = (id: string, lastSignIn: string | null): ActivityUser => ({
  id,
  name: id,
  email: `${id}@nyu.edu`,
  isAdmin: false,
  lastSignIn,
});
const row = (user_id: string, day: string, last: string, signed = false): ActivityRow => ({
  user_id,
  day,
  first_seen: last,
  last_seen: last,
  signed_in_at: signed ? last : null,
});
// 9 pm on December 24 in New York, already the 25th in UTC.
const now = new Date("2026-12-25T02:00:00Z");
const users = [
  user("never", null),
  user("ann", "2026-11-20T15:00:00Z"), // signed in long ago, still using it
  user("bob", "2026-12-24T15:00:00Z"),
  user("cat", "2026-12-20T15:00:00Z"),
];
const rows = [
  row("ann", "2026-12-24", "2026-12-25T01:57:00Z"),
  row("bob", "2026-12-24", "2026-12-24T15:00:00Z", true),
  row("ann", "2026-12-22", "2026-12-22T15:00:00Z"),
  row("deleted-or-other-university", "2026-12-24", "2026-12-25T01:59:00Z"),
];

test("counts people who used it, not only those who signed in, by New York days", () => {
  const r = activityReport(users, rows, now);
  expect(r).toMatchObject({
    tracking: true,
    today: "2026-12-24",
    accounts: 4,
    activeNow: 1,
    activeToday: 2,
    active7: 3,
    active30: 3,
    signedInToday: 1,
  });
  expect(r.days).toEqual([
    { day: "2026-12-24", active: 2, signedIn: 1 },
    { day: "2026-12-23", active: 0, signedIn: 0 },
    { day: "2026-12-22", active: 1, signedIn: 0 },
  ]);
  expect(r.people.map((p) => [p.id, p.daysActive])).toEqual([
    ["ann", 2],
    ["bob", 1],
    ["cat", 0],
    ["never", 0],
  ]);
});

test("without the table only sign-ins are known", () => {
  const r = activityReport(users, null, now);
  expect(r).toMatchObject({ tracking: false, signedInToday: 1, activeToday: 1, days: [] });
  expect(r.people[0]?.id).toBe("bob");
});

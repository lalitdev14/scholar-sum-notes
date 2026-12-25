import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NYU_TIME_ZONE } from "@/lib/next-lecture";
import { getUserActivity } from "@/lib/user-activity.functions";
import { cn } from "@/lib/utils";

const format = (options: Intl.DateTimeFormatOptions, timeZone = NYU_TIME_ZONE) => {
  const f = new Intl.DateTimeFormat("en-US", { timeZone, ...options });
  return (iso: string) => f.format(new Date(iso));
};
const dateTime = format({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const withYear = format({ month: "short", day: "numeric", year: "numeric" });
const time = format({ hour: "numeric", minute: "2-digit" });
const dayName = format({ weekday: "short", month: "short", day: "numeric" }, "UTC");

const YEAR_MS = 300 * 24 * 60 * 60 * 1000;
const when = (iso: string | null) =>
  !iso ? "Never" : Date.now() - Date.parse(iso) > YEAR_MS ? withYear(iso) : dateTime(iso);

/** Admin portal: how many people use LectureLoop, day by day, and when they last signed in. */
export function AdminActivitySection() {
  const fetchActivity = useServerFn(getUserActivity);
  const [day, setDay] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["admin-activity", day],
    queryFn: () => fetchActivity({ data: { day } }),
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });

  if (isError && !data)
    return (
      <div className="flex flex-wrap items-center gap-3" role="alert">
        <p className="text-muted-foreground">Couldn't load sign-ins.</p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );

  const onDay = day && data?.onDay ? new Map(data.onDay.map((r) => [r.user_id, r])) : null;
  const query = search.trim().toLowerCase();
  const people = data?.people.filter(
    (p) =>
      (!onDay || onDay.has(p.id)) &&
      (!query || `${p.name} ${p.email}`.toLowerCase().includes(query)),
  );
  const cell = "p-3 tabular-nums text-muted-foreground";
  const head = "bg-muted/40 text-xs uppercase tracking-widest text-muted-foreground";

  return (
    <div data-testid="admin-activity">
      <p className="text-sm text-muted-foreground">
        Active means they used LectureLoop, even if they were still signed in from before. Days and
        times are New York time.
      </p>
      {data && !data.tracking && (
        <p
          className="mt-4 rounded-lg border border-border/70 bg-muted/40 p-4 text-sm"
          data-testid="activity-setup"
        >
          Only sign-ins are shown for now. To count daily use, run{" "}
          <code className="break-all">supabase/migrations/20261224180000_user_activity.sql</code> in
          the Supabase SQL editor.
        </p>
      )}

      {data?.recordError && (
        <p
          className="mt-4 rounded-lg border border-destructive/50 p-4 text-sm"
          role="alert"
          data-testid="activity-error"
        >
          Daily use isn't being saved, so these numbers are too low.{" "}
          <code className="break-all">{data.recordError}</code>
        </p>
      )}

      <section className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-5" aria-label="Totals">
        {(
          [
            ["now", "Active now", data?.activeNow],
            ["today", "Active today", data?.activeToday],
            ["signed-in", "Signed in today", data?.signedInToday],
            ["7", "Active in 7 days", data?.active7],
            ["30", "Active in 30 days", data?.active30],
          ] as const
        ).map(([id, label, value]) => (
          <div
            key={id}
            className="surface-paper rounded-xl p-5 last:max-lg:col-span-2"
            data-testid={`activity-${id}`}
          >
            <p className="text-xs uppercase tracking-widest text-muted-foreground">{label}</p>
            <p className="mt-2 text-3xl tabular-nums">{isPending ? "…" : value}</p>
          </div>
        ))}
      </section>

      {!!data?.days.length && (
        <section className="mt-10">
          <h2 className="text-2xl">Day by day</h2>
          <p className="text-sm text-muted-foreground">Choose a day to see who was active.</p>
          <div className="mt-4 max-h-80 overflow-auto rounded-xl border border-border/70">
            <table className="w-full text-left text-sm" data-testid="activity-days">
              <thead className={cn(head, "sticky top-0 bg-muted")}>
                <tr>
                  <th className="p-3">Day</th>
                  <th className="p-3">Active</th>
                  <th className="p-3">Signed in</th>
                </tr>
              </thead>
              <tbody>
                {data.days.map((d) => (
                  <tr
                    key={d.day}
                    className={cn("border-t border-border/60", d.day === day && "bg-accent/50")}
                  >
                    <td className="px-1.5 py-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-pressed={d.day === day}
                        onClick={() => setDay(d.day === day ? null : d.day)}
                      >
                        {d.day === data.today ? "Today" : dayName(d.day)}
                      </Button>
                    </td>
                    <td className="p-3 tabular-nums">{d.active}</td>
                    <td className={cell}>{d.signedIn}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl">
              {!day
                ? "Everyone"
                : day === data?.today
                  ? "Active today"
                  : `Active on ${dayName(day)}`}
            </h2>
            <p className="text-sm text-muted-foreground" data-testid="activity-count">
              {people ? `${people.length} ${people.length === 1 ? "account" : "accounts"}` : "…"}
              {day && (
                <Button size="sm" variant="link" className="h-auto" onClick={() => setDay(null)}>
                  Show everyone
                </Button>
              )}
            </p>
          </div>
          <Input
            className="max-w-xs"
            placeholder="Search name or email"
            aria-label="Search name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="mt-4 overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="activity-people">
            <thead className={head}>
              <tr>
                <th className="p-3">Person</th>
                {onDay ? (
                  <>
                    <th className="p-3">First seen</th>
                    <th className="p-3">Last seen</th>
                    <th className="p-3">Signed in</th>
                  </>
                ) : (
                  <>
                    <th className="p-3">Last sign-in</th>
                    <th className="p-3">Last active</th>
                    {data?.tracking && <th className="p-3">Days active, last 30</th>}
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {people?.map((p) => {
                const r = onDay?.get(p.id);
                return (
                  <tr key={p.id} className="border-t border-border/60 align-top">
                    <td className="p-3">
                      <span className="flex flex-wrap items-center gap-2">
                        {p.name || "No name"}
                        {p.isAdmin && <Badge variant="outline">admin</Badge>}
                      </span>
                      <span className="break-all text-muted-foreground">{p.email}</span>
                    </td>
                    {r ? (
                      <>
                        <td className={cell}>{time(r.first_seen)}</td>
                        <td className={cell}>{time(r.last_seen)}</td>
                        <td className={cell}>
                          {r.signed_in_at ? time(r.signed_in_at) : "Already signed in"}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className={cell}>{when(p.lastSignIn)}</td>
                        <td className={cell}>{p.activeNow ? "Now" : when(p.lastActive)}</td>
                        {data?.tracking && <td className={cell}>{p.daysActive}</td>}
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!people?.length && (
            <p className="p-3 text-sm text-muted-foreground">
              {isPending ? "Loading…" : query ? "Nobody matches." : "Nobody yet."}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

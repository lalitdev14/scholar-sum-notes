import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { GraduationCap } from "lucide-react";
import { getTutorUsageToday } from "@/lib/admin.functions";

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * Admin Overview: read-only "Tutor usage today" (REQ-2026-12-22-tutor-token-cost-guard).
 * Limits are set in the Concept tutor section (or server env vars; see DEPLOYMENT.md).
 */
export function AdminTutorUsageCard() {
  const fetchUsage = useServerFn(getTutorUsageToday);
  const { data, isPending, isError } = useQuery({
    queryKey: ["admin-tutor-usage"],
    queryFn: () => fetchUsage(),
    staleTime: 30_000,
  });

  return (
    <section className="mt-10" data-testid="admin-tutor-usage">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-2xl">
          <GraduationCap className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          Tutor usage today
        </h2>
        {data && (
          <p className="text-xs text-muted-foreground">
            {data.day} (UTC){data.enabled ? "" : " · tutor turned off"}
          </p>
        )}
      </div>
      {isError ? (
        <p className="mt-4 text-sm text-muted-foreground" data-testid="admin-tutor-usage-error">
          Couldn't load tutor usage.
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {[
              { id: "tokens", label: "Tokens today", value: data ? fmt(data.totalTokens) : null },
              { id: "users", label: "Active users", value: data ? fmt(data.activeUsers) : null },
              {
                id: "global",
                label: "Site budget left",
                value: data
                  ? data.globalRemaining === null
                    ? "No cap"
                    : `${fmt(data.globalRemaining)} / ${fmt(data.globalBudget ?? 0)}`
                  : null,
              },
            ].map((s) => (
              <div
                key={s.id}
                className="surface-paper rounded-xl p-5"
                data-testid={`admin-tutor-${s.id}`}
              >
                <p className="text-xs uppercase tracking-widest text-muted-foreground">{s.label}</p>
                <p className="mt-2 break-words text-2xl tabular-nums">
                  {isPending ? "…" : s.value}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-4 overflow-hidden rounded-lg border border-border/70">
            <p className="border-b border-border/70 px-4 py-2 text-xs uppercase tracking-widest text-muted-foreground">
              Top users by tokens
            </p>
            {data?.top.length ? (
              <ol data-testid="admin-tutor-top">
                {data.top.map((u, i) => (
                  <li
                    key={u.userId}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border/50 px-4 py-2.5 text-sm last:border-b-0"
                  >
                    <span className="min-w-0 break-words">
                      <span className="mr-2 text-muted-foreground">{i + 1}.</span>
                      {u.name || "Unnamed user"}
                      {u.email && <span className="text-muted-foreground"> · {u.email}</span>}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {fmt(u.tokens)} tokens · {u.messages}{" "}
                      {u.messages === 1 ? "message" : "messages"}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="px-4 py-3 text-sm text-muted-foreground">
                {isPending ? "Loading…" : "No tutor use yet today."}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

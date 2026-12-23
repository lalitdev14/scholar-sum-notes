import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Check, Crown, X } from "lucide-react";
import { getProPlans, handleProRequest, setUserPlan } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TRIAL_MIGRATION_FILE } from "@/lib/missing-migration";
import { FREE_SUMMARIES_PER_WEEK, TRIAL_DAYS } from "@/lib/plan-usage";
import { friendlyError } from "@/lib/utils";
import { adminErrorToast, useStepUp } from "@/components/admin/AdminStepUp";

/**
 * Admin: students asking for Pro (approve / decline), the members given Pro (remove) and, apart
 * from them, the new accounts on the free trial (end it).
 */
export function ProPlansAdmin() {
  const queryClient = useQueryClient();
  const fetchPlans = useServerFn(getProPlans);
  const handle = useServerFn(handleProRequest);
  const setPlan = useServerFn(setUserPlan);
  const stepUp = useStepUp();

  const { data, isPending, error } = useQuery({
    queryKey: ["admin-pro-plans"],
    queryFn: () => fetchPlans(),
    retry: false,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-pro-plans"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-audit-log"] });
  };

  const decide = useMutation({
    mutationFn: (v: { id: string; approve: boolean }) => stepUp(() => handle({ data: v })),
    onSuccess: (_r, v) => {
      toast.success(v.approve ? "Pro turned on" : "Request declined");
      refresh();
    },
    onError: (e: Error) => adminErrorToast(e, "Could not update the request."),
  });
  const remove = useMutation({
    mutationFn: (userId: string) => stepUp(() => setPlan({ data: { userId, plan: "free" } })),
    onSuccess: () => {
      toast.success("Moved to Free");
      refresh();
    },
    onError: (e: Error) => adminErrorToast(e, "Could not change the plan."),
  });

  const who = (p: { name: string; email: string }) => (
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-medium">{p.name || p.email || "Student"}</p>
      {p.name && p.email && <p className="truncate text-xs text-muted-foreground">{p.email}</p>}
    </div>
  );

  return (
    <section className="surface-paper mt-10 rounded-xl p-6" aria-labelledby="pro-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="pro-heading" className="flex items-center gap-2 text-2xl">
          <Crown className="h-5 w-5 text-amber-500" /> Pro plan
        </h2>
        {!!data?.requests.length && <Badge>{data.requests.length} waiting</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Free includes {FREE_SUMMARIES_PER_WEEK} AI summaries a week. Students ask for Pro from the
        app; approve them here. Pro you give has no end date.
      </p>
      {data?.missingFile && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm"
          data-testid="plans-migration-notice"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Run <code className="break-all">{data.missingFile}</code> in the Supabase SQL editor.{" "}
            {data.missingFile === TRIAL_MIGRATION_FILE
              ? "Until then new accounts don't get the Pro trial. Everything else works as before."
              : "Until then every student is on Free and nobody can ask for Pro."}
          </p>
        </div>
      )}

      {error ? (
        <p className="mt-4 text-sm text-destructive">
          {friendlyError(error, "Couldn't load the plans. Please try again.")}
        </p>
      ) : data?.missingFile && data.missingFile !== TRIAL_MIGRATION_FILE ? null : isPending ? (
        <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="mt-5 grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Requests
            </h3>
            {data?.requests.length ? (
              <ul
                className="mt-2 divide-y divide-border rounded-lg border"
                data-testid="pro-requests"
              >
                {data.requests.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 p-3">
                    {who(r)}
                    <span className="hidden text-xs text-muted-foreground sm:inline">
                      {new Date(r.createdAt).toLocaleDateString()}
                    </span>
                    <Button
                      size="sm"
                      onClick={() => decide.mutate({ id: r.id, approve: true })}
                      disabled={decide.isPending}
                      aria-label={`Approve Pro for ${r.name || r.email}`}
                    >
                      <Check className="mr-1 h-4 w-4" /> Approve
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      onClick={() => decide.mutate({ id: r.id, approve: false })}
                      disabled={decide.isPending}
                      aria-label={`Decline Pro for ${r.name || r.email}`}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No requests waiting.</p>
            )}
          </div>
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Pro members ({data?.pro.length ?? 0})
            </h3>
            {data?.pro.length ? (
              <ul
                className="mt-2 divide-y divide-border rounded-lg border"
                data-testid="pro-members"
              >
                {data.pro.map((m) => (
                  <li key={m.userId} className="flex items-center gap-2 p-3">
                    {who(m)}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => remove.mutate(m.userId)}
                      disabled={remove.isPending}
                      aria-label={`Move ${m.name || m.email} back to Free`}
                    >
                      Remove Pro
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No Pro members yet.</p>
            )}
          </div>
          {data?.trials && (
            <div className="md:col-span-2" data-testid="pro-trials">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Free trials running ({data.trials.count})
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                New accounts have Pro for their first {TRIAL_DAYS} days, then move to Free by
                themselves. They aren't counted as Pro members.
              </p>
              {data.trials.shown.length > 0 && (
                <ul className="mt-2 divide-y divide-border rounded-lg border">
                  {data.trials.shown.map((t) => (
                    <li key={t.userId} className="flex items-center gap-2 p-3">
                      {who(t)}
                      <span className="shrink-0 text-xs text-muted-foreground">
                        Ends {new Date(t.endsAt).toLocaleDateString()}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => remove.mutate(t.userId)}
                        disabled={remove.isPending}
                        aria-label={`End the trial of ${t.name || t.email}`}
                      >
                        End trial
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {data.trials.count > data.trials.shown.length && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Showing the {data.trials.shown.length} that end first.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

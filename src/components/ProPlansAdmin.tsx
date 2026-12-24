import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Check, Crown, X } from "lucide-react";
import { getProPlans, handleProRequest, setUserPlan } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PLUS_MIGRATION_FILE, TRIAL_MIGRATION_FILE } from "@/lib/missing-migration";
import { PLANS, type PaidPlan, type PlanTier } from "@/lib/plan-constants";
import { FREE_SUMMARIES_PER_WEEK, TRIAL_DAYS } from "@/lib/plan-usage";
import { friendlyError } from "@/lib/utils";
import { adminErrorToast, useStepUp } from "@/components/admin/AdminStepUp";

/**
 * Admin: students asking for Pro or Pro Plus (approve / decline), the members given one of them
 * (change or remove) and, apart from them, the new accounts on the free trial (end it).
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
    mutationFn: ({ id, approve }: { id: string; approve: boolean; plan: PaidPlan }) =>
      stepUp(() => handle({ data: { id, approve } })),
    onSuccess: (_r, v) => {
      toast.success(v.approve ? `${PLANS[v.plan].name} turned on` : "Request declined");
      refresh();
    },
    onError: (e: Error) => adminErrorToast(e, "Could not update the request."),
  });
  const move = useMutation({
    mutationFn: (v: { userId: string; plan: PlanTier }) => stepUp(() => setPlan({ data: v })),
    onSuccess: (_r, v) => {
      toast.success(`Moved to ${PLANS[v.plan].name}`);
      refresh();
    },
    onError: (e: Error) => adminErrorToast(e, "Could not change the plan."),
  });

  // Wide enough to read a name: what follows it moves to the next line instead.
  const who = (p: { name: string; email: string }) => (
    <div className="min-w-32 flex-1">
      <p className="truncate text-sm font-medium">{p.name || p.email || "Student"}</p>
      {p.name && p.email && <p className="truncate text-xs text-muted-foreground">{p.email}</p>}
    </div>
  );

  const planBadge = (plan: PaidPlan) => (
    <Badge variant={plan === "pro_plus" ? "default" : "secondary"} className="shrink-0">
      {PLANS[plan].name}
    </Badge>
  );
  const moveButton = (
    m: { userId: string; name: string; email: string },
    plan: PlanTier,
    className: string,
  ) => (
    <Button
      size="sm"
      variant="outline"
      className={className}
      onClick={() => move.mutate({ userId: m.userId, plan })}
      disabled={move.isPending}
      aria-label={`Move ${m.name || m.email} to ${PLANS[plan].name}`}
    >
      Move to {PLANS[plan].name}
    </Button>
  );
  // Pro Plus can be given once its SQL file has run.
  const proPlus = !data?.missingFile;

  return (
    <section className="surface-paper mt-10 rounded-xl p-6" aria-labelledby="pro-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="pro-heading" className="flex items-center gap-2 text-2xl">
          <Crown className="h-5 w-5 text-amber-500" /> Pro plans
        </h2>
        {!!data?.requests.length && <Badge>{data.requests.length} waiting</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Free includes {FREE_SUMMARIES_PER_WEEK} AI summaries a week. Students ask for Pro or Pro
        Plus from the app; approve them here. A plan you give has no end date.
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
              : data.missingFile === PLUS_MIGRATION_FILE
                ? "Until then nobody can ask for Pro Plus or get it. Everything else works as before."
                : "Until then every student is on Free and nobody can ask for Pro."}
          </p>
        </div>
      )}

      {error ? (
        <p className="mt-4 text-sm text-destructive">
          {friendlyError(error, "Couldn't load the plans. Please try again.")}
        </p>
      ) : data?.missingFile &&
        data.missingFile !== TRIAL_MIGRATION_FILE &&
        data.missingFile !== PLUS_MIGRATION_FILE ? null : isPending ? (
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
                  <li key={r.id} className="flex flex-wrap items-center gap-2 p-3">
                    {who(r)}
                    {planBadge(r.plan)}
                    <div className="flex items-center gap-2">
                      <span className="hidden text-xs text-muted-foreground sm:inline">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </span>
                      <Button
                        size="sm"
                        onClick={() => decide.mutate({ id: r.id, approve: true, plan: r.plan })}
                        disabled={decide.isPending}
                        aria-label={`Approve ${PLANS[r.plan].name} for ${r.name || r.email}`}
                      >
                        <Check className="mr-1 h-4 w-4" /> Approve
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => decide.mutate({ id: r.id, approve: false, plan: r.plan })}
                        disabled={decide.isPending}
                        aria-label={`Decline ${PLANS[r.plan].name} for ${r.name || r.email}`}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No requests waiting.</p>
            )}
          </div>
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Members ({data?.members.length ?? 0})
            </h3>
            {data?.members.length ? (
              <ul
                className="mt-2 divide-y divide-border rounded-lg border"
                data-testid="pro-members"
              >
                {data.members.map((m) => (
                  <li key={m.userId} className="flex flex-wrap items-center gap-2 p-3">
                    {who(m)}
                    {planBadge(m.plan)}
                    <div className="flex gap-2 max-sm:w-full">
                      {proPlus &&
                        moveButton(m, m.plan === "pro_plus" ? "pro" : "pro_plus", "max-sm:flex-1")}
                      {moveButton(m, "free", "max-sm:flex-1")}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No members yet.</p>
            )}
          </div>
          {data?.trials && (
            <div className="md:col-span-2" data-testid="pro-trials">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Free trials running ({data.trials.count})
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                New accounts have Pro for their first {TRIAL_DAYS} days, then move to Free by
                themselves. They aren't counted as members.
              </p>
              {data.trials.shown.length > 0 && (
                <ul className="mt-2 divide-y divide-border rounded-lg border">
                  {data.trials.shown.map((t) => (
                    <li key={t.userId} className="flex flex-wrap items-center gap-2 p-3">
                      {who(t)}
                      <span className="shrink-0 text-xs text-muted-foreground">
                        Ends {new Date(t.endsAt).toLocaleDateString()}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => move.mutate({ userId: t.userId, plan: "free" })}
                        disabled={move.isPending}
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

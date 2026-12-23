import type { ReactNode } from "react";
import { Check, Crown } from "lucide-react";
import { PLANS, usePlanLimits } from "@/lib/plan";
import type { PlanTier } from "@/lib/plan-constants";
import { planFeatures } from "@/lib/plan-limits";
import { cn } from "@/lib/utils";

const ALL_PLANS: readonly PlanTier[] = ["free", "pro", "pro_plus"];

/** The plans side by side. `actions` renders the button under each card. */
export function PlanCards({
  plans = ALL_PLANS,
  current,
  onTrial = false,
  actions,
  compact = false,
}: {
  /** Which plans to show, in this order. */
  plans?: readonly PlanTier[];
  current?: PlanTier | undefined;
  /** Pro comes from the new-account trial. */
  onTrial?: boolean;
  actions?: Partial<Record<PlanTier, ReactNode>>;
  compact?: boolean;
}) {
  const features = planFeatures(usePlanLimits().data);
  return (
    <div
      className={cn(
        "grid gap-4",
        plans.length > 2
          ? // One column of readable width on phones, three equal ones from tablets up.
            "mx-auto max-w-md md:max-w-none md:grid-cols-3 lg:gap-6"
          : "sm:grid-cols-2",
      )}
      data-testid="plan-cards"
    >
      {plans.map((key) => {
        const plan = PLANS[key];
        const paid = key !== "free";
        return (
          <div
            key={key}
            className={cn(
              "relative flex min-w-0 flex-col rounded-xl border p-5",
              paid
                ? "border-primary/40 bg-primary/[0.04] shadow-sm"
                : "border-border bg-background",
            )}
            aria-label={`${plan.name} plan`}
            role="group"
            data-testid={`plan-card-${key}`}
          >
            {current === key && (
              <span className="absolute right-3 top-3 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {key === "pro" && onTrial ? "Your trial" : "Your plan"}
              </span>
            )}
            <p className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wider">
              {paid && <Crown className="h-4 w-4 text-amber-500" />}
              {plan.name}
            </p>
            <p className={cn("mt-2", compact ? "text-2xl" : "text-3xl")}>
              <span className="font-semibold">{plan.price}</span>{" "}
              <span className="text-sm text-muted-foreground">{plan.period}</span>
            </p>
            <ul className="mt-4 space-y-2 text-sm">
              {features[key].map((f) => (
                <li key={f} className="flex gap-2">
                  <Check
                    className={cn(
                      "mt-0.5 h-4 w-4 shrink-0",
                      paid ? "text-primary" : "text-muted-foreground",
                    )}
                  />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            {actions?.[key] && <div className="mt-auto pt-5">{actions[key]}</div>}
          </div>
        );
      })}
    </div>
  );
}

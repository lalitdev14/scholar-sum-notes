import { Link } from "@tanstack/react-router";
import { Crown } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { JoinPlan } from "@/components/JoinPlan";
import { PlanCards } from "@/components/PlanCards";
import { freeSummariesLeft, usePlan } from "@/lib/plan";
import { FREE_SUMMARIES_PER_WEEK } from "@/lib/plan-usage";

/**
 * The Pro upgrade page, shown when a Free student asks for an AI summary. Pro Plus has the same
 * summaries as Pro, so it is only on the Plans page.
 * "Continue with Free" goes ahead within the Free limits; "Join Pro" upgrades.
 */
export function UpgradeDialog({
  open,
  onOpenChange,
  onContinueFree,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Runs the summary on the Free plan. */
  onContinueFree?: () => void;
}) {
  const { data: plan } = usePlan(open);
  const left = freeSummariesLeft(plan);
  const perWeek = plan?.freeSummariesPerWeek ?? FREE_SUMMARIES_PER_WEEK;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-2xl">
            <Crown className="h-5 w-5 text-amber-500" /> Upgrade to Pro
          </DialogTitle>
          <DialogDescription>
            {left === 0
              ? `You've used your ${perWeek} free AI summaries this week. They reset on Monday, or join Pro for unlimited summaries.`
              : `Free includes ${perWeek} AI summaries a week${left !== null ? ` (${left} left)` : ""}. Pro has no weekly limit.`}
          </DialogDescription>
        </DialogHeader>
        <PlanCards
          plans={["free", "pro"]}
          current={plan?.tier}
          onTrial={!!plan?.trialEndsAt}
          compact
          actions={{
            free:
              left === null ? null : left > 0 ? (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    onOpenChange(false);
                    onContinueFree?.();
                  }}
                >
                  Continue with Free · {left} left
                </Button>
              ) : (
                <Button variant="outline" className="w-full" disabled>
                  Free summaries used · resets Monday
                </Button>
              ),
            pro: <JoinPlan target="pro" plan={plan} />,
          }}
        />
        <p className="text-xs text-muted-foreground">
          <Link to="/plans" className="underline" onClick={() => onOpenChange(false)}>
            Compare plans
          </Link>
        </p>
      </DialogContent>
    </Dialog>
  );
}

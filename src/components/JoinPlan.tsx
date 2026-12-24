import { useState } from "react";
import { Crown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PLANS, trialLabel, useRequestPlan, type MyPlan } from "@/lib/plan";
import type { PaidPlan } from "@/lib/plan-constants";
import { friendlyError } from "@/lib/utils";

/** What goes under a paid plan's card for a signed-in student: ask for it, or where that stands. */
export function JoinPlan({ target, plan }: { target: PaidPlan; plan: MyPlan | null | undefined }) {
  const requestPlan = useRequestPlan();
  const [sending, setSending] = useState(false);
  const [comingSoon, setComingSoon] = useState(false);
  const { name } = PLANS[target];
  const trial = target === "pro" ? trialLabel(plan) : null;
  const requested = plan?.requestedPlan;

  async function join() {
    if (!plan?.canRequestPro) {
      setComingSoon(true);
      toast("Pro is coming soon! Keep using Free for now.");
      return;
    }
    setSending(true);
    try {
      if (await requestPlan(target))
        toast.success(`Request sent! An admin will switch you to ${name} soon.`);
      else toast("You already have a request waiting.");
    } catch (err) {
      toast.error(friendlyError(err, "Could not send your request. Please try again."));
    } finally {
      setSending(false);
    }
  }

  if (plan?.tier === target && !trial)
    return <p className="text-sm font-medium text-primary">You're on {name}. Thank you!</p>;
  if (plan?.tier === "pro_plus")
    return <p className="text-sm text-muted-foreground">Included in your Pro Plus plan.</p>;

  // Pro Plus isn't offered until the database knows it.
  const unavailable = comingSoon || (target === "pro_plus" && !!plan && !plan.canRequestProPlus);
  return (
    <>
      {trial && (
        <p className="mb-3 text-sm font-medium text-primary" data-testid="trial-left">
          {trial}
        </p>
      )}
      {requested ? (
        <Button
          className="w-full"
          variant={requested === target ? "default" : "outline"}
          disabled
          data-testid={`request-${target}`}
        >
          {requested === target
            ? "Request sent · waiting for approval"
            : `You've asked for ${PLANS[requested].name}`}
        </Button>
      ) : unavailable ? (
        <Button className="w-full" disabled>
          {name} is coming soon
        </Button>
      ) : (
        <Button className="w-full" onClick={() => void join()} disabled={sending || !plan}>
          {sending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Crown className="mr-2 h-4 w-4" />
          )}
          {trial ? "Keep Pro after the trial" : `Join ${name}`}
        </Button>
      )}
    </>
  );
}

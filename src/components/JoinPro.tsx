import { useState } from "react";
import { Crown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { trialLabel, useRequestPro, type MyPlan } from "@/lib/plan";
import { friendlyError } from "@/lib/utils";

/** What goes under the Pro card for a signed-in student: ask for Pro, or where that stands. */
export function JoinPro({ plan }: { plan: MyPlan | null | undefined }) {
  const requestPro = useRequestPro();
  const [sending, setSending] = useState(false);
  const [comingSoon, setComingSoon] = useState(false);
  const trial = trialLabel(plan);

  async function join() {
    if (!plan?.canRequestPro) {
      setComingSoon(true);
      toast("Pro is coming soon! Keep using Free for now.");
      return;
    }
    setSending(true);
    try {
      await requestPro();
      toast.success("Request sent! An admin will switch you to Pro soon.");
    } catch (err) {
      toast.error(friendlyError(err, "Could not send your request. Please try again."));
    } finally {
      setSending(false);
    }
  }

  if (plan?.plan === "pro" && !trial)
    return <p className="text-sm font-medium text-primary">You're on Pro. Thank you!</p>;
  return (
    <>
      {trial && (
        <p className="mb-3 text-sm font-medium text-primary" data-testid="trial-left">
          {trial}
        </p>
      )}
      {plan?.proRequested ? (
        <Button className="w-full" disabled>
          Request sent · waiting for approval
        </Button>
      ) : comingSoon ? (
        <Button className="w-full" disabled>
          Pro is coming soon
        </Button>
      ) : (
        <Button className="w-full" onClick={() => void join()} disabled={sending}>
          {sending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Crown className="mr-2 h-4 w-4" />
          )}
          {trial ? "Keep Pro after the trial" : "Join Pro"}
        </Button>
      )}
    </>
  );
}

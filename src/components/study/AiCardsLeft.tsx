import { Link } from "@tanstack/react-router";
import { useStudyAccess } from "@/hooks/useStudyAccess";
import { aiCardsLeft } from "@/lib/study-settings";
import { cn } from "@/lib/utils";

const PlansLink = () => (
  <Link to="/plans" className="font-semibold text-bold-violet-text underline underline-offset-2">
    See plans
  </Link>
);

/** Free plan: how many cards can still be made with AI today. Nothing for Pro. */
export function AiCardsLeft({ className }: { className?: string }) {
  const { access } = useStudyAccess();
  const left = aiCardsLeft(access);
  if (left === null) return null;
  const limit = access?.dailyLimit ?? 0;
  const cards = (n: number) => `${n} AI ${n === 1 ? "card" : "cards"}`;
  return (
    <p
      role="status"
      className={cn("max-w-2xl text-sm text-bold-text", className)}
      data-testid="ai-cards-left"
    >
      {limit === 0 ? (
        <>
          Making cards with AI is part of Pro. You can still write your own. <PlansLink />
        </>
      ) : left > 0 ? (
        <>
          <span className="font-semibold text-bold-ink">{cards(left)} left today.</span> Cards you
          write yourself have no limit.
        </>
      ) : (
        <>
          <span className="font-semibold text-bold-ink">You've used today's {cards(limit)}.</span>{" "}
          You get {limit === 1 ? "another one" : `${limit} more`} after midnight UTC. Pro gives you
          many more. <PlansLink />
        </>
      )}
    </p>
  );
}

import { BetaTag, BETA_LOGO_LABEL } from "@/components/BetaTag";
import { PLANS, usePlan } from "@/lib/plan";
import { cn } from "@/lib/utils";

/**
 * The pill after the wordmark in the signed-in header: "Pro" (the trial too) or "Pro Plus" for
 * members, "Beta" for everyone else. `logoLabel` is the accessible name of the logo link.
 */
export function useHeaderTag() {
  const { data: plan, isPending } = usePlan();
  const tier = plan?.tier ?? "free";
  if (tier === "free")
    return {
      logoLabel: BETA_LOGO_LABEL,
      // Keeps its room until the plan is known, so members don't see "Beta" first.
      tag: <BetaTag className={cn(isPending && "invisible")} />,
    };
  const { name } = PLANS[tier];
  return {
    logoLabel: `LectureLoop ${name}, home`,
    tag: (
      <span
        title={plan?.trialEndsAt ? `You're on the ${name} trial` : `You're on ${name}`}
        data-testid="plan-tag"
        // Pro is the university colour, Pro Plus is sparkling gold (styles.css).
        className={cn(
          "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-1 font-sans text-[10px] font-bold uppercase leading-none tracking-wider",
          tier === "pro_plus"
            ? "plan-tag-gold"
            : "bg-[var(--home-accent)] text-white dark:text-[#1c1300]",
        )}
      >
        {tier === "pro_plus" ? (
          <>
            Pro
            {/* Bigger than the letters without making the pill taller. */}
            <span className="relative -top-px -my-1 text-[15px] font-bold leading-none tracking-normal">
              +
            </span>
          </>
        ) : (
          name
        )}
      </span>
    ),
  };
}

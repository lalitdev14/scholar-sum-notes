import { BetaTag, BETA_LOGO_LABEL } from "@/components/BetaTag";
import { PLANS, useApprovedTier } from "@/lib/plan";
import { cn } from "@/lib/utils";

/**
 * The pill after the wordmark in the signed-in header: "Pro" or "Pro Plus" for accounts an
 * admin gave that plan, "Beta" for everyone else: also on the trial, while a request waits, and
 * for admins without a plan of their own. `logoLabel` is the accessible name of the logo link.
 */
export function useHeaderTag() {
  const { data: tier = "free", isPending } = useApprovedTier();
  if (tier === "free")
    return {
      logoLabel: BETA_LOGO_LABEL,
      // Keeps its room until the plan is known, so members don't see "Beta" first.
      tag: <BetaTag tone="onDark" className={cn(isPending && "invisible")} />,
    };
  const { name } = PLANS[tier];
  return {
    logoLabel: `LectureLoop ${name}, home`,
    tag: (
      <span
        title={`You're on ${name}`}
        data-testid="plan-tag"
        // Pro is white, Pro Plus is sparkling gold (styles.css). Dark text reads on both.
        className={cn(
          "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-1 font-sans text-[10px] font-bold uppercase leading-none tracking-wider",
          tier === "pro_plus" ? "plan-tag-gold" : "bg-white text-[#1c1300]",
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

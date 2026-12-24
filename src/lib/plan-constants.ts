/** `pro_plus` has everything `pro` has, with higher tutor and Study limits. */
export type PlanTier = "free" | "pro" | "pro_plus";
/** The plans a student can ask for. */
export type PaidPlan = Exclude<PlanTier, "free">;

export const PLANS = {
  free: { name: "Free", price: "$0", period: "forever" },
  pro: { name: "Pro", price: "$4.99", period: "per month" },
  pro_plus: { name: "Pro Plus", price: "$9.99", period: "per month" },
} as const satisfies Record<PlanTier, { name: string; price: string; period: string }>;

/** Error message prefix the server uses when a Free student needs Pro for a summary. */
export const PRO_REQUIRED = "PRO_REQUIRED:";

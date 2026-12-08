import { cn } from "@/lib/utils";

export const BETA_TOOLTIP = "LectureLoop is in beta — features may change";

/** Accessible name for a logo link that carries the beta tag. */
export const BETA_LOGO_LABEL = "LectureLoop beta, home";

type BetaTagProps = {
  /** "onDark" for the purple app bar and dark ink headers; "default" follows the theme. */
  tone?: "default" | "onDark";
  className?: string;
};

/** Compact "Beta" pill shown right after the LectureLoop wordmark. */
export function BetaTag({ tone = "default", className }: BetaTagProps) {
  return (
    <span
      title={BETA_TOOLTIP}
      data-testid="beta-tag"
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase leading-none tracking-wider",
        tone === "onDark"
          ? "border border-white/50 bg-white/15 text-white"
          : "border border-primary/30 bg-primary/10 text-primary dark:border-primary/50 dark:bg-primary/15",
        className,
      )}
    >
      Beta
    </span>
  );
}

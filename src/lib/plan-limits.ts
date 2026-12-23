/** What each plan includes, in words. The numbers come from the settings and shared constants. */
import { FREE_SUMMARIES_PER_WEEK, PRO_SUMMARIES_PER_DAY, TRIAL_DAYS } from "@/lib/plan-usage";
import { MAX_NEW_CARDS } from "@/lib/study-content";

export type PlanLimits = {
  /** Concept tutor messages a day; null while the tutor is off. */
  tutor: { free: number; pro: number } | null;
  /** Study mode; null while it is off for students. `freeUnit`: what the Free number counts. */
  study: { free: number; pro: number; freeUnit: "cards" | "generations" } | null;
  /** New accounts get the Pro trial. */
  trial: boolean;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const times = (n: number) => (n === 1 ? "once a day" : `${n} times a day`);

function freeStudyLine({ free, freeUnit }: NonNullable<PlanLimits["study"]>): string {
  if (freeUnit === "generations")
    return `Study mode: make cards or practice tests with AI ${times(free)}`;
  if (free === 0) return "Study mode: write and review your own cards";
  return `Study mode: ${plural(free, "AI card")} a day, and your own cards without limit`;
}

/** Without `limits` (still loading, or it failed) only the lines that are always true. */
export function planFeatures(limits: PlanLimits | undefined): Record<"free" | "pro", string[]> {
  const { tutor, study, trial } = limits ?? { tutor: null, study: null, trial: false };
  return {
    free: [
      "Typed and handwritten notes for every class",
      "Lecture slides, bookmarks and notebooks",
      "Handwriting, slide and audio AI tools",
      `${FREE_SUMMARIES_PER_WEEK} AI note summaries a week`,
      ...(tutor ? [`Concept tutor: ${plural(tutor.free, "message")} a day`] : []),
      ...(study ? [freeStudyLine(study)] : []),
    ],
    pro: [
      "Everything in Free",
      `Unlimited AI note summaries (up to ${PRO_SUMMARIES_PER_DAY} a day)`,
      ...(tutor ? [`Concept tutor: ${plural(tutor.pro, "message")} a day`] : []),
      ...(study
        ? [
            `Study mode: make cards (up to ${MAX_NEW_CARDS} at a time) or practice tests with AI ${times(study.pro)}`,
          ]
        : []),
      ...(trial ? [`Free for the first ${TRIAL_DAYS} days of a new account`] : []),
      "Support the students building LectureLoop",
    ],
  };
}

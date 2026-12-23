import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Crown, X } from "lucide-react";
import { trialDaysLeft, usePlan } from "@/lib/plan";

const DISMISSED_KEY = "lectureloop:trial-note-dismissed";

/** The end time identifies the trial, so another account on this device still gets its note. */
function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

/** Dashboard: a note in the last two days of the Pro trial, until it is closed. */
export function TrialNote() {
  const { data: plan } = usePlan();
  const [dismissed, setDismissed] = useState(readDismissed);
  const days = trialDaysLeft(plan);
  const ends = plan?.trialEndsAt ?? null;
  if (days === null || days > 2 || dismissed === ends) return null;

  function dismiss() {
    setDismissed(ends);
    try {
      localStorage.setItem(DISMISSED_KEY, ends ?? "");
    } catch {
      /* blocked storage: closed until the page is opened again */
    }
  }

  return (
    <aside
      aria-label="Pro trial"
      className="mb-8 flex w-fit max-w-full items-start gap-2.5 rounded-xl bg-bold-hover py-2 pl-4 pr-2 text-sm text-bold-body"
      data-testid="trial-note"
    >
      <Crown className="mt-2 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
      <p className="py-1.5">
        <span className="font-semibold text-bold-ink">
          Your Pro trial ends {days === 1 ? "in less than a day" : `in ${days} days`}.
        </span>{" "}
        After that you're on Free, with all your notes, cards and summaries.{" "}
        <Link
          to="/plans"
          className="font-semibold text-bold-violet-text underline underline-offset-2"
        >
          See plans
        </Link>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Close the trial note"
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-bold-subtle outline-none hover:text-bold-ink focus-visible:ring-2 focus-visible:ring-[#6d4aff] max-sm:h-11 max-sm:w-11"
        data-testid="trial-note-close"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </aside>
  );
}

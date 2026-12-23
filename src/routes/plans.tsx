import { createFileRoute, Link } from "@tanstack/react-router";
import { BetaTag, BETA_LOGO_LABEL } from "@/components/BetaTag";
import { useEffect, useState } from "react";
import { GraduationCap } from "lucide-react";
import { AuthenticatedHeader } from "@/components/AuthenticatedHeader";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";
import { JoinPro } from "@/components/JoinPro";
import { PlanCards } from "@/components/PlanCards";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { freeSummariesLeft, trialLabel, usePlan, usePlanLimits } from "@/lib/plan";
import { TRIAL_DAYS } from "@/lib/plan-usage";

export const Route = createFileRoute("/plans")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Plans — LectureLoop" },
      {
        name: "description",
        content:
          "LectureLoop is free for every student. Pro adds unlimited AI summaries of your class notes.",
      },
    ],
  }),
  component: PlansPage,
});

function PlansPage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => active && setSignedIn(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSignedIn(!!s));
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);
  const { data: plan } = usePlan(signedIn === true);
  const left = freeSummariesLeft(plan);

  const trial = trialLabel(plan);
  const trials = usePlanLimits().data?.trial;

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {signedIn ? (
        <AuthenticatedHeader />
      ) : (
        <header className="mx-auto flex w-full max-w-[100rem] items-center justify-between px-4 py-6 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-6 lg:px-10 xl:px-16">
          <Link
            to="/"
            className="flex items-center gap-2 max-sm:min-h-10"
            aria-label={BETA_LOGO_LABEL}
          >
            <GraduationCap className="h-5 w-5" />
            <span className="font-display text-xl">LectureLoop</span>
            <BetaTag />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle className="text-foreground hover:bg-muted focus-visible:outline-ring" />
            <Button asChild variant="outline" size="sm">
              <Link to="/auth">Sign in</Link>
            </Button>
          </div>
        </header>
      )}
      <main className="mx-auto w-full max-w-[100rem] flex-1 px-4 py-14 sm:px-6 sm:py-20 lg:px-10 xl:px-16 min-[87.5rem]:max-w-4xl min-[87.5rem]:px-6">
        <p className="text-center text-xs uppercase tracking-[0.25em] text-muted-foreground">
          Plans
        </p>
        <h1 className="mt-4 text-center text-4xl sm:text-5xl">
          Free for every student. <span className="italic">Pro</span> when you need more.
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-center text-muted-foreground">
          Notes, handwriting, slides and notebooks are free. Pro removes the weekly limit on AI
          summaries of your notes.
          {trials && !signedIn && ` New accounts start with ${TRIAL_DAYS} days of Pro, free.`}
        </p>
        {signedIn && trial && (
          <p className="mt-6 text-center text-sm" data-testid="plan-trial">
            <strong>{trial}.</strong> After that you're on Free, with all your notes, cards and
            summaries.
          </p>
        )}
        {signedIn && plan && left !== null && (
          <p className="mt-6 text-center text-sm" data-testid="plan-usage">
            You're on <strong>Free</strong>: {left} of {plan.freeSummariesPerWeek} AI summaries left
            this week (resets Monday).
          </p>
        )}
        <div className="mt-10">
          <PlanCards
            current={signedIn ? plan?.plan : undefined}
            onTrial={trial !== null}
            action={
              signedIn ? (
                <JoinPro plan={plan} />
              ) : (
                <Button asChild className="w-full">
                  <Link to="/auth">Sign in to join Pro</Link>
                </Button>
              )
            }
            freeAction={
              <Button asChild variant="outline" className="w-full">
                <Link to={signedIn ? "/dashboard" : "/auth"}>
                  {signedIn ? "Continue with Free" : "Get started free"}
                </Link>
              </Button>
            }
          />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

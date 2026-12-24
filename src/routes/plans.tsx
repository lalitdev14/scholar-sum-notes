import { BrandMark } from "@/components/BrandMark";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BetaTag, BETA_LOGO_LABEL } from "@/components/BetaTag";
import { useEffect, useState } from "react";
import { AuthenticatedHeader } from "@/components/AuthenticatedHeader";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SiteFooter } from "@/components/SiteFooter";
import { JoinPlan } from "@/components/JoinPlan";
import { PlanCards } from "@/components/PlanCards";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { freeSummariesLeft, trialLabel, usePlan, usePlanLimits } from "@/lib/plan";
import { proPlusAdds } from "@/lib/plan-limits";
import { TRIAL_DAYS } from "@/lib/plan-usage";

export const Route = createFileRoute("/plans")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "Plans — LectureLoop" },
      {
        name: "description",
        content:
          "LectureLoop is free for every student. Pro and Pro Plus give you more AI help with your class notes.",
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
  const { data: limits } = usePlanLimits();
  const adds = proPlusAdds(limits);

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
            <BrandMark className="h-5 w-7 shrink-0 text-primary" />
            <span className="text-xl font-bold tracking-tight">LectureLoop</span>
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
      <main className="mx-auto w-full max-w-[100rem] flex-1 px-4 py-14 sm:px-6 sm:py-20 lg:px-10 xl:px-16 min-[87.5rem]:max-w-6xl min-[87.5rem]:px-6">
        <p className="text-center text-xs uppercase tracking-[0.25em] text-muted-foreground">
          Plans
        </p>
        <h1 className="mt-4 text-center text-4xl sm:text-5xl">
          Free for every student. <span className="italic">Pro</span> when you need more.
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-center text-muted-foreground">
          Notes, handwriting, slides and notebooks are free. Pro removes the weekly limit on AI
          summaries of your notes.
          {adds && ` Pro Plus gives you more of ${adds} every day.`}
          {limits?.trial &&
            !signedIn &&
            ` New accounts start with ${TRIAL_DAYS} days of Pro, free.`}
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
            current={signedIn ? plan?.tier : undefined}
            onTrial={trial !== null}
            actions={{
              free: (
                <Button asChild variant="outline" className="w-full">
                  <Link to={signedIn ? "/dashboard" : "/auth"}>
                    {signedIn ? "Continue with Free" : "Get started free"}
                  </Link>
                </Button>
              ),
              pro: signedIn ? (
                <JoinPlan target="pro" plan={plan} />
              ) : (
                <Button asChild className="w-full">
                  <Link to="/auth">Sign in to join Pro</Link>
                </Button>
              ),
              pro_plus: signedIn ? (
                <JoinPlan target="pro_plus" plan={plan} />
              ) : limits && !limits.proPlus ? (
                <Button className="w-full" disabled>
                  Pro Plus is coming soon
                </Button>
              ) : (
                <Button asChild className="w-full">
                  <Link to="/auth">Sign in to join Pro Plus</Link>
                </Button>
              ),
            }}
          />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

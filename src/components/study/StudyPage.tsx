import type { ReactNode } from "react";
import { CloudOff, Layers, Wrench, type LucideIcon } from "lucide-react";
import { AuthenticatedHeader } from "@/components/AuthenticatedHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { TutorMarkdown } from "@/components/tutor/TutorMarkdown";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { INK, SOFT_GREY, VIOLET, boldBlock, boldOutline, grotesk } from "@/lib/bold-theme";
import type { useStudyCards } from "@/hooks/useStudyCards";
import { cn } from "@/lib/utils";

/** The page frame shared by the study pages (same container as every other page). */
export function StudyPage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col" style={{ backgroundColor: SOFT_GREY, color: INK }}>
      <AuthenticatedHeader />
      <main className="mx-auto w-full max-w-[100rem] flex-1 px-4 pb-20 pt-8 sm:px-6 sm:pt-12 lg:px-10 xl:px-16">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

/** A centred message block (empty deck, nothing due, being set up). */
export function StudyMessage({
  icon: Icon = Layers,
  title,
  children,
  actions,
  testId,
}: {
  icon?: LucideIcon;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className={cn(boldBlock, "motion-rise flex flex-col items-center px-6 py-14 text-center")}
      data-testid={testId}
    >
      <span
        className="motion-pop grid h-12 w-12 place-items-center rounded-2xl text-white"
        style={{ backgroundColor: VIOLET }}
      >
        <Icon className="h-6 w-6" aria-hidden="true" />
      </span>
      <h2
        className="mt-5 text-3xl font-bold tracking-[-0.03em] text-balance text-bold-ink"
        style={grotesk}
      >
        {title}
      </h2>
      <div className="mt-2 max-w-md text-[0.95rem] text-bold-text">{children}</div>
      {actions && <div className="mt-7 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** What to show instead of the cards while they can't be shown, or null when they can. */
export function studyBlocker(cards: ReturnType<typeof useStudyCards>): ReactNode {
  if (cards.ready === true) return null;
  if (cards.ready === false)
    return (
      <StudyMessage icon={Wrench} title="Study mode is being set up" testId="study-setup">
        Flashcards and practice tests will be here soon. Everything else works as usual.
      </StudyMessage>
    );
  if (cards.fetchStatus === "paused")
    return (
      <StudyMessage icon={CloudOff} title="You're offline" testId="study-offline">
        Your cards aren't on this device yet. Open this page once with internet to study offline.
      </StudyMessage>
    );
  if (cards.isError)
    return (
      <StudyMessage
        icon={CloudOff}
        title="Your cards didn't load"
        testId="study-error"
        actions={
          <Button className={cn("h-11 px-6", boldOutline)} onClick={() => void cards.refetch()}>
            Try again
          </Button>
        }
      >
        Check your connection and try again.
      </StudyMessage>
    );
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className={cn(boldBlock, "space-y-5 p-6")} aria-hidden="true">
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-10 w-full" />
        </div>
      ))}
    </div>
  );
}

/** Card or question text: Markdown and maths, exactly as in the tutor. */
export function StudyText({ text, className }: { text: string; className?: string }) {
  return (
    <div
      className={cn(
        "min-w-0 wrap-anywhere [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden",
        className,
      )}
    >
      <TutorMarkdown text={text} />
    </div>
  );
}

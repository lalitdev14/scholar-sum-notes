import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, CloudOff, Eye, Layers, Wrench, type LucideIcon } from "lucide-react";
import { AuthenticatedHeader } from "@/components/AuthenticatedHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { TutorMarkdown } from "@/components/tutor/TutorMarkdown";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { INK, SOFT_GREY, VIOLET, boldBlock, boldOutline, headingFont } from "@/lib/bold-theme";
import { useStudyAccess } from "@/hooks/useStudyAccess";
import type { useStudyCards } from "@/hooks/useStudyCards";
import { STUDY_MIGRATION_FILE } from "@/lib/missing-migration";
import { useOnline } from "@/lib/offline/engine";
import { cn } from "@/lib/utils";

/** The page frame shared by the study pages (same container as every other page). */
export function StudyPage({ children }: { children: ReactNode }) {
  const { open, access } = useStudyAccess();
  return (
    <div className="flex min-h-dvh flex-col" style={{ backgroundColor: SOFT_GREY, color: INK }}>
      <AuthenticatedHeader />
      <main className="mx-auto w-full max-w-[100rem] flex-1 px-4 pb-20 pt-8 sm:px-6 sm:pt-12 lg:px-10 xl:px-16">
        {open && access?.state === "preview" && (
          <p
            className="mb-6 flex w-fit max-w-full items-start gap-2 rounded-xl bg-bold-hover px-4 py-2.5 text-sm text-bold-body"
            data-testid="study-preview-note"
          >
            <Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Only admins can see this. Turn it on for students in{" "}
              <Link
                to="/admin"
                search={{ section: "study" }}
                className="font-semibold text-bold-violet-text underline underline-offset-2"
              >
                Admin
              </Link>
              .
            </span>
          </p>
        )}
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

/** The quiet link at the top of a study page. */
export const studyNavLink =
  "h-11 gap-1.5 text-bold-text hover:bg-bold-hover hover:text-bold-ink sm:h-9";

/** Back to the class page, where the notes and slides are. */
export function BackToNotes({ classId, className }: { classId: string; className?: string }) {
  return (
    <Button asChild variant="ghost" size="sm" className={cn(studyNavLink, className)}>
      <Link to="/class/$classId" params={{ classId }} data-testid="back-to-notes">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to notes
      </Link>
    </Button>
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
        className="mt-5 text-3xl font-bold tracking-[-0.015em] text-balance text-bold-ink"
        style={headingFont}
      >
        {title}
      </h2>
      <div className="mt-2 max-w-md text-[0.95rem] text-bold-text">{children}</div>
      {actions && <div className="mt-7 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** Shows a study page only while study mode is open to this person; says why otherwise. */
export function StudyGate({ children }: { children: ReactNode }) {
  const { view, access, retry } = useStudyAccess();
  const online = useOnline();
  if (view === "open") return children;
  return (
    <StudyPage>
      {view === "checking" ? (
        <StudySkeleton />
      ) : view === "unknown" ? (
        online ? (
          <LoadFailed title="Study mode didn't load" retry={retry} />
        ) : (
          <NotOnDevice />
        )
      ) : access?.state === "setup" ? (
        <StudyMessage icon={Wrench} title="Study mode isn't set up yet" testId="study-setup">
          Run{" "}
          <code className="text-sm break-all">{access.missingFile ?? STUDY_MIGRATION_FILE}</code> in
          the Supabase SQL editor. Only admins see this message.
        </StudyMessage>
      ) : (
        <StudyMessage title="Study mode isn't available yet" testId="study-unavailable">
          Your notes and summaries work as usual.
        </StudyMessage>
      )}
    </StudyPage>
  );
}

const NotOnDevice = () => (
  <StudyMessage icon={CloudOff} title="You're offline" testId="study-offline">
    Your cards aren't on this device yet. Open this page once with internet to study offline.
  </StudyMessage>
);

const LoadFailed = ({ title, retry }: { title: string; retry: () => void }) => (
  <StudyMessage
    icon={CloudOff}
    title={title}
    testId="study-error"
    actions={
      <Button className={cn("h-11 px-6", boldOutline)} onClick={retry}>
        Try again
      </Button>
    }
  >
    Check your connection and try again.
  </StudyMessage>
);

const StudySkeleton = () => (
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

/** What to show instead of the cards while they can't be shown, or null when they can. */
export function studyBlocker(cards: ReturnType<typeof useStudyCards>): ReactNode {
  if (cards.ready === true) return null;
  if (cards.ready === false)
    return (
      <StudyMessage icon={Wrench} title="Study mode is being set up" testId="study-setup">
        Flashcards and practice tests will be here soon. Everything else works as usual.
      </StudyMessage>
    );
  if (cards.fetchStatus === "paused") return <NotOnDevice />;
  if (cards.isError)
    return <LoadFailed title="Your cards didn't load" retry={() => void cards.refetch()} />;
  return <StudySkeleton />;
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

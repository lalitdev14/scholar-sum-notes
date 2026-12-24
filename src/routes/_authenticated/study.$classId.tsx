import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import {
  ClipboardCheck,
  Layers,
  Loader2,
  NotebookPen,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { NeedsInternet, OfflineNotice } from "@/components/OfflineStatus";
import { AiCardsLeft } from "@/components/study/AiCardsLeft";
import { CardDialog } from "@/components/study/CardDialog";
import { DraftCards, type Drafts } from "@/components/study/DraftCards";
import { PracticeTest } from "@/components/study/PracticeTest";
import { ReviewSession } from "@/components/study/ReviewSession";
import {
  BackToNotes,
  StudyGate,
  StudyMessage,
  StudyPage,
  StudyText,
  studyBlocker,
  studyNavLink,
} from "@/components/study/StudyPage";
import { Button } from "@/components/ui/button";
import { useStudyAccess } from "@/hooks/useStudyAccess";
import { useStudyCards, useToday } from "@/hooks/useStudyCards";
import { boldBlock, boldOutline, boldPrimary, headingFont } from "@/lib/bold-theme";
import {
  classQueryOptions,
  dashboardClassesQueryOptions,
  myEnrollmentsQueryOptions,
} from "@/lib/class-queries";
import { useOnline } from "@/lib/offline/engine";
import { STUDY_ACCESS_KEY } from "@/lib/study-access";
import { deleteCard, restoreCard, type StudyCard } from "@/lib/study-cards";
import { aiCardsLeft } from "@/lib/study-settings";
import { daysUntilDue, dueLabel, isDue } from "@/lib/study-schedule";
import { makeStudyCards } from "@/lib/study.functions";
import { cn, friendlyError } from "@/lib/utils";

type View = "review" | "test";

export const Route = createFileRoute("/_authenticated/study/$classId")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): { view?: View } =>
    s["view"] === "review" || s["view"] === "test" ? { view: s["view"] } : {},
  head: () => ({ meta: [{ title: "Study — LectureLoop" }] }),
  component: StudyClassPage,
});

/** Long decks are shown in steps. */
const PAGE = 30;

function StudyClassPage() {
  const { classId } = Route.useParams();
  // A new class starts with fresh state.
  return (
    <StudyGate>
      <StudyClass key={classId} classId={classId} />
    </StudyGate>
  );
}

function StudyClass({ classId }: { classId: string }) {
  const { view } = Route.useSearch();
  const navigate = Route.useNavigate();
  const study = useStudyCards();
  // Offline, a class that was never opened on this device is only known from the class list.
  const { data: enrolled } = useQuery(myEnrollmentsQueryOptions());
  const { data: classes } = useQuery({
    ...dashboardClassesQueryOptions(enrolled ?? []),
    enabled: enrolled !== undefined,
  });
  const { data: own } = useQuery(classQueryOptions(classId));
  const klass = own ?? classes?.find((c) => c.id === classId);
  const cards = useMemo(
    () => study.cards.filter((c) => c.class_id === classId),
    [study.cards, classId],
  );
  const open = (next?: View) => void navigate({ search: next ? { view: next } : {} });

  const blocker = studyBlocker(study);
  if (!blocker && view === "review")
    return (
      <StudyPage>
        <ReviewSession
          classId={classId}
          cards={cards}
          subject={klass?.subject ?? "Class"}
          onExit={() => open()}
          onTest={() => open("test")}
        />
      </StudyPage>
    );
  if (!blocker && view === "test")
    return (
      <StudyPage>
        <PracticeTest classId={classId} cards={cards} onExit={() => open()} />
      </StudyPage>
    );
  return (
    <StudyPage>
      <nav aria-label="Study" className="-ml-2 flex flex-wrap items-center gap-1">
        <BackToNotes classId={classId} />
        <Button asChild variant="ghost" size="sm" className={studyNavLink}>
          <Link to="/study">
            <Layers className="h-4 w-4" aria-hidden="true" /> All study classes
          </Link>
        </Button>
      </nav>
      <h1
        className="mt-3 text-4xl font-bold leading-[1.05] tracking-[-0.015em] text-balance wrap-anywhere text-bold-ink sm:text-5xl"
        style={headingFont}
      >
        {klass?.subject ?? "Class"}
      </h1>
      {blocker ? (
        <div className="mt-8">{blocker}</div>
      ) : (
        <Deck classId={classId} code={klass?.code ?? ""} cards={cards} open={open} />
      )}
    </StudyPage>
  );
}

function Deck({
  classId,
  code,
  cards,
  open,
}: {
  classId: string;
  code: string;
  cards: StudyCard[];
  open: (view: View) => void;
}) {
  const client = useQueryClient();
  const today = useToday();
  const offline = !useOnline();
  const { access } = useStudyAccess();
  const noneLeft = aiCardsLeft(access) === 0;
  const make = useServerFn(makeStudyCards);
  // Kept in memory while the app is open, so leaving the page doesn't throw suggestions away.
  const draftsKey = ["study-drafts", classId];
  const { data: drafts } = useQuery<Drafts | null>({
    queryKey: draftsKey,
    queryFn: () => null,
    enabled: false,
    gcTime: Infinity,
  });
  const setDrafts = (next: Drafts | null) => client.setQueryData(draftsKey, next);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<StudyCard | "new" | null>(null);
  const [shown, setShown] = useState(PAGE);
  const due = cards.filter((c) => isDue(c, today)).length;
  const newestFirst = [...cards].reverse();

  async function makeCards() {
    setMaking(true);
    setError(null);
    try {
      const made = await make({ data: { classId } });
      setDrafts({
        cut: made.cut,
        cards: made.cards.map((c) => ({ ...c, id: crypto.randomUUID(), keep: true })),
      });
    } catch (err) {
      setError(friendlyError(err, "Could not make cards. Please try again."));
    } finally {
      // What is left today changed, or study mode was just turned off.
      void client.invalidateQueries({ queryKey: STUDY_ACCESS_KEY });
      setMaking(false);
    }
  }

  async function remove(card: StudyCard) {
    try {
      await deleteCard(client, card.id);
      toast("Card deleted", {
        duration: 8000,
        action: {
          label: "Undo",
          onClick: () =>
            void restoreCard(client, card).catch((err: unknown) =>
              toast.error(friendlyError(err, "Could not bring the card back.")),
            ),
        },
      });
    } catch (err) {
      toast.error(friendlyError(err, "Could not delete the card. Please try again."));
    }
  }

  if (drafts)
    return (
      <div className="mt-8">
        <DraftCards
          classId={classId}
          drafts={drafts}
          onChange={setDrafts}
          onDone={() => setDrafts(null)}
        />
      </div>
    );

  const makeButton = (style: string) => (
    <NeedsInternet offline={offline}>
      <Button
        className={cn("h-11 px-5", style)}
        disabled={making || offline || noneLeft}
        onClick={() => void makeCards()}
        data-testid="make-cards"
      >
        {making ? (
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        )}
        {making ? "Reading your notes…" : "Make cards from my notes"}
      </Button>
    </NeedsInternet>
  );
  const addButton = (
    <NeedsInternet offline={offline}>
      <Button
        className={cn("h-11 px-5", boldOutline)}
        disabled={offline}
        onClick={() => setEditing("new")}
        data-testid="add-card"
      >
        <Plus className="h-4 w-4" aria-hidden="true" /> Add card
      </Button>
    </NeedsInternet>
  );
  const messages = (
    <>
      <AiCardsLeft className="mt-4" />
      {offline && (
        <OfflineNotice className="mt-4 max-w-2xl">
          You can review your cards offline. Making and changing cards has to wait.
        </OfflineNotice>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive" data-testid="make-error">
          {error}
        </p>
      )}
    </>
  );

  return (
    <>
      <p className="mt-3 text-[0.95rem] text-bold-text" data-testid="deck-counts">
        {code && (
          <>
            {code}
            <span className="mx-2 opacity-50">·</span>
          </>
        )}
        <span className="font-semibold text-bold-ink">{due} due</span>
        <span className="mx-2 opacity-50">·</span>
        {cards.length} {cards.length === 1 ? "card" : "cards"}
      </p>
      {cards.length === 0 ? (
        <div className="mt-8">
          <StudyMessage
            icon={NotebookPen}
            title="No cards yet"
            testId="deck-empty"
            actions={
              <>
                {makeButton(boldPrimary)}
                {addButton}
              </>
            }
          >
            Turn your notes for this class into flashcards. You check every card before it's saved.
          </StudyMessage>
          {messages}
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap gap-2">
            {due > 0 && (
              <Button
                className={cn("h-11 px-5", boldPrimary)}
                onClick={() => open("review")}
                data-testid="study-now"
              >
                <Play className="h-4 w-4" aria-hidden="true" /> Study now
              </Button>
            )}
            <Button
              className={cn("h-11 px-5", boldOutline)}
              onClick={() => open("test")}
              data-testid="practice-test"
            >
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" /> Practice test
              {access?.unit === "cards" && (
                <span className="rounded-full bg-bold-hover px-2 py-0.5 text-xs">Pro</span>
              )}
            </Button>
            {makeButton(boldOutline)}
            {addButton}
          </div>
          {messages}
          <h2 className="sr-only">Cards</h2>
          <ul className="mt-8 grid gap-4 lg:grid-cols-2">
            {newestFirst.slice(0, shown).map((card) => (
              <li
                key={card.id}
                className={cn(boldBlock, "flex min-w-0 flex-col p-5 sm:p-6")}
                data-testid="card"
              >
                <StudyText text={card.front} className="font-semibold text-bold-ink" />
                <StudyText text={card.back} className="mt-2 text-[0.95rem] text-bold-text" />
                <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                  <p
                    className={cn(
                      "text-sm",
                      isDue(card, today)
                        ? "font-semibold text-bold-violet-text"
                        : "text-bold-subtle",
                    )}
                  >
                    {card.due_on === null ? "New" : `Due ${dueLabel(daysUntilDue(card, today))}`}
                  </p>
                  <div className="-mr-2 flex">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 text-bold-subtle hover:bg-bold-hover hover:text-bold-ink sm:h-9 sm:w-9"
                      aria-label={`Edit card: ${card.front.slice(0, 80)}`}
                      disabled={offline}
                      onClick={() => setEditing(card)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 text-bold-subtle hover:bg-bold-hover hover:text-destructive sm:h-9 sm:w-9"
                      aria-label={`Delete card: ${card.front.slice(0, 80)}`}
                      disabled={offline}
                      onClick={() => void remove(card)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {cards.length > shown && (
            <Button
              className={cn("mt-6 h-11 px-6", boldOutline)}
              onClick={() => setShown((n) => n + PAGE)}
            >
              Show more ({cards.length - shown})
            </Button>
          )}
        </>
      )}
      {editing && (
        <CardDialog
          classId={classId}
          card={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

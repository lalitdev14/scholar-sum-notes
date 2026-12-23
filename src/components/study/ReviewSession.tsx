/**
 * One review session (AC-4): a card at a time, reveal, rate. The queue is fixed when the
 * session opens, so data arriving in the background never moves a card under the student.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BackToNotes, StudyMessage, StudyText } from "@/components/study/StudyPage";
import { rateCard, useToday } from "@/hooks/useStudyCards";
import { boldBlock, boldOutline, boldPrimary } from "@/lib/bold-theme";
import type { StudyCard } from "@/lib/study-cards";
import {
  advanceQueue,
  applyRating,
  daysUntilDue,
  dueLabel,
  intervalLabel,
  localDay,
  previewDays,
  sessionOrder,
  type Rating,
} from "@/lib/study-schedule";
import { cn, friendlyError } from "@/lib/utils";

const BUTTONS: { rating: Rating; label: string }[] = [
  { rating: 1, label: "Again" },
  { rating: 2, label: "Hard" },
  { rating: 3, label: "Good" },
  { rating: 4, label: "Easy" },
];

const TYPING = "input, textarea, select, [contenteditable], [role=dialog], [role=menu]";

export function ReviewSession({
  classId,
  cards,
  subject,
  onExit,
  onTest,
}: {
  classId: string;
  /** The class's cards. */
  cards: StudyCard[];
  subject: string;
  onExit: () => void;
  onTest: () => void;
}) {
  const client = useQueryClient();
  const today = useToday();
  const [queue, setQueue] = useState(() => sessionOrder(cards, localDay()).map((c) => c.id));
  const [live, setLive] = useState(() => new Map(cards.map((c) => [c.id, c])));
  const [total] = useState(queue.length);
  const [tally, setTally] = useState({ 1: 0, 2: 0, 3: 0, 4: 0 });
  const [step, setStep] = useState(0);
  const [revealed, setRevealed] = useState(false);
  // Read by the key handler: two quick key presses must not rate the same card twice.
  const canRate = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const answerRef = useRef<HTMLElement>(null);

  const card = queue[0] === undefined ? undefined : live.get(queue[0]);
  const done = total - new Set(queue).size;

  function reveal() {
    canRate.current = true;
    setRevealed(true);
  }

  function rate(rating: Rating) {
    if (!card || !canRate.current) return;
    canRate.current = false;
    const now = new Date();
    setLive((m) => new Map(m).set(card.id, applyRating(card, rating, localDay(now))));
    setTally((t) => ({ ...t, [rating]: t[rating] + 1 }));
    setQueue((q) => advanceQueue(q, rating));
    setRevealed(false);
    setStep((s) => s + 1);
    rateCard(client, card.id, rating, now).catch((err: unknown) =>
      toast.error(friendlyError(err, "That rating wasn't saved. The card will come up again.")),
    );
  }

  // Keep the keyboard (and screen readers) on the current card.
  useEffect(() => {
    if (revealed) {
      answerRef.current?.focus();
      return;
    }
    showRef.current?.focus({ preventScroll: true });
    if (cardRef.current && cardRef.current.getBoundingClientRect().top < 0)
      cardRef.current.scrollIntoView({ block: "start" });
  }, [step, revealed]);

  const actions = useRef({ reveal, rate });
  useEffect(() => {
    actions.current = { reveal, rate };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(TYPING)) return;
      if (e.key === " ") {
        // A focused button or link handles Space itself ("Show answer" included).
        if (canRate.current || target?.closest("button, a")) return;
        e.preventDefault();
        actions.current.reveal();
      } else if (/^[1-4]$/.test(e.key)) {
        actions.current.rate(Number(e.key) as Rating);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!card) {
    // This session's own results: the shared list may be a moment behind the last rating.
    const days = cards.map((c) => daysUntilDue(live.get(c.id) ?? c, today));
    const next = days.length ? Math.min(...days) : null;
    const nextCount = days.filter((d) => d === next).length;
    return (
      <StudyMessage
        icon={Check}
        title={total ? "Done for now" : "Nothing due"}
        testId="review-end"
        actions={
          <>
            <Button className={cn("h-11 px-6", boldPrimary)} onClick={onExit} autoFocus>
              Back to cards
            </Button>
            <Button className={cn("h-11 px-6", boldOutline)} onClick={onTest}>
              Practice test
            </Button>
            <BackToNotes classId={classId} className="h-11 px-4 sm:h-11" />
          </>
        }
      >
        <div role="status">
          {total > 0 && (
            <p data-testid="review-count">
              You reviewed{" "}
              <strong className="text-bold-ink">
                {total} {total === 1 ? "card" : "cards"}
              </strong>
              {tally[1] > 0 && `, with ${tally[1]} “Again”`}.
            </p>
          )}
          {next !== null && (
            <p className="mt-1" data-testid="review-next">
              Next: {nextCount} {nextCount === 1 ? "card" : "cards"} {dueLabel(next)}.
            </p>
          )}
        </div>
      </StudyMessage>
    );
  }

  const preview = previewDays(card, today);
  return (
    <div data-testid="review">
      <div className="flex items-center gap-3 sm:gap-5">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 h-11 shrink-0 gap-1.5 text-bold-text hover:bg-bold-hover hover:text-bold-ink sm:h-9"
          onClick={onExit}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Stop
        </Button>
        <div
          role="progressbar"
          aria-label="Cards reviewed"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-bold-hover"
        >
          <div
            className="h-full origin-left rounded-full bg-bold-violet transition-transform duration-300 motion-reduce:transition-none"
            style={{ transform: `scaleX(${total ? done / total : 0})` }}
          />
        </div>
        <p
          className="shrink-0 text-sm font-semibold tabular-nums text-bold-text"
          data-testid="review-progress"
        >
          {done} of {total}
        </p>
      </div>

      <h1 className="sr-only">Review: {subject}</h1>
      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          <div
            key={step}
            ref={cardRef}
            className={cn(
              boldBlock,
              "motion-rise flex min-h-[20rem] scroll-mt-4 flex-col p-6 sm:min-h-[24rem] sm:p-10",
            )}
            data-testid="review-card"
          >
            <p className="text-sm font-semibold text-bold-subtle">Question</p>
            <div id="study-question" className="mt-3">
              <StudyText
                text={card.front}
                className="text-xl font-semibold leading-snug text-bold-ink sm:text-2xl"
              />
            </div>
            {revealed && (
              <section
                ref={answerRef}
                tabIndex={-1}
                aria-label="Answer"
                className="motion-rise mt-7 border-t border-bold-input-line pt-6 outline-none"
                data-testid="review-answer"
              >
                <p className="text-sm font-semibold text-bold-violet-text" aria-hidden="true">
                  Answer
                </p>
                <StudyText text={card.back} className="mt-3 text-base text-bold-body sm:text-lg" />
              </section>
            )}
          </div>

          {/* Same height before and after the answer, so nothing jumps. */}
          <div className="mt-4 min-h-16">
            {revealed ? (
              <div
                className="grid grid-cols-4 gap-2 sm:gap-3"
                role="group"
                aria-label="How did it go?"
              >
                {BUTTONS.map(({ rating, label }) => (
                  <button
                    key={rating}
                    type="button"
                    onClick={() => rate(rating)}
                    aria-label={`${label}, next review ${rating === 1 ? "in this session" : dueLabel(preview[rating])}`}
                    aria-keyshortcuts={String(rating)}
                    data-testid={`rate-${rating}`}
                    className={cn(
                      "flex h-16 min-w-0 cursor-pointer flex-col items-center justify-center rounded-2xl border text-bold-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d4aff]",
                      rating === 3
                        ? "border-transparent bg-[#6d4aff] text-white hover:bg-[#5b38f0]"
                        : "border-bold-input-line bg-bold-block hover:bg-bold-hover",
                    )}
                  >
                    <span className="font-semibold">{label}</span>
                    <span
                      className={cn(
                        "truncate text-xs sm:text-sm",
                        rating === 3 ? "text-white/90" : "text-bold-subtle",
                      )}
                    >
                      {intervalLabel(preview[rating])}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <Button
                ref={showRef}
                className={cn(boldPrimary, "h-16 w-full rounded-2xl text-base max-sm:h-16")}
                onClick={reveal}
                aria-describedby="study-question"
                aria-keyshortcuts="Space"
                data-testid="show-answer"
              >
                Show answer
              </Button>
            )}
          </div>
        </div>

        <aside className="hidden text-sm text-bold-text lg:block" aria-label="Keyboard shortcuts">
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5">
            {[["Space", "Show answer"], ...BUTTONS.map((b) => [String(b.rating), b.label])].map(
              ([key, what]) => (
                <div key={key} className="contents">
                  <dt>
                    <kbd className="inline-grid h-7 min-w-7 place-items-center rounded-md border border-bold-input-line bg-bold-block px-2 font-sans text-xs font-semibold text-bold-ink">
                      {key}
                    </kbd>
                  </dt>
                  <dd>{what}</dd>
                </div>
              ),
            )}
          </dl>
          <p className="mt-6 leading-relaxed text-bold-subtle">
            Rate how well you remembered. The time on each button is when you'll see the card again.
          </p>
        </aside>
      </div>
    </div>
  );
}

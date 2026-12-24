/** Practice test (AC-6): made from the student's notes, answered on one page, then reviewed. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { NeedsInternet, OfflineNotice } from "@/components/OfflineStatus";
import { Button } from "@/components/ui/button";
import { BackToNotes, StudyText } from "@/components/study/StudyPage";
import { boldBlock, boldOutline, boldPrimary, headingFont } from "@/lib/bold-theme";
import { useStudyAccess } from "@/hooks/useStudyAccess";
import { useOnline } from "@/lib/offline/engine";
import { STUDY_ACCESS_KEY } from "@/lib/study-access";
import { addCards, type StudyCard } from "@/lib/study-cards";
import {
  cardFromQuestion,
  dropNearDuplicates,
  TEST_SIZES,
  type TestQuestion,
} from "@/lib/study-content";
import { makePracticeTest } from "@/lib/study.functions";
import { cn, friendlyError } from "@/lib/utils";

type TestState = {
  questions: TestQuestion[];
  answers: (number | null)[];
  submitted: boolean;
  cut: boolean;
  /** Result of "Add missed questions to my cards". */
  added: number | null;
};

const testKey = (classId: string) => ["study-test", classId];

export function PracticeTest({
  classId,
  cards,
  onExit,
}: {
  classId: string;
  cards: StudyCard[];
  onExit: () => void;
}) {
  const client = useQueryClient();
  const make = useServerFn(makePracticeTest);
  const offline = !useOnline();
  const { access } = useStudyAccess();
  const dailyLimit = access?.dailyLimit ?? 0;
  // Kept in memory while the app is open, so leaving the page doesn't throw a test away.
  const { data: test } = useQuery<TestState | null>({
    queryKey: testKey(classId),
    queryFn: () => null,
    enabled: false,
    gcTime: Infinity,
  });
  const setTest = (next: TestState | null) => client.setQueryData(testKey(classId), next);
  const [size, setSize] = useState<(typeof TEST_SIZES)[number]>(5);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const stage = !test ? "setup" : test.submitted ? "result" : "taking";
  useEffect(() => {
    if (stage === "setup") return;
    headingRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [stage]);

  async function start() {
    setMaking(true);
    setError(null);
    try {
      const { questions, cut } = await make({ data: { classId, count: size } });
      setTest({
        questions,
        answers: questions.map(() => null),
        submitted: false,
        cut,
        added: null,
      });
    } catch (err) {
      setError(friendlyError(err, "Could not make a practice test. Please try again."));
    } finally {
      // It may just have been turned off, or be Pro only since the trial ended.
      void client.invalidateQueries({ queryKey: STUDY_ACCESS_KEY });
      setMaking(false);
    }
  }

  const heading = (text: string) => (
    <h1
      ref={headingRef}
      tabIndex={-1}
      className="mt-3 text-4xl font-bold tracking-[-0.015em] text-bold-ink outline-none sm:text-5xl"
      style={headingFont}
    >
      {text}
    </h1>
  );
  const back = (
    <Button
      variant="ghost"
      size="sm"
      className="-ml-2 h-11 gap-1.5 text-bold-text hover:bg-bold-hover hover:text-bold-ink sm:h-9"
      onClick={onExit}
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to cards
    </Button>
  );

  // Not while answering: leaving would throw the answers away.
  const nav = (
    <div className="flex flex-wrap items-center gap-1">
      {back}
      <BackToNotes classId={classId} />
    </div>
  );

  if (!test && access?.unit === "cards")
    return (
      <div className="max-w-2xl" data-testid="test-pro-only">
        {nav}
        {heading("Practice test")}
        <p className="mt-3 text-[0.95rem] text-bold-text">
          Practice tests are part of Pro: AI writes multiple-choice questions from your notes for
          this class, then shows your score with an explanation for every question. Your cards and
          reviews stay free.
        </p>
        <Button asChild className={cn("mt-8 h-11 px-6", boldPrimary)}>
          <Link to="/plans">See plans</Link>
        </Button>
      </div>
    );
  if (!test) {
    return (
      <div className="max-w-2xl" data-testid="test-setup">
        {nav}
        {heading("Practice test")}
        <p className="mt-3 text-[0.95rem] text-bold-text">
          Multiple-choice questions made from your saved notes for this class. You get your score
          and an explanation for every question at the end.
        </p>
        <fieldset className="mt-8" disabled={making}>
          <legend className="text-sm font-semibold text-bold-ink">How many questions?</legend>
          <div className="mt-3 flex gap-3">
            {TEST_SIZES.map((n) => (
              <label
                key={n}
                className={cn(
                  boldBlock,
                  "grid h-16 w-24 cursor-pointer place-items-center border-2 border-transparent text-2xl font-bold text-bold-ink has-checked:border-[#6d4aff] has-focus-visible:ring-2 has-focus-visible:ring-[#6d4aff] has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-bold-page",
                )}
                style={headingFont}
              >
                <input
                  type="radio"
                  name="test-size"
                  className="sr-only"
                  checked={size === n}
                  onChange={() => setSize(n)}
                />
                {n}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-8">
          <NeedsInternet offline={offline}>
            <Button
              className={cn("h-11 px-6", boldPrimary)}
              disabled={making || offline}
              onClick={() => void start()}
              data-testid="start-test"
            >
              {making && (
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              )}
              {making ? "Writing your test…" : "Start the test"}
            </Button>
          </NeedsInternet>
        </div>
        {offline ? (
          <OfflineNotice className="mt-4">Making a test uses AI.</OfflineNotice>
        ) : (
          <p className="mt-4 text-sm text-bold-subtle" data-testid="study-daily-limit">
            You can make cards or tests with AI {dailyLimit === 1 ? "once" : `${dailyLimit} times`}{" "}
            a day.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-destructive" data-testid="test-error">
            {error}
          </p>
        )}
      </div>
    );
  }

  const { questions, answers } = test;
  if (!test.submitted) {
    const open = answers.filter((a) => a === null).length;
    return (
      <form
        className="max-w-4xl"
        onSubmit={(e) => {
          e.preventDefault();
          setTest({ ...test, submitted: true });
        }}
        data-testid="test"
      >
        {back}
        {heading("Practice test")}
        <p className="mt-3 text-[0.95rem] text-bold-text">
          {questions.length} {questions.length === 1 ? "question" : "questions"} from your notes.
          {questions.length < size && " Your notes only gave this many good ones."}
          {test.cut && " Your notes are long, so the test covers a selection from start to end."}
        </p>
        <ol className="mt-8 space-y-4">
          {questions.map((q, i) => (
            <li key={i} className={cn(boldBlock, "p-5 sm:p-7")} data-testid="question">
              <fieldset className="min-w-0">
                <legend className="contents">
                  <span className="text-sm font-semibold text-bold-subtle">Question {i + 1}</span>
                  <StudyText
                    text={q.question}
                    className="mt-2 text-lg font-semibold leading-snug text-bold-ink"
                  />
                </legend>
                <div className="mt-5 grid gap-2.5 md:grid-cols-2">
                  {q.options.map((option, j) => (
                    <label
                      key={j}
                      className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-bold-input-line bg-bold-input px-4 py-3 text-bold-body transition-colors hover:bg-bold-hover has-checked:border-[#6d4aff] has-checked:bg-[#6d4aff]/10 has-focus-visible:ring-2 has-focus-visible:ring-[#6d4aff]"
                    >
                      <input
                        type="radio"
                        name={`question-${i}`}
                        checked={answers[i] === j}
                        onChange={() =>
                          setTest({ ...test, answers: answers.map((a, k) => (k === i ? j : a)) })
                        }
                        className="h-4 w-4 shrink-0 accent-[#6d4aff] outline-none"
                      />
                      <StudyText text={option} className="text-[0.95rem]" />
                    </label>
                  ))}
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <Button type="submit" className={cn("h-11 px-6", boldPrimary)} data-testid="submit-test">
            Check my answers
          </Button>
          {open > 0 && (
            <p className="text-sm text-bold-text" role="status">
              {open} not answered yet
            </p>
          )}
        </div>
      </form>
    );
  }

  const missed = questions.flatMap((q, i) => (answers[i] === q.answer ? [] : [i]));
  const right = questions.flatMap((q, i) => (answers[i] === q.answer ? [i] : []));

  async function addMissed(state: TestState) {
    setAdding(true);
    try {
      const wanted = missed.map((i) => ({
        id: crypto.randomUUID(),
        ...cardFromQuestion(state.questions[i]!),
      }));
      const fresh = dropNearDuplicates(wanted, cards);
      if (fresh.length) await addCards(client, classId, fresh, "test");
      setTest({ ...state, added: fresh.length });
      if (fresh.length)
        toast.success(`${fresh.length} ${fresh.length === 1 ? "card" : "cards"} added`);
      else toast.message("These questions are already in your cards");
    } catch (err) {
      toast.error(friendlyError(err, "Could not add the cards. Please try again."));
    } finally {
      setAdding(false);
    }
  }

  const answered = (i: number) => {
    const q = questions[i]!;
    const mine = answers[i] ?? null;
    return (
      <li key={i} className={cn(boldBlock, "p-5 sm:p-7")} data-testid="answered">
        <p className="text-sm font-semibold text-bold-subtle">Question {i + 1}</p>
        <StudyText
          text={q.question}
          className="mt-2 text-lg font-semibold leading-snug text-bold-ink"
        />
        <div className="mt-4 space-y-2">
          {mine !== q.answer && (
            <AnswerLine
              icon={<X className="h-4 w-4 text-destructive" aria-hidden="true" />}
              label="Your answer"
            >
              {mine === null ? "Not answered" : <StudyText text={q.options[mine]!} />}
            </AnswerLine>
          )}
          <AnswerLine
            icon={<Check className="h-4 w-4 text-bold-violet-text" aria-hidden="true" />}
            label="Right answer"
          >
            <StudyText text={q.options[q.answer]!} />
          </AnswerLine>
        </div>
        <StudyText
          text={q.explanation}
          className="mt-4 border-t border-bold-input-line pt-4 text-[0.95rem] text-bold-text"
        />
      </li>
    );
  };

  return (
    <div className="max-w-4xl" data-testid="test-result">
      {nav}
      {heading(`${right.length} of ${questions.length} right`)}
      <p className="mt-3 text-[0.95rem] text-bold-text">
        {missed.length
          ? "Go through the ones you missed, then add them to your cards so they come back."
          : "Every answer was right. Nice work."}
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        {missed.length > 0 && (
          <NeedsInternet offline={offline}>
            <Button
              className={cn("h-11 px-6", boldPrimary)}
              disabled={adding || offline || test.added !== null}
              onClick={() => void addMissed(test)}
              data-testid="add-missed"
            >
              {test.added === null ? (
                <Plus className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              {test.added === null ? "Add missed questions to my cards" : "In your cards"}
            </Button>
          </NeedsInternet>
        )}
        <Button className={cn("h-11 px-6", boldOutline)} onClick={() => setTest(null)}>
          New test
        </Button>
      </div>
      {missed.length > 0 && (
        <section className="mt-10" aria-label="Questions you missed">
          <h2 className="text-2xl font-bold tracking-[-0.015em] text-bold-ink" style={headingFont}>
            Missed
          </h2>
          <ol className="mt-4 space-y-4">{missed.map(answered)}</ol>
        </section>
      )}
      {right.length > 0 && (
        <details className="mt-10" open={!missed.length}>
          <summary
            className="cursor-pointer text-2xl font-bold tracking-[-0.015em] text-bold-ink"
            style={headingFont}
          >
            Right ({right.length})
          </summary>
          <ol className="mt-4 space-y-4">{right.map(answered)}</ol>
        </details>
      )}
    </div>
  );
}

function AnswerLine({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3 text-[0.95rem] text-bold-body">
      <span className="mt-1 shrink-0">{icon}</span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-bold-subtle">{label}</p>
        {children}
      </div>
    </div>
  );
}

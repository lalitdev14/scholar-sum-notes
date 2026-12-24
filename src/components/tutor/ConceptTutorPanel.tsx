import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUp,
  GraduationCap,
  Lightbulb,
  PowerOff,
  Scissors,
  RotateCcw,
  Square,
  SquarePen,
  WifiOff,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { readLocalSession } from "@/lib/offline/session";
import { useOnline } from "@/lib/offline/engine";
import { cn } from "@/lib/utils";
import { headingFont } from "@/lib/bold-theme";
import {
  DEFAULT_TUTOR_LEVEL,
  TUTOR_DISCLAIMER,
  TUTOR_LEVELS,
  TUTOR_LEVEL_LABELS,
  TUTOR_MAX_MESSAGE_CHARS,
  TUTOR_NOT_CONFIGURED,
  TUTOR_OFFLINE,
  TUTOR_QUICK_ACTIONS,
  TUTOR_CLASS_DISABLED,
  TUTOR_TOO_LONG,
  starterSuggestions,
  tutorSubjectKey,
  type TutorLevel,
  type TutorMessage,
} from "@/lib/tutor";
import {
  TUTOR_CAPPED_NOTE,
  TUTOR_DISABLED,
  TUTOR_RESTING,
  answersLeftLabel,
} from "@/lib/tutor-cost";
import {
  TutorRequestError,
  askTutor,
  fetchTutorStatus,
  loadTutorHistory,
  loadTutorLevel,
  saveTutorHistory,
  saveTutorLevel,
} from "@/lib/tutor-client";
import { TutorMarkdown } from "./TutorMarkdown";

export type TutorSubject = { classId: string; subject: string; code?: string | null };

export type ConceptTutorPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set on the class page: the chat is about this class. Otherwise a subject picker shows. */
  fixedSubject?: TutorSubject | null;
  /** Focus goes back here when the panel closes (the button that opened it). */
  returnFocusTo?: RefObject<HTMLElement | null>;
};

type Problem =
  | { kind: "error"; message: string }
  | { kind: "limit"; message: string }
  | { kind: "slow_down"; message: string }
  | { kind: "resting"; message: string }
  | { kind: "too_long"; message: string }
  | { kind: "blocked"; message: string };

const GENERAL = "general";

/** The student's enrolled subjects for the picker (only theirs: enrollments are per user). */
function useTutorSubjects(enabled: boolean) {
  return useQuery({
    queryKey: ["tutor-subjects"],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<TutorSubject[]> => {
      const userId =
        readLocalSession()?.userId ?? (await supabase.auth.getUser()).data.user?.id ?? null;
      if (!userId) return [];
      const { data: enrollments, error } = await supabase
        .from("enrollments")
        .select("class_id")
        .eq("user_id", userId);
      if (error) throw error;
      const ids = (enrollments ?? []).map((e) => e.class_id);
      if (!ids.length) return [];
      const { data: classes, error: classError } = await supabase
        .from("classes")
        .select("id, subject, code")
        .in("id", ids)
        .order("subject");
      if (classError) throw classError;
      return (classes ?? []).map((c) => ({ classId: c.id, subject: c.subject, code: c.code }));
    },
  });
}

export default function ConceptTutorPanel({
  open,
  onOpenChange,
  fixedSubject,
  returnFocusTo,
}: ConceptTutorPanelProps) {
  const online = useOnline();
  const [userId, setUserId] = useState<string | null>(() => readLocalSession()?.userId ?? null);
  useEffect(() => {
    if (userId) return;
    void supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
  }, [userId]);

  const subjects = useTutorSubjects(open && !fixedSubject);
  const [pickedKey, setPickedKey] = useState<string>(GENERAL);
  const subject: TutorSubject | null = useMemo(() => {
    if (fixedSubject) return fixedSubject;
    if (pickedKey === GENERAL) return null;
    return subjects.data?.find((s) => s.classId === pickedKey) ?? null;
  }, [fixedSubject, pickedKey, subjects.data]);
  const subjectKey = tutorSubjectKey(subject?.classId);

  const statusClassId = subject?.classId ?? null;
  const status = useQuery({
    queryKey: ["tutor-status", statusClassId],
    enabled: open && online,
    staleTime: 30_000,
    retry: 1,
    queryFn: () => fetchTutorStatus(statusClassId),
  });
  const [notConfigured, setNotConfigured] = useState(false);
  const [turnedOff, setTurnedOff] = useState(false);
  // Classes an admin turned the tutor off for (learned from a refused question).
  const [offClasses, setOffClasses] = useState<ReadonlySet<string>>(() => new Set());
  const disabled = turnedOff || status.data?.enabled === false;
  const classOff =
    !disabled &&
    !!statusClassId &&
    (status.data?.classDisabled === true || offClasses.has(statusClassId));
  const unavailable = disabled || classOff || notConfigured || status.data?.configured === false;

  const [level, setLevel] = useState<TutorLevel>(() => loadTutorLevel() ?? DEFAULT_TUTOR_LEVEL);
  const [useNotes, setUseNotes] = useState(false);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Which subject's chat `messages` holds (saved only under that key).
  const [messagesKey, setMessagesKey] = useState<string | null>(null);

  // Load this subject's chat from the device (per user).
  useEffect(() => {
    if (!userId) return;
    abortRef.current?.abort();
    setMessagesKey(`${userId}:${subjectKey}`);
    setMessages(loadTutorHistory(userId, subjectKey));
    setProblem(null);
    setUseNotes(false);
  }, [userId, subjectKey]);

  // Save it when an answer is complete (not on every streamed chunk).
  useEffect(() => {
    if (!userId || streaming || messagesKey !== `${userId}:${subjectKey}`) return;
    saveTutorHistory(userId, subjectKey, messages);
  }, [messages, streaming, userId, subjectKey, messagesKey]);

  // Follow the answer as it streams in.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, problem]);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    if (!open) abortRef.current?.abort();
  }, [open]);

  function chooseLevel(next: TutorLevel) {
    setLevel(next);
    saveTutorLevel(next);
  }

  async function run(history: TutorMessage[]) {
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    setProblem(null);
    setStreaming(true);
    setMessages([...history, { role: "assistant", content: "" }]);
    try {
      const trailer = await askTutor({
        classId: subject?.classId ?? null,
        level,
        useNotes,
        history,
        signal: controller.signal,
        onText: (chunk) =>
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            if (!last || last.role !== "assistant") return prev;
            return [...prev.slice(0, -1), { ...last, content: last.content + chunk }];
          }),
      });
      if (trailer.capped) {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (!last || last.role !== "assistant" || !last.content.trim()) return prev;
          return [...prev.slice(0, -1), { ...last, capped: true }];
        });
      }
    } catch (err) {
      if (controller.signal.aborted) {
        // Stopped: keep what arrived so far.
      } else if (err instanceof TutorRequestError && err.code === "not_configured") {
        setNotConfigured(true);
      } else if (err instanceof TutorRequestError && err.code === "disabled") {
        setTurnedOff(true);
      } else if (err instanceof TutorRequestError && err.code === "class_disabled") {
        const id = subject?.classId;
        if (id) setOffClasses((prev) => new Set(prev).add(id));
      } else if (err instanceof TutorRequestError && err.code === "blocked") {
        setProblem({ kind: "blocked", message: err.message });
      } else if (err instanceof TutorRequestError && err.code === "slow_down") {
        setProblem({ kind: "slow_down", message: err.message });
      } else if (err instanceof TutorRequestError && err.code === "resting") {
        setProblem({ kind: "resting", message: err.message });
      } else if (err instanceof TutorRequestError && err.code === "limit") {
        setProblem({ kind: "limit", message: err.message });
      } else if (err instanceof TutorRequestError && err.code === "too_long") {
        setProblem({ kind: "too_long", message: err.message });
      } else {
        setProblem({
          kind: "error",
          message:
            err instanceof TutorRequestError
              ? err.message
              : "The tutor couldn't answer. Please try again.",
        });
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      // Drop an empty answer bubble (stopped before any text, or failed).
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        return last?.role === "assistant" && !last.content.trim() ? prev.slice(0, -1) : prev;
      });
      setStreaming(false);
      if (controller.signal.aborted === false) void status.refetch();
    }
  }

  function send(text: string) {
    const question = text.trim();
    if (!question || streaming || unavailable || !online) return;
    if (question.length > TUTOR_MAX_MESSAGE_CHARS) {
      setProblem({ kind: "too_long", message: TUTOR_TOO_LONG });
      return;
    }
    setInput("");
    void run([...messages, { role: "user", content: question }]);
  }

  function retry() {
    // Resend up to the last question, without a partial answer from the failed attempt.
    let history = messages;
    if (history[history.length - 1]?.role === "assistant") history = history.slice(0, -1);
    if (history[history.length - 1]?.role !== "user") return;
    void run(history);
  }

  function stop() {
    abortRef.current?.abort();
  }

  function newChat() {
    abortRef.current?.abort();
    setMessages([]);
    setProblem(null);
    if (userId) saveTutorHistory(userId, subjectKey, []);
    inputRef.current?.focus();
  }

  const tooLong = input.length > TUTOR_MAX_MESSAGE_CHARS;
  const canType = online && !unavailable;
  const lastIndex = messages.length - 1;
  const left = status.data?.answersLeft ?? status.data?.remaining;
  const resting = status.data?.resting === true && !unavailable;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        overlayClassName="bg-black/40"
        className="flex h-[100dvh] w-full flex-col gap-0 p-0 pt-0 pb-0 sm:max-w-none lg:w-[30rem] xl:w-[34rem]"
        data-testid="tutor-panel"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus();
        }}
        onCloseAutoFocus={(e) => {
          // Opened without a SheetTrigger, so Radix has nothing to return focus to by itself.
          e.preventDefault();
          returnFocusTo?.current?.focus();
        }}
      >
        {/* Header */}
        <div className="border-b border-border px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] pr-14">
          <div className="flex items-center gap-2">
            <span
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-bold-violet text-white"
              aria-hidden="true"
            >
              <GraduationCap className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <SheetTitle className="text-lg font-bold leading-tight" style={headingFont}>
                Concept tutor
              </SheetTitle>
              <SheetDescription className="truncate text-xs">
                {fixedSubject
                  ? `Explaining ${fixedSubject.subject}`
                  : "Clear explanations for your subjects"}
              </SheetDescription>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!fixedSubject && (
              <Select value={pickedKey} onValueChange={setPickedKey} disabled={streaming}>
                <SelectTrigger
                  className="h-9 min-w-0 flex-1 basis-40"
                  aria-label="Subject"
                  data-testid="tutor-subject-picker"
                >
                  <SelectValue placeholder="Subject" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={GENERAL}>General</SelectItem>
                  {(subjects.data ?? []).map((s) => (
                    <SelectItem key={s.classId} value={s.classId}>
                      {s.subject}
                      {s.code ? ` · ${s.code}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <div
              role="radiogroup"
              aria-label="Explanation level"
              className="inline-flex shrink-0 rounded-full border border-border bg-muted p-0.5"
              data-testid="tutor-levels"
            >
              {TUTOR_LEVELS.map((l) => (
                <button
                  key={l}
                  type="button"
                  role="radio"
                  aria-checked={level === l}
                  onClick={() => chooseLevel(l)}
                  data-testid={`tutor-level-${l}`}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-bold-violet max-sm:min-h-9",
                    level === l
                      ? "bg-bold-violet text-white"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {TUTOR_LEVEL_LABELS[l]}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={newChat}
              disabled={!messages.length && !problem}
              className="ml-auto h-9 gap-1.5"
              data-testid="tutor-new-chat"
            >
              <SquarePen className="h-4 w-4" /> New chat
            </Button>
          </div>

          {subject && (
            <div className="mt-2 flex items-center gap-2">
              <Switch
                id="tutor-use-notes"
                checked={useNotes}
                onCheckedChange={setUseNotes}
                data-testid="tutor-notes-toggle"
              />
              <Label htmlFor="tutor-use-notes" className="text-xs font-medium">
                Use my notes for this class
              </Label>
            </div>
          )}
        </div>

        {/* Conversation */}
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
          role="log"
          aria-live="polite"
          aria-busy={streaming}
          aria-label="Conversation with the tutor"
          data-testid="tutor-log"
        >
          {!online && (
            <p
              className="mb-3 flex items-center gap-2 rounded-xl border border-border bg-muted px-3 py-2 text-sm"
              data-testid="tutor-offline"
            >
              <WifiOff className="h-4 w-4 shrink-0" /> {TUTOR_OFFLINE}
            </p>
          )}
          {disabled && (
            <div
              className="mb-3 flex items-start gap-2 rounded-xl border border-border bg-muted px-4 py-4 text-sm"
              data-testid="tutor-disabled"
            >
              <PowerOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">{TUTOR_DISABLED}</p>
                <p className="mt-1 text-muted-foreground">Please check back later.</p>
              </div>
            </div>
          )}
          {resting && problem?.kind !== "resting" && (
            <p
              className="mb-3 rounded-xl border border-border bg-muted px-3 py-2 text-sm"
              data-testid="tutor-resting"
            >
              {TUTOR_RESTING}
            </p>
          )}
          {classOff && (
            <div
              className="mb-3 flex items-start gap-2 rounded-xl border border-border bg-muted px-4 py-4 text-sm"
              data-testid="tutor-class-disabled"
            >
              <PowerOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">{TUTOR_CLASS_DISABLED}</p>
                <p className="mt-1 text-muted-foreground">
                  You can still ask about other subjects from the dashboard.
                </p>
              </div>
            </div>
          )}
          {unavailable && !disabled && !classOff && (
            <div
              className="mb-3 rounded-xl border border-border bg-muted px-4 py-4 text-sm"
              data-testid="tutor-not-configured"
            >
              <p className="font-semibold">{TUTOR_NOT_CONFIGURED}</p>
              <p className="mt-1 text-muted-foreground">
                Ask the site owner to connect an AI model for the tutor.
              </p>
            </div>
          )}

          {messages.length === 0 && !unavailable && (
            <div data-testid="tutor-starters">
              <p className="text-sm text-muted-foreground">
                Ask about any concept{subject ? ` in ${subject.subject}` : ""} — I'll explain it in
                plain language with an example.
              </p>
              <div className="mt-3 flex flex-col gap-2">
                {starterSuggestions(subject?.subject ?? null).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    disabled={!canType || streaming}
                    className="flex items-start gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-left text-sm transition-colors hover:border-bold-violet hover:bg-muted disabled:opacity-50"
                    data-testid="tutor-starter"
                  >
                    <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-bold-violet-text" />
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-4">
            {messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="flex justify-end">
                  <p
                    className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-bold-violet px-3.5 py-2 text-sm text-white"
                    data-testid="tutor-message-user"
                  >
                    {m.content}
                  </p>
                </div>
              ) : (
                <div key={i}>
                  <div
                    className="max-w-full break-words rounded-2xl rounded-bl-md border border-border bg-background px-3.5 py-1.5 text-sm"
                    data-testid="tutor-message-assistant"
                  >
                    <TutorMarkdown text={m.content} />
                    {m.capped && (
                      <p
                        className="mb-1.5 mt-1 flex items-center gap-1.5 border-t border-border pt-1.5 text-xs text-muted-foreground"
                        data-testid="tutor-capped"
                      >
                        <Scissors className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {TUTOR_CAPPED_NOTE}
                      </p>
                    )}
                    {streaming && i === lastIndex && (
                      <span
                        className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-bold-violet align-middle motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  {i === lastIndex && !streaming && canType && (
                    <div className="mt-2 flex flex-wrap gap-1.5" data-testid="tutor-quick-actions">
                      {m.capped && (
                        <button
                          type="button"
                          onClick={() => send("Continue")}
                          className="rounded-full border border-bold-violet bg-background px-3 py-1.5 text-xs font-semibold text-bold-violet-text transition-colors hover:bg-muted max-sm:min-h-9"
                          data-testid="tutor-quick-continue"
                        >
                          Continue
                        </button>
                      )}
                      {TUTOR_QUICK_ACTIONS.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => send(a.prompt)}
                          className="rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium transition-colors hover:border-bold-violet hover:text-bold-violet-text max-sm:min-h-9"
                          data-testid={`tutor-quick-${a.id}`}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ),
            )}
            {streaming && messages[lastIndex]?.content === "" && (
              <p className="text-sm text-muted-foreground" data-testid="tutor-thinking">
                Thinking…
              </p>
            )}
          </div>

          {problem && (
            <div
              role="alert"
              className={cn(
                "mt-4 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm",
                problem.kind === "error"
                  ? "border-destructive/40 bg-destructive/10"
                  : "border-border bg-muted",
              )}
              data-testid={
                problem.kind === "error" || problem.kind === "too_long"
                  ? "tutor-error"
                  : `tutor-${problem.kind.replace("_", "-")}`
              }
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <p>{problem.message}</p>
                {(problem.kind === "error" || problem.kind === "slow_down") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-2 h-8 gap-1.5"
                    onClick={retry}
                    data-testid="tutor-retry"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Retry
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Composer */}
        <form
          className="border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <div className="flex items-end gap-2">
            <label htmlFor="tutor-input" className="sr-only">
              Ask the tutor
            </label>
            <textarea
              id="tutor-input"
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              rows={2}
              disabled={!canType}
              placeholder={
                !online
                  ? TUTOR_OFFLINE
                  : disabled
                    ? TUTOR_DISABLED
                    : classOff
                      ? TUTOR_CLASS_DISABLED
                      : unavailable
                        ? TUTOR_NOT_CONFIGURED
                        : `Ask about a concept${subject ? ` in ${subject.subject}` : ""}…`
              }
              aria-invalid={tooLong}
              aria-describedby="tutor-count"
              className="max-h-40 min-h-11 flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:border-bold-violet focus-visible:ring-2 focus-visible:ring-bold-violet/30 disabled:opacity-60 sm:text-sm"
              data-testid="tutor-input"
            />
            {streaming ? (
              <Button
                type="button"
                onClick={stop}
                className="h-11 w-11 shrink-0 rounded-full p-0"
                variant="outline"
                aria-label="Stop the answer"
                data-testid="tutor-stop"
              >
                <Square className="h-4 w-4 fill-current" />
              </Button>
            ) : (
              <Button
                type="submit"
                disabled={!canType || !input.trim() || tooLong}
                className="h-11 w-11 shrink-0 rounded-full bg-bold-violet p-0 text-white hover:bg-bold-violet/90"
                aria-label="Send"
                data-testid="tutor-send"
              >
                <ArrowUp className="h-5 w-5" />
              </Button>
            )}
          </div>
          <div className="mt-1.5 flex items-start justify-between gap-3 text-[0.7rem] text-muted-foreground">
            <p data-testid="tutor-disclaimer">{TUTOR_DISCLAIMER}</p>
            <p
              id="tutor-count"
              className={cn("shrink-0 tabular-nums", tooLong && "font-semibold text-destructive")}
              data-testid="tutor-count"
            >
              {tooLong
                ? `${input.length.toLocaleString()} / ${TUTOR_MAX_MESSAGE_CHARS.toLocaleString()} — too long`
                : left !== undefined && !unavailable
                  ? answersLeftLabel(left)
                  : `${input.length} / ${TUTOR_MAX_MESSAGE_CHARS.toLocaleString()}`}
            </p>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

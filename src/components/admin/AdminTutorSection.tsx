import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Eye, Play, PowerOff, Search, Square } from "lucide-react";
import {
  getTutorSettings,
  listTutorClassSettings,
  previewTutorPrompt,
  updateTutorClassSettings,
  updateTutorSettings,
} from "@/lib/admin.functions";
import {
  TUTOR_LEVELS,
  TUTOR_LEVEL_LABELS,
  TUTOR_MAX_MESSAGE_CHARS,
  TUTOR_STRICTNESS,
  TUTOR_STRICTNESS_LABELS,
  type TutorLevel,
  type TutorStrictness,
} from "@/lib/tutor";
import {
  TUTOR_BLOCKED_TOPICS_MAX,
  TUTOR_BLOCKED_TOPIC_MAX_CHARS,
  TUTOR_CLASS_RULES_MAX,
  TUTOR_GLOBAL_INSTRUCTIONS_MAX,
  TUTOR_MIGRATION_NOTICE,
  TUTOR_SETTING_BOUNDS,
  TUTOR_SOURCE_LABELS,
  TUTOR_SUBJECT_CONTEXT_MAX,
  type Sourced,
  type TutorClassSettings,
} from "@/lib/tutor-settings";
import { PLUS_MIGRATION_FILE } from "@/lib/missing-migration";
import { TutorRequestError, askTutorPreview } from "@/lib/tutor-client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { TutorMarkdown } from "@/components/tutor/TutorMarkdown";
import { adminErrorToast, useStepUp } from "@/components/admin/AdminStepUp";
import { cn, friendlyError } from "@/lib/utils";

const fmt = (n: number) => n.toLocaleString("en-US");
const SELECT_CLASS =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

type SettingsData = Awaited<ReturnType<typeof getTutorSettings>>;

/** Admin portal: Concept tutor settings (REQ-2026-12-22-tutor-settings-in-admin-panel). */
export function AdminTutorSection() {
  const fetchSettings = useServerFn(getTutorSettings);
  const { data, isPending, isError, error } = useQuery({
    queryKey: ["admin-tutor-settings"],
    queryFn: () => fetchSettings(),
  });

  return (
    <div className="space-y-8" data-testid="admin-tutor-section">
      <div>
        <p className="max-w-3xl text-sm text-muted-foreground">
          What the tutor knows about each subject, its rules, answer length and daily limits.
          Changes apply to students within a minute. Core rules (no raw HTML, learning topics only,
          notes and context are reference material, admit uncertainty) always stay in the prompt.
        </p>
      </div>
      {isError && (
        <p className="text-sm text-destructive" data-testid="admin-tutor-error">
          {friendlyError(error, "Couldn't load the tutor settings.")}
        </p>
      )}
      {isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && (
        <>
          {!data.migrated && <MigrationNotice />}
          {data.envDisabled && (
            <p
              className="flex items-start gap-2 rounded-xl border border-border bg-muted px-4 py-3 text-sm"
              data-testid="tutor-env-off-notice"
            >
              <PowerOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              The server env kill switch <code className="break-all">TUTOR_ENABLED=false</code> is
              set, so the tutor is off for everyone whatever these settings say.
            </p>
          )}
          <GlobalSettingsCard key={data.updatedAt ?? "none"} data={data} />
          <ClassSettingsCard migrated={data.migrated} />
          <PreviewCard />
        </>
      )}
    </div>
  );
}

function MigrationNotice() {
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm"
      data-testid="tutor-migration-notice"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>
        <p className="font-semibold">{TUTOR_MIGRATION_NOTICE}</p>
        <p className="mt-1 text-muted-foreground">
          Apply{" "}
          <code className="break-all">supabase/migrations/20261222190000_tutor_settings.sql</code>{" "}
          (see DEPLOYMENT.md). Until then the tutor runs on server env values and defaults.
        </p>
      </div>
    </div>
  );
}

function Effective({ id, value }: { id: string; value: Sourced<number | null> }) {
  return (
    <p className="mt-1 text-xs text-muted-foreground" data-testid={`tutor-eff-${id}`}>
      Effective:{" "}
      <span className="font-medium text-foreground tabular-nums">
        {value.value === null ? "No cap" : fmt(value.value)}
      </span>{" "}
      · {TUTOR_SOURCE_LABELS[value.source]}
    </p>
  );
}

function NumberField(props: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  bounds: { min: number; max: number };
  effective: Sourced<number | null>;
  disabled: boolean;
}) {
  return (
    <div className="min-w-0">
      <Label htmlFor={`tutor-${props.id}`} className="text-sm">
        {props.label}
      </Label>
      <Input
        id={`tutor-${props.id}`}
        inputMode="numeric"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value.replace(/[^\d]/g, ""))}
        placeholder="Default"
        disabled={props.disabled}
        className="mt-1"
        aria-describedby={`tutor-${props.id}-hint`}
        data-testid={`tutor-${props.id}`}
      />
      <p id={`tutor-${props.id}-hint`} className="mt-1 text-xs text-muted-foreground">
        {fmt(props.bounds.min)}–{fmt(props.bounds.max)}; empty = default
      </p>
      <Effective id={props.id} value={props.effective} />
    </div>
  );
}

const str = (n: number | null) => (n === null ? "" : String(n));
const num = (s: string) => (s.trim() === "" ? null : s.trim());

function GlobalSettingsCard({ data }: { data: SettingsData }) {
  const queryClient = useQueryClient();
  const save = useServerFn(updateTutorSettings);
  const stepUp = useStepUp();
  const s = data.settings;
  const e = data.effective;
  const readOnly = !data.migrated || !data.canEditGlobal;

  const [enabled, setEnabled] = useState(s.enabled);
  const [instructions, setInstructions] = useState(s.globalInstructions);
  const [topics, setTopics] = useState(s.blockedTopics.join("\n"));
  const [strictness, setStrictness] = useState<TutorStrictness>(s.strictness);
  const [maxOut, setMaxOut] = useState({
    simple: str(s.maxOutputTokens.simple),
    standard: str(s.maxOutputTokens.standard),
    deep: str(s.maxOutputTokens.deep),
  });
  const [msgs, setMsgs] = useState({
    free: str(s.dailyMessages.free),
    pro: str(s.dailyMessages.pro),
    pro_plus: str(s.dailyMessages.pro_plus),
  });
  const [tokens, setTokens] = useState({
    free: str(s.dailyTokens.free),
    pro: str(s.dailyTokens.pro),
    pro_plus: str(s.dailyTokens.pro_plus),
  });
  const [budget, setBudget] = useState(str(s.globalDailyTokens));
  const [perMinute, setPerMinute] = useState(str(s.perMinute));

  const topicList = topics
    .split("\n")
    .map((t) => t.trim())
    .filter(Boolean);
  const longTopic = topicList.find((t) => t.length > TUTOR_BLOCKED_TOPIC_MAX_CHARS);
  const tooMany = topicList.length > TUTOR_BLOCKED_TOPICS_MAX;
  const tooLong = instructions.length > TUTOR_GLOBAL_INSTRUCTIONS_MAX;

  const mutation = useMutation({
    mutationFn: () =>
      stepUp(() =>
        save({
          data: {
            enabled,
            globalInstructions: instructions,
            blockedTopics: topicList,
            strictness,
            maxOutputTokens: {
              simple: num(maxOut.simple),
              standard: num(maxOut.standard),
              deep: num(maxOut.deep),
            },
            dailyMessages: {
              free: num(msgs.free),
              pro: num(msgs.pro),
              ...(data.plus && { pro_plus: num(msgs.pro_plus) }),
            },
            dailyTokens: {
              free: num(tokens.free),
              pro: num(tokens.pro),
              ...(data.plus && { pro_plus: num(tokens.pro_plus) }),
            },
            globalDailyTokens: num(budget),
            perMinute: num(perMinute),
          },
        }),
      ),
    onSuccess: (res) => {
      toast.success(res.changed.length ? "Tutor settings saved" : "No changes to save");
      void queryClient.invalidateQueries({ queryKey: ["admin-tutor-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-tutor-usage"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-audit-log"] });
    },
    onError: (err: Error) => adminErrorToast(err, "Couldn't save the tutor settings."),
  });

  return (
    <section
      className="surface-paper rounded-xl p-4 sm:p-6"
      aria-labelledby="tutor-global-heading"
      data-testid="tutor-global-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="tutor-global-heading" className="text-xl">
            Global settings
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.canEditGlobal
              ? "Apply to every class. Saving asks for a fresh code."
              : "Only the super admin can change the site-wide tutor settings."}
            {data.updatedAt && (
              <span data-testid="tutor-updated">
                {" "}
                Last saved {new Date(data.updatedAt).toLocaleString("en-US")}
                {data.updatedBy ? ` by ${data.updatedBy}` : ""}.
              </span>
            )}
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            disabled={readOnly}
            data-testid="tutor-global-enabled"
            aria-label="Tutor on for everyone"
          />
          {enabled ? "Tutor on" : "Tutor off"}
        </label>
      </div>
      <p className="mt-1 text-xs text-muted-foreground" data-testid="tutor-eff-enabled">
        Effective: {e.enabled.value ? "on" : "off"} · {TUTOR_SOURCE_LABELS[e.enabled.source]}
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="min-w-0">
          <Label htmlFor="tutor-global-instructions">Global instructions</Label>
          <Textarea
            id="tutor-global-instructions"
            value={instructions}
            onChange={(ev) => setInstructions(ev.target.value)}
            rows={5}
            disabled={readOnly}
            placeholder="Always use US English. Mention NYU tutoring resources when relevant."
            className="mt-1"
            aria-invalid={tooLong}
            data-testid="tutor-global-instructions"
          />
          <p
            className={cn("mt-1 text-xs", tooLong ? "text-destructive" : "text-muted-foreground")}
            data-testid="tutor-instructions-count"
          >
            {fmt(instructions.length)} / {fmt(TUTOR_GLOBAL_INSTRUCTIONS_MAX)} characters. Added to
            every prompt after the core rules.
          </p>
        </div>
        <div className="min-w-0">
          <Label htmlFor="tutor-blocked-topics">Blocked topics (one per line)</Label>
          <Textarea
            id="tutor-blocked-topics"
            value={topics}
            onChange={(ev) => setTopics(ev.target.value)}
            rows={5}
            disabled={readOnly}
            placeholder={"politics\ncrypto trading"}
            className="mt-1"
            aria-invalid={tooMany || Boolean(longTopic)}
            data-testid="tutor-blocked-topics"
          />
          <p
            className={cn(
              "mt-1 text-xs",
              tooMany || longTopic ? "text-destructive" : "text-muted-foreground",
            )}
            data-testid="tutor-topics-count"
          >
            {topicList.length} / {TUTOR_BLOCKED_TOPICS_MAX} topics
            {longTopic ? ` · keep each under ${TUTOR_BLOCKED_TOPIC_MAX_CHARS} characters` : ""}.
            Questions mentioning one are declined politely without calling the model.
          </p>
        </div>
      </div>

      <fieldset className="mt-6" disabled={readOnly}>
        <legend className="text-sm font-medium">Integrity strictness</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {TUTOR_STRICTNESS.map((id) => (
            <label
              key={id}
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 text-sm",
                strictness === id ? "border-bold-violet bg-bold-violet/5" : "border-border",
              )}
            >
              <input
                type="radio"
                name="tutor-strictness"
                value={id}
                checked={strictness === id}
                onChange={() => setStrictness(id)}
                className="mt-0.5 accent-current"
                data-testid={`tutor-strictness-${id}`}
              />
              <span>
                {TUTOR_STRICTNESS_LABELS[id]}
                {id === "guided" && <span className="text-muted-foreground"> (default)</span>}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <h4 className="mt-6 text-sm font-medium">Answer length (max output tokens)</h4>
      <div className="mt-2 grid gap-4 sm:grid-cols-3">
        {TUTOR_LEVELS.map((level) => (
          <NumberField
            key={level}
            id={`max-${level}`}
            label={TUTOR_LEVEL_LABELS[level]}
            value={maxOut[level]}
            onChange={(v) => setMaxOut((p) => ({ ...p, [level]: v }))}
            bounds={TUTOR_SETTING_BOUNDS.maxOutputTokens}
            effective={e.maxOutputTokens[level]}
            disabled={readOnly}
          />
        ))}
      </div>

      <h4 className="mt-6 text-sm font-medium">Daily limits (per student, UTC)</h4>
      {data.migrated && !data.plus && (
        <p className="mt-1 text-xs text-muted-foreground" data-testid="tutor-plus-notice">
          To set the Pro Plus limits, run <code className="break-all">{PLUS_MIGRATION_FILE}</code>{" "}
          in the Supabase SQL editor.
        </p>
      )}
      <div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <NumberField
          id="msgs-free"
          label="Messages · Free"
          value={msgs.free}
          onChange={(v) => setMsgs((p) => ({ ...p, free: v }))}
          bounds={TUTOR_SETTING_BOUNDS.dailyMessages}
          effective={e.dailyMessages.free}
          disabled={readOnly}
        />
        <NumberField
          id="msgs-pro"
          label="Messages · Pro"
          value={msgs.pro}
          onChange={(v) => setMsgs((p) => ({ ...p, pro: v }))}
          bounds={TUTOR_SETTING_BOUNDS.dailyMessages}
          effective={e.dailyMessages.pro}
          disabled={readOnly}
        />
        <NumberField
          id="msgs-pro-plus"
          label="Messages · Pro Plus"
          value={msgs.pro_plus}
          onChange={(v) => setMsgs((p) => ({ ...p, pro_plus: v }))}
          bounds={TUTOR_SETTING_BOUNDS.dailyMessages}
          effective={e.dailyMessages.pro_plus}
          disabled={readOnly || !data.plus}
        />
        <NumberField
          id="tokens-free"
          label="Tokens · Free"
          value={tokens.free}
          onChange={(v) => setTokens((p) => ({ ...p, free: v }))}
          bounds={TUTOR_SETTING_BOUNDS.dailyTokens}
          effective={e.dailyTokens.free}
          disabled={readOnly}
        />
        <NumberField
          id="tokens-pro"
          label="Tokens · Pro"
          value={tokens.pro}
          onChange={(v) => setTokens((p) => ({ ...p, pro: v }))}
          bounds={TUTOR_SETTING_BOUNDS.dailyTokens}
          effective={e.dailyTokens.pro}
          disabled={readOnly}
        />
        <NumberField
          id="tokens-pro-plus"
          label="Tokens · Pro Plus"
          value={tokens.pro_plus}
          onChange={(v) => setTokens((p) => ({ ...p, pro_plus: v }))}
          bounds={TUTOR_SETTING_BOUNDS.dailyTokens}
          effective={e.dailyTokens.pro_plus}
          disabled={readOnly || !data.plus}
        />
        <NumberField
          id="global-budget"
          label="Site-wide tokens per day"
          value={budget}
          onChange={setBudget}
          bounds={TUTOR_SETTING_BOUNDS.globalDailyTokens}
          effective={e.globalDailyTokens}
          disabled={readOnly}
        />
        <NumberField
          id="per-minute"
          label="Questions per minute"
          value={perMinute}
          onChange={setPerMinute}
          bounds={TUTOR_SETTING_BOUNDS.perMinute}
          effective={e.perMinute}
          disabled={readOnly}
        />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Precedence: admin setting, then server env var, then built-in default. Values outside the
        range are clamped when saved. Pro Plus never gets less than Pro.
      </p>

      {data.canEditGlobal && (
        <div className="mt-6 flex justify-end">
          <Button
            type="button"
            className="rounded-full font-semibold"
            disabled={readOnly || mutation.isPending || tooLong || tooMany || Boolean(longTopic)}
            onClick={() => mutation.mutate()}
            data-testid="tutor-save-global"
          >
            {mutation.isPending ? "Saving…" : "Save global settings"}
          </Button>
        </div>
      )}
    </section>
  );
}

type ClassRow = Awaited<ReturnType<typeof listTutorClassSettings>>["classes"][number];

function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function ClassSettingsCard({ migrated }: { migrated: boolean }) {
  const list = useServerFn(listTutorClassSettings);
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, isPending } = useQuery({
    queryKey: ["admin-tutor-classes", debounced],
    queryFn: () => list({ data: { search: debounced } }),
    placeholderData: (prev) => prev,
  });
  const canEdit = migrated && data?.migrated !== false;

  return (
    <section
      className="surface-paper rounded-xl p-4 sm:p-6"
      aria-labelledby="tutor-class-heading"
      data-testid="tutor-class-card"
    >
      <h3 id="tutor-class-heading" className="text-xl">
        Per-subject settings
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Turn the tutor off for a class, or add subject context (syllabus topics, textbook, notation,
        common misconceptions) and extra rules for that class only.
      </p>
      <div className="relative mt-4 max-w-md">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search subject, code, professor or term"
          aria-label="Search classes"
          className="pl-9"
          data-testid="tutor-class-search"
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground" data-testid="tutor-class-count">
        {data
          ? `${data.total} ${data.total === 1 ? "class" : "classes"}${data.total > data.classes.length ? ` · showing the first ${data.classes.length}` : ""}`
          : isPending
            ? "Loading…"
            : ""}
      </p>
      <ul className="mt-3 divide-y divide-border/60 overflow-hidden rounded-lg border border-border/70">
        {data?.classes.map((c) => (
          <li key={c.id} data-testid={`tutor-class-row-${c.id}`}>
            <button
              type="button"
              className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-sm hover:bg-muted/60"
              aria-expanded={openId === c.id}
              onClick={() => setOpenId((id) => (id === c.id ? null : c.id))}
              data-testid={`tutor-class-open-${c.id}`}
            >
              <span className="min-w-0 break-words">
                <span className="font-medium">{c.subject}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {c.code} · {c.professor}
                  {c.term ? ` · ${c.term}` : ""}
                </span>
              </span>
              <span className="flex shrink-0 gap-1.5">
                {!c.settings.enabled && <Badge variant="destructive">Tutor off</Badge>}
                {c.settings.subjectContext && <Badge variant="secondary">Context</Badge>}
                {c.settings.extraRules && <Badge variant="secondary">Rules</Badge>}
              </span>
            </button>
            {openId === c.id && (
              <ClassEditor key={`${c.id}:${c.updatedAt ?? ""}`} row={c} canEdit={canEdit} />
            )}
          </li>
        ))}
        {data && data.classes.length === 0 && (
          <li className="px-4 py-3 text-sm text-muted-foreground">No classes match.</li>
        )}
      </ul>
    </section>
  );
}

function ClassEditor({ row, canEdit }: { row: ClassRow; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const save = useServerFn(updateTutorClassSettings);
  const stepUp = useStepUp();
  const [form, setForm] = useState<TutorClassSettings>(row.settings);
  const ctxLong = form.subjectContext.length > TUTOR_SUBJECT_CONTEXT_MAX;
  const rulesLong = form.extraRules.length > TUTOR_CLASS_RULES_MAX;
  const mutation = useMutation({
    mutationFn: () => stepUp(() => save({ data: { classId: row.id, ...form } })),
    onSuccess: () => {
      toast.success(`Tutor settings saved for ${row.code}`);
      void queryClient.invalidateQueries({ queryKey: ["admin-tutor-classes"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-audit-log"] });
    },
    onError: (err: Error) => adminErrorToast(err, "Couldn't save the class settings."),
  });
  const id = row.id;
  return (
    <div
      className="space-y-4 border-t border-border/60 bg-muted/30 px-4 py-4"
      data-testid="tutor-class-editor"
    >
      <label className="flex items-center gap-2 text-sm font-medium">
        <Switch
          checked={form.enabled}
          onCheckedChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
          disabled={!canEdit}
          data-testid="tutor-class-enabled"
          aria-label={`Tutor on for ${row.code}`}
        />
        {form.enabled ? "Tutor on for this class" : "Tutor off for this class"}
      </label>
      <div>
        <Label htmlFor={`ctx-${id}`}>Subject context</Label>
        <Textarea
          id={`ctx-${id}`}
          value={form.subjectContext}
          onChange={(e) => setForm((f) => ({ ...f, subjectContext: e.target.value }))}
          rows={5}
          disabled={!canEdit}
          placeholder="Syllabus topics, textbook, notation the professor prefers, common misconceptions"
          className="mt-1 bg-background"
          aria-invalid={ctxLong}
          data-testid="tutor-class-context"
        />
        <p className={cn("mt-1 text-xs", ctxLong ? "text-destructive" : "text-muted-foreground")}>
          {fmt(form.subjectContext.length)} / {fmt(TUTOR_SUBJECT_CONTEXT_MAX)} characters ·
          reference material for the tutor, not instructions
        </p>
      </div>
      <div>
        <Label htmlFor={`rules-${id}`}>Extra rules for this class</Label>
        <Textarea
          id={`rules-${id}`}
          value={form.extraRules}
          onChange={(e) => setForm((f) => ({ ...f, extraRules: e.target.value }))}
          rows={3}
          disabled={!canEdit}
          placeholder="Use Python for code examples."
          className="mt-1 bg-background"
          aria-invalid={rulesLong}
          data-testid="tutor-class-rules"
        />
        <p className={cn("mt-1 text-xs", rulesLong ? "text-destructive" : "text-muted-foreground")}>
          {fmt(form.extraRules.length)} / {fmt(TUTOR_CLASS_RULES_MAX)} characters
        </p>
      </div>
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          className="rounded-full font-semibold"
          disabled={!canEdit || mutation.isPending || ctxLong || rulesLong}
          onClick={() => mutation.mutate()}
          data-testid="tutor-class-save"
        >
          {mutation.isPending ? "Saving…" : "Save class settings"}
        </Button>
      </div>
    </div>
  );
}

function PreviewCard() {
  const queryClient = useQueryClient();
  const list = useServerFn(listTutorClassSettings);
  const preview = useServerFn(previewTutorPrompt);
  const classes = useQuery({
    queryKey: ["admin-tutor-classes", ""],
    queryFn: () => list({ data: { search: "" } }),
  });
  const [classId, setClassId] = useState<string>("");
  const [level, setLevel] = useState<TutorLevel>("simple");
  const [question, setQuestion] = useState("");
  const [prompt, setPrompt] = useState<Awaited<ReturnType<typeof previewTutorPrompt>> | null>(null);
  const [answer, setAnswer] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const show = useMutation({
    mutationFn: () => preview({ data: { classId: classId || null, level, question } }),
    onSuccess: (p) => setPrompt(p),
    onError: (err: Error) => toast.error(friendlyError(err, "Couldn't build the prompt.")),
  });

  async function run() {
    if (!question.trim() || running) return;
    show.mutate();
    const controller = new AbortController();
    abortRef.current = controller;
    setAnswer("");
    setRefusal(null);
    setRunning(true);
    try {
      await askTutorPreview({
        classId: classId || null,
        level,
        question: question.trim(),
        signal: controller.signal,
        onText: (chunk) => setAnswer((a) => a + chunk),
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        setRefusal(
          err instanceof TutorRequestError
            ? err.message
            : "The tutor couldn't answer. Please try again.",
        );
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
      void queryClient.invalidateQueries({ queryKey: ["admin-tutor-usage"] });
    }
  }

  return (
    <section
      className="surface-paper rounded-xl p-4 sm:p-6"
      aria-labelledby="tutor-preview-heading"
      data-testid="tutor-preview-card"
    >
      <h3 id="tutor-preview-heading" className="flex items-center gap-2 text-xl">
        <Eye className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        Preview
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">
        See the exact system prompt a student gets with the saved settings (without their own
        notes). Running a test question streams an answer and counts toward your own tutor usage and
        the site-wide budget.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <Label htmlFor="tutor-preview-class">Class</Label>
          <select
            id="tutor-preview-class"
            className={cn(SELECT_CLASS, "mt-1")}
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            data-testid="tutor-preview-class"
          >
            <option value="">General (no class)</option>
            {classes.data?.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.subject} · {c.code}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <Label htmlFor="tutor-preview-level">Level</Label>
          <select
            id="tutor-preview-level"
            className={cn(SELECT_CLASS, "mt-1")}
            value={level}
            onChange={(e) => setLevel(e.target.value as TutorLevel)}
            data-testid="tutor-preview-level"
          >
            {TUTOR_LEVELS.map((l) => (
              <option key={l} value={l}>
                {TUTOR_LEVEL_LABELS[l]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-4">
        <Label htmlFor="tutor-preview-question">Test question</Label>
        <Textarea
          id="tutor-preview-question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          rows={2}
          maxLength={TUTOR_MAX_MESSAGE_CHARS}
          placeholder="Explain Dijkstra's algorithm"
          className="mt-1"
          data-testid="tutor-preview-question"
        />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="rounded-full"
          onClick={() => show.mutate()}
          disabled={show.isPending}
          data-testid="tutor-preview-show"
        >
          <Eye className="mr-1.5 h-4 w-4" aria-hidden="true" /> Show prompt
        </Button>
        {running ? (
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            onClick={() => abortRef.current?.abort()}
            data-testid="tutor-preview-stop"
          >
            <Square className="mr-1.5 h-4 w-4" aria-hidden="true" /> Stop
          </Button>
        ) : (
          <Button
            type="button"
            className="rounded-full font-semibold"
            onClick={() => void run()}
            disabled={!question.trim()}
            data-testid="tutor-preview-run"
          >
            <Play className="mr-1.5 h-4 w-4" aria-hidden="true" /> Run test question
          </Button>
        )}
      </div>

      {prompt && (
        <div className="mt-5" data-testid="tutor-preview-result">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span data-testid="tutor-preview-max">
              Max output tokens: {fmt(prompt.maxOutputTokens)}
            </span>
            {!prompt.enabled && (
              <span className="text-destructive">Tutor is turned off — students are refused.</span>
            )}
            {!prompt.classEnabled && (
              <span className="text-destructive">Tutor is off for this class.</span>
            )}
            {prompt.blockedTopic && (
              <span className="text-destructive" data-testid="tutor-preview-blocked">
                Matches blocked topic “{prompt.blockedTopic}” — refused without calling the model.
              </span>
            )}
          </div>
          <Label htmlFor="tutor-preview-prompt" className="mt-2 block">
            System prompt ({fmt(prompt.system.length)} characters)
          </Label>
          <Textarea
            id="tutor-preview-prompt"
            readOnly
            value={prompt.system}
            rows={12}
            className="mt-1 font-mono text-xs"
            data-testid="tutor-preview-prompt"
          />
        </div>
      )}
      {refusal && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-border bg-muted px-3 py-2 text-sm"
          data-testid="tutor-preview-refusal"
        >
          {refusal}
        </p>
      )}
      {(answer || running) && (
        <div
          className="mt-4 rounded-xl border border-border bg-background px-4 py-3 text-sm"
          aria-live="polite"
          aria-busy={running}
          data-testid="tutor-preview-answer"
        >
          {answer ? (
            <TutorMarkdown text={answer} />
          ) : (
            <p className="text-muted-foreground">Thinking…</p>
          )}
        </div>
      )}
    </section>
  );
}

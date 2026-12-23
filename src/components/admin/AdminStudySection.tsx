import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, PowerOff } from "lucide-react";
import { getStudySettings, updateStudySettings } from "@/lib/admin.functions";
import { DEFAULT_STUDY_SETTINGS, STUDY_BOUNDS, STUDY_MIGRATION_NOTICE } from "@/lib/study-settings";
import {
  PLUS_MIGRATION_FILE,
  STUDY_MIGRATION_FILE,
  TRIAL_MIGRATION_FILE,
} from "@/lib/missing-migration";
import { FREE_SUMMARIES_PER_WEEK } from "@/lib/plan-usage";
import { STUDY_ACCESS_KEY } from "@/lib/study-access";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { adminErrorToast, useStepUp } from "@/components/admin/AdminStepUp";
import { friendlyError } from "@/lib/utils";

const fmt = (n: number) => n.toLocaleString("en-US");
type Data = Awaited<ReturnType<typeof getStudySettings>>;

/** Admin portal: study mode's off switch, limits and today's use. */
export function AdminStudySection() {
  const fetchSettings = useServerFn(getStudySettings);
  const { data, isPending, isError, error } = useQuery({
    queryKey: ["admin-study-settings"],
    queryFn: () => fetchSettings(),
  });

  return (
    <div className="space-y-8" data-testid="admin-study-section">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Flashcards and practice tests made from each student's own notes. While it is off, only
        admins can use it: open{" "}
        <Link to="/study" className="font-medium text-foreground underline underline-offset-2">
          Study
        </Link>{" "}
        to try it on your own notes. Turning it off hides everything and deletes nothing; cards come
        back when it is turned on again.
      </p>
      {isError && (
        <p className="text-sm text-destructive" data-testid="admin-study-error">
          {friendlyError(error, "Couldn't load the study mode settings.")}
        </p>
      )}
      {isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && (
        <>
          {data.missingFile && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm"
              data-testid="study-migration-notice"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  {data.missingFile === STUDY_MIGRATION_FILE
                    ? STUDY_MIGRATION_NOTICE
                    : data.missingFile === TRIAL_MIGRATION_FILE
                      ? "Run the SQL file for the Free card limit."
                      : data.missingFile === PLUS_MIGRATION_FILE
                        ? "Run the SQL file for Pro Plus."
                        : "Study mode needs the plans SQL file."}
                </p>
                <p className="mt-1 text-muted-foreground">
                  Paste <code className="break-all">{data.missingFile}</code> into the Supabase SQL
                  editor (see DEPLOYMENT.md).{" "}
                  {data.missingFile === TRIAL_MIGRATION_FILE
                    ? "Until then the Free number counts sets of cards and tests, as before, not cards."
                    : data.missingFile === PLUS_MIGRATION_FILE
                      ? "Until then nobody can get Pro Plus. Everything else works as before."
                      : "Until then study mode is off for everyone."}
                </p>
              </div>
            </div>
          )}
          {data.envDisabled && (
            <p
              className="flex items-start gap-2 rounded-xl border border-border bg-muted px-4 py-3 text-sm"
              data-testid="study-env-off-notice"
            >
              <PowerOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                The server setting <code className="break-all">STUDY_ENABLED=false</code> is set, so
                study mode is off for everyone, admins too, whatever is chosen here.
              </span>
            </p>
          )}
          {data.usage && <TodayCard data={data} usage={data.usage} />}
          <SettingsCard key={data.updatedAt ?? "none"} data={data} />
        </>
      )}
    </div>
  );
}

function TodayCard({ data, usage }: { data: Data; usage: NonNullable<Data["usage"]> }) {
  const { siteDaily, siteUnlimited } = data.settings;
  const reached = !siteUnlimited && usage.calls >= siteDaily;
  return (
    <section
      className="surface-paper rounded-xl p-4 sm:p-6"
      aria-labelledby="study-today-heading"
      data-testid="study-today"
    >
      <h3 id="study-today-heading" className="text-xl">
        Today
      </h3>
      <p className="mt-2 text-sm">
        <span className="text-2xl font-semibold tabular-nums" data-testid="study-today-calls">
          {fmt(usage.calls)}
        </span>{" "}
        {siteUnlimited ? "generations (no site-wide limit)" : `of ${fmt(siteDaily)} generations`}
        <span className="text-muted-foreground">
          {" "}
          by {fmt(usage.people)} {usage.people === 1 ? "person" : "people"}
          {usage.failed > 0 && `, ${fmt(usage.failed)} failed`}. Starts again at midnight UTC.
        </span>
      </p>
      {reached && (
        <p className="mt-2 text-sm font-medium" data-testid="study-today-reached">
          The site-wide limit is reached, so nobody can make cards or tests until then. Reviewing
          still works.
        </p>
      )}
    </section>
  );
}

function NumberField(props: {
  id: string;
  label: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
  fallback: number;
  bounds: { min: number; max: number };
  disabled: boolean;
}) {
  const id = `study-${props.id}`;
  return (
    <div className="min-w-0">
      <Label htmlFor={id}>{props.label}</Label>
      <Input
        id={id}
        inputMode="numeric"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value.replace(/[^\d]/g, ""))}
        placeholder={String(props.fallback)}
        disabled={props.disabled}
        className="mt-1"
        aria-describedby={`${id}-hint`}
        data-testid={id}
      />
      <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
        {fmt(props.bounds.min)}–{fmt(props.bounds.max)}; empty = {fmt(props.fallback)}. {props.hint}
      </p>
    </div>
  );
}

function SettingsCard({ data }: { data: Data }) {
  const queryClient = useQueryClient();
  const save = useServerFn(updateStudySettings);
  const stepUp = useStepUp();
  const s = data.settings;
  const readOnly = !data.migrated || !data.canEdit;
  // The Free number counts cards once its SQL file has run, and sets of cards and tests before.
  const cards = data.missingFile === null || data.missingFile === PLUS_MIGRATION_FILE;
  const [enabled, setEnabled] = useState(s.enabled);
  const [free, setFree] = useState(String(s.daily.free));
  const [pro, setPro] = useState(String(s.daily.pro));
  const [proPlus, setProPlus] = useState(String(s.daily.pro_plus));
  const [site, setSite] = useState(String(s.siteDaily));
  const [unlimited, setUnlimited] = useState(s.siteUnlimited);

  const mutation = useMutation({
    mutationFn: () =>
      stepUp(() =>
        save({
          data: {
            enabled,
            daily: { free, pro, ...(data.plus && { pro_plus: proPlus }) },
            siteDaily: site,
            siteUnlimited: unlimited,
          },
        }),
      ),
    onSuccess: (res) => {
      toast.success(res.changed.length ? "Study mode settings saved" : "No changes to save");
      void queryClient.invalidateQueries({ queryKey: ["admin-study-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-audit-log"] });
      void queryClient.invalidateQueries({ queryKey: STUDY_ACCESS_KEY });
    },
    onError: (err: Error) => adminErrorToast(err, "Couldn't save the study mode settings."),
  });

  return (
    <section
      className="surface-paper rounded-xl p-4 sm:p-6"
      aria-labelledby="study-settings-heading"
      data-testid="study-settings-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="study-settings-heading" className="text-xl">
            Settings
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.canEdit
              ? "Saving asks you to confirm it's you."
              : "Only the super admin can change these."}
            {data.updatedBy && data.updatedAt && (
              <span data-testid="study-updated">
                {" "}
                Last saved {new Date(data.updatedAt).toLocaleString("en-US")} by {data.updatedBy}.
              </span>
            )}
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            disabled={readOnly}
            data-testid="study-enabled"
            aria-label="Study mode on for students"
          />
          {enabled ? "On for students" : "Off for students"}
        </label>
      </div>

      <p className="mt-6 max-w-3xl text-sm text-muted-foreground">
        One generation is one set of cards or one practice test: one paid AI call.{" "}
        {cards &&
          "Free students have a number of cards instead, and practice tests are for Pro and Pro Plus. "}
        Reviewing cards and writing them by hand use no AI and are never limited.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <NumberField
          id="daily-free"
          label={cards ? "AI cards a day · Free" : "Per student per day · Free"}
          hint={
            cards
              ? "0 means AI cards are Pro only."
              : `Free students also get ${FREE_SUMMARIES_PER_WEEK} summaries a week.`
          }
          value={free}
          onChange={setFree}
          fallback={DEFAULT_STUDY_SETTINGS.daily.free}
          bounds={cards ? STUDY_BOUNDS.dailyFree : { ...STUDY_BOUNDS.dailyFree, min: 1 }}
          disabled={readOnly}
        />
        <NumberField
          id="daily-pro"
          label={cards ? "AI generations a day · Pro" : "Per student per day · Pro"}
          hint="Admins get 5 times this."
          value={pro}
          onChange={setPro}
          fallback={DEFAULT_STUDY_SETTINGS.daily.pro}
          bounds={STUDY_BOUNDS.dailyPro}
          disabled={readOnly}
        />
        <NumberField
          id="daily-pro-plus"
          label={cards ? "AI generations a day · Pro Plus" : "Per student per day · Pro Plus"}
          hint="Never less than Pro."
          value={proPlus}
          onChange={setProPlus}
          fallback={DEFAULT_STUDY_SETTINGS.daily.pro_plus}
          bounds={STUDY_BOUNDS.dailyProPlus}
          disabled={readOnly || !data.plus}
        />
        <div className="min-w-0">
          <NumberField
            id="site-daily"
            label="Whole site per day"
            hint="Everyone together, failed ones and admins included."
            value={site}
            onChange={setSite}
            fallback={DEFAULT_STUDY_SETTINGS.siteDaily}
            bounds={STUDY_BOUNDS.siteDaily}
            disabled={readOnly || unlimited}
          />
          <label className="mt-3 flex items-center gap-2 text-sm">
            <Checkbox
              checked={unlimited}
              onCheckedChange={(v) => setUnlimited(v === true)}
              disabled={readOnly}
              data-testid="study-site-unlimited"
            />
            No site-wide limit
          </label>
          {unlimited && (
            <p className="mt-1 text-xs text-destructive" data-testid="study-unlimited-warning">
              Then only the per-student limits hold back the AI bill.
            </p>
          )}
        </div>
      </div>

      {data.canEdit && (
        <div className="mt-6 flex justify-end">
          <Button
            type="button"
            className="rounded-full font-semibold"
            disabled={readOnly || mutation.isPending}
            onClick={() => mutation.mutate()}
            data-testid="study-save"
          >
            {mutation.isPending ? "Saving…" : "Save study mode settings"}
          </Button>
        </div>
      )}
    </section>
  );
}

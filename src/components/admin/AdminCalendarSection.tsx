import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  getCalendarAdmin,
  updateCalendarEvent,
  type AdminCalendarEvent,
} from "@/lib/admin-calendar.functions";
import {
  CALENDAR_EVENT_KINDS,
  CALENDAR_KIND_LABELS,
  NO_CLASS_KINDS,
  WEEKDAY_NAMES,
  isCalendarKind,
  isIsoDate,
  isoWeekday,
  type CalendarEventKind,
} from "@/lib/academic-calendar";
import { adminErrorToast, useStepUp } from "@/components/admin/AdminStepUp";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const QUERY_KEY = ["admin-calendar"] as const;
const ALL_TERMS = "__all";

type Form = {
  id: string | null;
  universityId: string;
  term: string;
  kind: CalendarEventKind;
  startDate: string;
  endDate: string;
  followsWeekday: string;
  label: string;
  sourceUrl: string;
};

const SHORT_KIND: Record<CalendarEventKind, string> = {
  term_start: "Term starts",
  classes_end: "Classes end",
  finals_start: "Finals start",
  finals_end: "Finals end",
  term_end: "Term ends",
  holiday: "Holiday",
  no_classes: "No classes",
  reading_day: "Reading day",
  classes_follow: "Substitution day",
};

/** "Mon, Sep 7, 2026" for a "YYYY-MM-DD" date. */
function niceDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(Date.UTC(y!, m! - 1, d!, 12)));
}

function kindTone(kind: string): string {
  if (NO_CLASS_KINDS.includes(kind as CalendarEventKind))
    return "border-transparent bg-destructive/10 text-foreground";
  if (kind === "classes_follow") return "border-transparent bg-bold-violet/15 text-foreground";
  return "border-transparent bg-muted text-foreground";
}

/** Sorts terms by their earliest event ("Fall 2026" before "Spring 2027"). */
function termsInOrder(events: AdminCalendarEvent[]): string[] {
  const first = new Map<string, string>();
  for (const e of events) {
    const prev = first.get(e.term);
    if (!prev || e.startDate < prev) first.set(e.term, e.startDate);
  }
  return [...first.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([t]) => t);
}

/**
 * Admin portal: the university's academic calendar (term dates, last day of classes, finals,
 * holidays, breaks and substitution days). The countdown, class timer and reminders follow it.
 */
export function AdminCalendarSection() {
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const fetchCalendar = useServerFn(getCalendarAdmin);
  const create = useServerFn(createCalendarEvent);
  const update = useServerFn(updateCalendarEvent);
  const remove = useServerFn(deleteCalendarEvent);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => fetchCalendar(),
  });

  const [universityId, setUniversityId] = useState("");
  const [term, setTerm] = useState(ALL_TERMS);
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<AdminCalendarEvent | null>(null);

  const universities = useMemo(() => data?.universities ?? [], [data?.universities]);
  useEffect(() => {
    if (!universities.length || universities.some((u) => u.id === universityId)) return;
    // NYU first when the super admin sees several universities.
    const withEvents = universities.find((u) => data?.events.some((e) => e.universityId === u.id));
    setUniversityId((withEvents ?? universities[0]!).id);
  }, [universities, universityId, data?.events]);

  const uniEvents = useMemo(
    () => (data?.events ?? []).filter((e) => e.universityId === universityId),
    [data?.events, universityId],
  );
  const terms = useMemo(() => termsInOrder(uniEvents), [uniEvents]);
  useEffect(() => {
    if (term !== ALL_TERMS && !terms.includes(term)) setTerm(ALL_TERMS);
  }, [terms, term]);
  const shown = useMemo(
    () =>
      uniEvents
        .filter((e) => term === ALL_TERMS || e.term === term)
        .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.kind.localeCompare(b.kind)),
    [uniEvents, term],
  );

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const save = useMutation({
    mutationFn: (f: Form) => {
      const payload = {
        universityId: f.universityId,
        term: f.term,
        kind: f.kind,
        startDate: f.startDate,
        endDate: NO_CLASS_KINDS.includes(f.kind) && f.endDate ? f.endDate : null,
        followsWeekday: f.kind === "classes_follow" ? Number(f.followsWeekday) : null,
        label: f.label,
        sourceUrl: f.sourceUrl.trim() || null,
      };
      return stepUp(() =>
        f.id ? update({ data: { id: f.id, ...payload } }) : create({ data: payload }),
      );
    },
    onSuccess: (_r, f) => {
      toast.success(f.id ? "Calendar event saved" : "Calendar event added");
      setForm(null);
      invalidate();
    },
    onError: (e: Error) => {
      adminErrorToast(e, "Couldn't save the event. Please try again.");
    },
  });

  const del = useMutation({
    mutationFn: (e: AdminCalendarEvent) => stepUp(() => remove({ data: { id: e.id } })),
    onSuccess: () => {
      toast.success("Calendar event deleted");
      setToDelete(null);
      invalidate();
    },
    onError: (e: Error) => adminErrorToast(e, "Couldn't delete the event. Please try again."),
  });

  const openNew = () => {
    setFormError(null);
    setForm({
      id: null,
      universityId,
      term: term === ALL_TERMS ? (terms[terms.length - 1] ?? "") : term,
      kind: "holiday",
      startDate: "",
      endDate: "",
      followsWeekday: "0",
      label: "",
      sourceUrl: "",
    });
  };
  const openEdit = (e: AdminCalendarEvent) => {
    setFormError(null);
    setForm({
      id: e.id,
      universityId: e.universityId,
      term: e.term,
      kind: isCalendarKind(e.kind) ? e.kind : "holiday",
      startDate: e.startDate,
      endDate: e.endDate ?? "",
      followsWeekday: String(e.followsWeekday ?? 0),
      label: e.label,
      sourceUrl: e.sourceUrl ?? "",
    });
  };

  const submit = () => {
    if (!form) return;
    if (!form.term.trim()) return setFormError("Enter the term, e.g. Fall 2026.");
    if (!isIsoDate(form.startDate)) return setFormError("Pick the date.");
    if (form.endDate && form.endDate < form.startDate)
      return setFormError("The end date is before the start date.");
    setFormError(null);
    save.mutate(form, {
      onError: (e) => setFormError(e.message === "Cancelled" ? null : e.message),
    });
  };

  const uniName = universities.find((u) => u.id === universityId)?.name ?? "";

  return (
    <section
      className="surface-paper rounded-xl p-4 sm:p-6"
      aria-labelledby="calendar-heading"
      data-testid="admin-calendar"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="calendar-heading" className="text-2xl">
            Academic calendar
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Term dates, last day of classes, finals, holidays and substitution days. The next
            lecture countdown, class timer and class reminders follow these dates: no classes on
            holidays and breaks, and none after the last day of classes.
          </p>
        </div>
        <Button
          onClick={openNew}
          disabled={!universityId}
          className="rounded-full"
          data-testid="admin-calendar-add"
        >
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Add event
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap items-end gap-3">
        {universities.length > 1 && (
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="calendar-university">University</Label>
            <select
              id="calendar-university"
              value={universityId}
              onChange={(e) => setUniversityId(e.target.value)}
              className="h-9 max-w-full rounded-md border border-input bg-background px-3 text-sm"
              data-testid="admin-calendar-university"
            >
              {universities.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="calendar-term">Term</Label>
          <select
            id="calendar-term"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            data-testid="admin-calendar-term"
          >
            <option value={ALL_TERMS}>All terms</option>
            {terms.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        {universities.length === 1 && (
          <p className="pb-2 text-sm text-muted-foreground">{uniName}</p>
        )}
      </div>

      {isPending && <p className="mt-6 text-sm text-muted-foreground">Loading the calendar…</p>}
      {isError && (
        <div className="mt-6 text-sm">
          <p className="text-destructive">Couldn't load the calendar.</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      )}
      {!isPending && !isError && !shown.length && (
        <p className="mt-6 text-sm text-muted-foreground" data-testid="admin-calendar-empty">
          No calendar events yet{uniName ? ` for ${uniName}` : ""}. Add the term's first day and
          last day of classes first.
        </p>
      )}

      {shown.length > 0 && (
        <ul className="mt-5 divide-y divide-border rounded-lg border border-border">
          {shown.map((e) => {
            const kind = isCalendarKind(e.kind) ? e.kind : null;
            return (
              <li
                key={e.id}
                className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4"
                data-testid="admin-calendar-row"
                data-kind={e.kind}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums">
                      {niceDate(e.startDate)}
                      {e.endDate && e.endDate !== e.startDate && ` – ${niceDate(e.endDate)}`}
                    </span>
                    <Badge variant="outline" className={kindTone(e.kind)}>
                      {kind ? SHORT_KIND[kind] : e.kind}
                    </Badge>
                    {term === ALL_TERMS && (
                      <span className="text-xs text-muted-foreground">{e.term}</span>
                    )}
                  </div>
                  <p className="mt-0.5 break-words text-sm text-muted-foreground">
                    {e.label || (kind ? CALENDAR_KIND_LABELS[kind] : "")}
                    {e.kind === "classes_follow" && e.followsWeekday !== null && (
                      <> · {WEEKDAY_NAMES[e.followsWeekday]} classes meet</>
                    )}
                  </p>
                  {e.sourceUrl && (
                    <a
                      href={e.sourceUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="mt-0.5 inline-flex max-w-full items-center gap-1 text-xs text-primary underline-offset-4 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">Source</span>
                    </a>
                  )}
                </div>
                <div className="flex shrink-0 gap-1 self-end sm:self-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openEdit(e)}
                    aria-label={`Edit ${e.label || e.kind} on ${e.startDate}`}
                    data-testid="admin-calendar-edit"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setToDelete(e)}
                    aria-label={`Delete ${e.label || e.kind} on ${e.startDate}`}
                    data-testid="admin-calendar-delete"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!form} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent
          className="max-h-[90vh] overflow-y-auto rounded-[1.25rem] sm:max-w-lg"
          data-testid="admin-calendar-form"
        >
          <DialogHeader>
            <DialogTitle className="text-xl">
              {form?.id ? "Edit calendar event" : "Add calendar event"}
            </DialogTitle>
            <DialogDescription>
              {uniName ? `${uniName}. ` : ""}Saving asks for a fresh code and is recorded in the
              audit log.
            </DialogDescription>
          </DialogHeader>
          {form && (
            <form
              className="space-y-4"
              onSubmit={(ev) => {
                ev.preventDefault();
                submit();
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cal-term">Term</Label>
                  <Input
                    id="cal-term"
                    value={form.term}
                    onChange={(e) => setForm({ ...form, term: e.target.value })}
                    placeholder="e.g. Fall 2026"
                    list="cal-term-options"
                    maxLength={40}
                    data-testid="admin-calendar-form-term"
                  />
                  <datalist id="cal-term-options">
                    {terms.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cal-kind">Kind</Label>
                  <select
                    id="cal-kind"
                    value={form.kind}
                    onChange={(e) =>
                      setForm({ ...form, kind: e.target.value as CalendarEventKind })
                    }
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    data-testid="admin-calendar-form-kind"
                  >
                    {CALENDAR_EVENT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {CALENDAR_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cal-start">
                    {NO_CLASS_KINDS.includes(form.kind) ? "First day" : "Date"}
                  </Label>
                  <Input
                    id="cal-start"
                    type="date"
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    required
                    data-testid="admin-calendar-form-start"
                  />
                </div>
                {NO_CLASS_KINDS.includes(form.kind) && (
                  <div className="space-y-1.5">
                    <Label htmlFor="cal-end">Last day (for a break)</Label>
                    <Input
                      id="cal-end"
                      type="date"
                      value={form.endDate}
                      min={form.startDate || undefined}
                      onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                      data-testid="admin-calendar-form-end"
                    />
                  </div>
                )}
                {form.kind === "classes_follow" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="cal-follows">Classes that meet that day</Label>
                    <select
                      id="cal-follows"
                      value={form.followsWeekday}
                      onChange={(e) => setForm({ ...form, followsWeekday: e.target.value })}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                      data-testid="admin-calendar-form-follows"
                    >
                      {WEEKDAY_NAMES.map((d, i) => (
                        <option key={d} value={i}>
                          {d} classes
                        </option>
                      ))}
                    </select>
                    {isIsoDate(form.startDate) && (
                      <p className="text-xs text-muted-foreground">
                        On {WEEKDAY_NAMES[isoWeekday(form.startDate)]} {form.startDate},{" "}
                        {WEEKDAY_NAMES[Number(form.followsWeekday)]} classes meet instead.
                      </p>
                    )}
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cal-label">Label</Label>
                <Input
                  id="cal-label"
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  placeholder="e.g. Thanksgiving Recess - No classes scheduled"
                  maxLength={200}
                  data-testid="admin-calendar-form-label"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cal-source">Source link (official calendar)</Label>
                <Input
                  id="cal-source"
                  type="url"
                  value={form.sourceUrl}
                  onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })}
                  placeholder="https://"
                  maxLength={500}
                  data-testid="admin-calendar-form-source"
                />
              </div>
              {formError && (
                <p
                  role="alert"
                  className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                  data-testid="admin-calendar-form-error"
                >
                  {formError}
                </p>
              )}
              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => setForm(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="rounded-full font-semibold"
                  disabled={save.isPending}
                  data-testid="admin-calendar-form-save"
                >
                  {save.isPending ? "Saving…" : form.id ? "Save changes" : "Add event"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent data-testid="admin-calendar-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this calendar event?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete &&
                `${toDelete.label || toDelete.kind} on ${niceDate(toDelete.startDate)} (${toDelete.term}). Countdowns and reminders stop following it.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(ev) => {
                ev.preventDefault();
                if (toDelete) del.mutate(toDelete);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="admin-calendar-delete-confirm"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, Loader2, ShieldCheck, Trash2, Users } from "lucide-react";
import {
  dropDuplicateClasses,
  getClassDuplicates,
  type DuplicateClass,
} from "@/lib/admin-classes.functions";
import { restoreClasses } from "@/lib/admin.functions";
import { duplicateSummary, type DuplicateGroup } from "@/lib/class-duplicates";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/utils";
import { adminErrorToast, useStepUp } from "@/components/admin/AdminStepUp";
import type { RosterTarget } from "@/components/admin/ClassRosterPanel";

type Group = DuplicateGroup<DuplicateClass>;
/** What the confirmation lists: per group, the classes dropped and the ones kept. */
type DropPlan = { groupKey: string; drop: DuplicateClass[]; keep: DuplicateClass[] }[];

const label = (c: { code: string; subject: string }) =>
  c.code.trim() ? `${c.code} ${c.subject}` : `${c.subject} (no code)`;

function planFor(groups: Group[], ids: Set<string>): DropPlan {
  return groups
    .map((g) => ({
      groupKey: g.key,
      drop: g.members.filter((m) => m.status === "drop" && ids.has(m.id)),
      keep: g.members.filter((m) => !(m.status === "drop" && ids.has(m.id))),
    }))
    .filter((p) => p.drop.length > 0);
}

/** Admin → Classes → Duplicates: duplicate groups and dropping empty copies (AC-4…AC-7). */
export function ClassDuplicatesView({
  search,
  onOpenRoster,
}: {
  search: string;
  onOpenRoster: (t: RosterTarget) => void;
}) {
  const queryClient = useQueryClient();
  const fetchDuplicates = useServerFn(getClassDuplicates);
  const drop = useServerFn(dropDuplicateClasses);
  const bringBack = useServerFn(restoreClasses);
  const stepUp = useStepUp();
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Kept after closing so the dialog doesn't change while it fades out.
  const [confirm, setConfirm] = useState<DropPlan | null>(null);

  const { data, isPending, error } = useQuery({
    queryKey: ["admin-class-duplicates"],
    queryFn: () => fetchDuplicates(),
    retry: 1,
  });
  const groups = data?.groups ?? [];
  const summary = duplicateSummary(groups);

  const q = search.trim().toLowerCase();
  const visible = q
    ? groups.filter((g) =>
        g.members.some((m) =>
          `${m.subject} ${m.code} ${m.professor} ${m.term} ${m.university_name ?? ""}`
            .toLowerCase()
            .includes(q),
        ),
      )
    : groups;
  const byId = new Map(groups.flatMap((g) => g.members.map((m) => [m.id, m] as const)));

  const refresh = () => {
    for (const key of [
      "admin-class-duplicates",
      "admin-overview",
      "admin-deleted-classes",
      "admin-audit-log",
      "classes",
    ])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const dropMutation = useMutation({
    mutationFn: (classIds: string[]) => stepUp(() => drop({ data: { classIds } })),
    onSuccess: (res) => {
      setConfirmOpen(false);
      const ids = res.dropped.map((d) => d.id);
      if (ids.length) {
        toast.success(
          `${ids.length} duplicate class${ids.length === 1 ? "" : "es"} dropped (moved to Recently deleted)`,
          {
            duration: 10_000,
            action: {
              label: "Undo",
              onClick: () => {
                bringBack({ data: { classIds: ids } })
                  .then(() => {
                    toast.success("Restored");
                    refresh();
                  })
                  .catch((e: unknown) =>
                    toast.error(friendlyError(e, "Could not restore. Please try again.")),
                  );
              },
            },
          },
        );
      }
      if (res.refused.length) {
        toast.warning(
          `${res.refused.length} class${res.refused.length === 1 ? " was" : "es were"} not dropped`,
          {
            duration: 15_000,
            description: res.refused.map((r) => `${r.label}: ${r.reason}`).join("\n"),
          },
        );
      }
      refresh();
    },
    onError: (e: Error) => adminErrorToast(e, "That didn't work. Please try again."),
  });

  const ask = (ids: string[]) => {
    const plan = planFor(groups, new Set(ids));
    if (!plan.length) return;
    setConfirm(plan);
    setConfirmOpen(true);
  };
  const allDroppable = groups.flatMap((g) => g.droppableIds);
  const dropCount = (confirm ?? []).reduce((n, p) => n + p.drop.length, 0);

  if (isPending)
    return (
      <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Looking for duplicate classes…
      </p>
    );
  if (error)
    return (
      <p className="mt-6 text-sm text-destructive" role="alert">
        {friendlyError(error, "Could not check for duplicates. Please try again.")}
      </p>
    );

  return (
    <>
      <div
        className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 px-4 py-3"
        data-testid="duplicates-summary"
      >
        <p className="flex min-w-0 items-center gap-2 text-sm">
          <Copy className="h-4 w-4 shrink-0 text-primary" />
          <span data-testid="duplicates-summary-text">{summary.text}</span>
        </p>
        {summary.droppable > 0 && (
          <Button
            size="sm"
            variant="destructive"
            data-testid="drop-all-duplicates"
            onClick={() => ask(allDroppable)}
          >
            <Trash2 className="mr-1.5 h-4 w-4" />
            Drop all empty duplicates ({summary.droppable})
          </Button>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Classes count as duplicates when they share a university and term and their course code
        matches (ignoring case, spaces, dashes and dots), or their titles match when a code is
        missing or differs only by section. Only copies with no students can be dropped here; one
        copy of each group is always kept.
      </p>

      <div className="mt-4 grid gap-4">
        {visible.map((g) => (
          <section
            key={g.key}
            className="surface-paper rounded-xl p-3 sm:p-4"
            data-testid="duplicate-group"
            aria-label={`Duplicate group: ${g.members[0]!.subject}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="min-w-0 truncate text-base font-medium">
                {g.members[0]!.subject}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  · {g.members.length} copies
                </span>
              </h3>
              {g.droppableIds.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  data-testid="drop-group"
                  onClick={() => ask(g.droppableIds)}
                >
                  Drop empty duplicates ({g.droppableIds.length})
                </Button>
              )}
            </div>
            <ul className="mt-3 grid gap-2">
              {g.members.map((m) => (
                <li
                  key={m.id}
                  data-testid="duplicate-row"
                  data-class-id={m.id}
                  data-status={m.status}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-lg border bg-background/60 p-3 md:grid-cols-[minmax(0,1fr)_14rem_auto]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      <span className="mr-1.5 font-mono text-sm">{m.code || "(no code)"}</span>
                      {m.subject}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      {m.professor || "No professor"}
                      {m.term ? ` · ${m.term}` : " · No term"}
                      {" · "}
                      {m.university_name ?? (m.university_id ? "University" : "No university")}
                    </p>
                    <p className="truncate text-xs text-muted-foreground" data-testid="dup-hint">
                      Duplicate of{" "}
                      {m.duplicateOf
                        .slice(0, 2)
                        .map((id) => {
                          const o = byId.get(id);
                          return o ? label(o) : "another class";
                        })
                        .join("; ")}
                      {m.duplicateOf.length > 2 ? ` +${m.duplicateOf.length - 2} more` : ""}
                    </p>
                  </div>
                  <div className="col-span-2 text-sm text-muted-foreground md:col-span-1 md:text-right">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
                      data-testid="dup-students"
                      onClick={() =>
                        onOpenRoster({
                          id: m.id,
                          subject: m.subject,
                          code: m.code,
                          enrolled: m.enrolled,
                        })
                      }
                    >
                      <Users className="h-3.5 w-3.5" />
                      {m.enrolled} student{m.enrolled === 1 ? "" : "s"}
                    </button>
                    {" · "}
                    {m.notes} note{m.notes === 1 ? "" : "s"} · {m.slides} slide
                    {m.slides === 1 ? "" : "s"}
                    <span className="block text-xs">
                      Created {new Date(m.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="col-start-2 row-start-1 flex justify-end md:col-start-auto md:row-start-auto">
                    {m.status === "drop" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        data-testid="drop-one"
                        aria-label={`Drop ${m.subject} (${m.code})`}
                        onClick={() => ask([m.id])}
                      >
                        <Trash2 className="mr-1 h-4 w-4" /> Drop
                      </Button>
                    ) : m.status === "keep" ? (
                      <Badge
                        variant="secondary"
                        data-testid="keep-badge"
                        title="Kept: one copy of each group always stays"
                      >
                        <ShieldCheck className="mr-1 h-3.5 w-3.5" /> Keep
                      </Badge>
                    ) : (
                      <span
                        className="max-w-[9rem] text-right text-xs text-muted-foreground"
                        data-testid="has-students"
                      >
                        Has students – can't drop here
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length > 0 && visible.length === 0 && (
          <p className="text-muted-foreground">No duplicate groups match this search.</p>
        )}
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent data-testid="drop-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Drop {dropCount} empty duplicate{dropCount === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Dropped classes have no students. They are hidden from everyone and moved to{" "}
              <strong>Recently deleted</strong>, where you can restore them. The server checks each
              class again before dropping it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="max-h-[45dvh] space-y-3 overflow-y-auto text-sm">
            {(confirm ?? []).map((p) => (
              <div key={p.groupKey} className="rounded-lg border p-3" data-testid="confirm-group">
                <p className="font-medium text-destructive">Drop</p>
                <ul className="list-disc pl-5">
                  {p.drop.map((c) => (
                    <li key={c.id} className="break-words" data-testid="confirm-drop">
                      {label(c)}
                      {c.notes || c.slides ? ` — ${c.notes} note(s), ${c.slides} slide(s)` : ""}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 font-medium">Keep</p>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {p.keep.map((c) => (
                    <li key={c.id} className="break-words" data-testid="confirm-keep">
                      {label(c)}
                      {c.enrolled ? ` — ${c.enrolled} student${c.enrolled === 1 ? "" : "s"}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={dropMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={dropMutation.isPending}
              data-testid="drop-confirm-button"
              onClick={(e) => {
                e.preventDefault();
                if (confirm) dropMutation.mutate(confirm.flatMap((p) => p.drop.map((c) => c.id)));
              }}
            >
              {dropMutation.isPending
                ? "Dropping…"
                : `Drop ${dropCount} class${dropCount === 1 ? "" : "es"}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import {
  deleteClasses,
  getAdminOverview,
  restoreClasses,
  updateClass,
} from "@/lib/admin.functions";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Pencil, Trash2, Users } from "lucide-react";
import { friendlyError } from "@/lib/utils";
import { adminErrorToast, useStepUp } from "@/components/admin/AdminStepUp";
import { ClassRosterPanel, type RosterTarget } from "@/components/admin/ClassRosterPanel";
import { ClassDuplicatesView } from "@/components/admin/ClassDuplicatesView";

type ClassFilter = "all" | "with-students" | "no-students" | "duplicates" | "students" | "empty";

const FILTERS: { value: ClassFilter; label: string }[] = [
  { value: "all", label: "All classes" },
  { value: "with-students", label: "With students" },
  { value: "no-students", label: "Empty (no students)" },
  { value: "duplicates", label: "Duplicates" },
  { value: "students", label: "Added by students" },
  { value: "empty", label: "No notes yet" },
];

type ClassForm = {
  classId: string;
  subject: string;
  code: string;
  professor: string;
  term: string;
};

/**
 * Admin portal: every class in the catalogue (edit, delete, bulk delete with undo), the
 * students in each class, and duplicate classes with dropping of empty copies.
 */
export function AdminClassesSection() {
  const queryClient = useQueryClient();
  const [editTarget, setEditTarget] = useState<ClassForm | null>(null);
  const [classesToDelete, setClassesToDelete] = useState<
    { id: string; label: string; notes: number }[] | null
  >(null);
  const [selectedClasses, setSelectedClasses] = useState<Set<string>>(new Set());
  const [classSearch, setClassSearch] = useState("");
  const [classFilter, setClassFilter] = useState<ClassFilter>("all");
  const [rosterTarget, setRosterTarget] = useState<RosterTarget | null>(null);
  const fetchOverview = useServerFn(getAdminOverview);
  const removeClasses = useServerFn(deleteClasses);
  const bringBackClasses = useServerFn(restoreClasses);
  const saveClass = useServerFn(updateClass);
  const stepUp = useStepUp();

  const { data, isPending } = useQuery({
    queryKey: ["admin-overview"],
    queryFn: () => fetchOverview({ data: undefined as never }),
  });

  const editMutation = useMutation({
    mutationFn: (vars: ClassForm) => saveClass({ data: vars }),
    onSuccess: () => {
      toast.success("Class details updated");
      setEditTarget(null);
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
      queryClient.invalidateQueries({ queryKey: ["admin-class-duplicates"] });
      queryClient.invalidateQueries({ queryKey: ["classes"] });
    },
    onError: (e: Error) => adminErrorToast(e, "That didn't work. Please try again."),
  });

  const deleteMutation = useMutation({
    mutationFn: (classIds: string[]) =>
      stepUp(() => removeClasses({ data: { classIds } })).then((res) => ({ ...res, classIds })),
    onSuccess: (res) => {
      setClassesToDelete(null);
      setSelectedClasses(new Set());
      const refresh = () => {
        queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
        queryClient.invalidateQueries({ queryKey: ["admin-class-duplicates"] });
        queryClient.invalidateQueries({ queryKey: ["admin-deleted-classes"] });
        queryClient.invalidateQueries({ queryKey: ["admin-audit-log"] });
        queryClient.invalidateQueries({ queryKey: ["classes"] });
      };
      toast.success(
        `${res.deleted} class${res.deleted === 1 ? "" : "es"} moved to Recently deleted`,
        {
          duration: 10_000,
          action: {
            label: "Undo",
            onClick: () => {
              bringBackClasses({ data: { classIds: res.classIds } })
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
      refresh();
    },
    onError: (e: Error) => adminErrorToast(e, "That didn't work. Please try again."),
  });

  const visibleClasses = (data?.classes ?? []).filter((c) => {
    const q = classSearch.trim().toLowerCase();
    if (q && !`${c.subject} ${c.code} ${c.professor} ${c.term ?? ""}`.toLowerCase().includes(q))
      return false;
    if (classFilter === "with-students" && c.enrolled === 0) return false;
    if (classFilter === "no-students" && c.enrolled > 0) return false;
    if (classFilter === "students" && c.created_by_admin) return false;
    if (classFilter === "empty" && c.notes_count > 0) return false;
    return true;
  });

  return (
    <>
      <section aria-labelledby="classes-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="classes-heading" className="text-2xl">
              Classes
            </h2>
            <p className="text-sm text-muted-foreground">
              Every class in the catalogue, including ones students added. See who is enrolled, edit
              details, or delete classes added by mistake and drop empty duplicates.
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Input
              className="min-w-0 flex-1 sm:w-56 sm:flex-none"
              placeholder="Search subject, code, professor"
              aria-label="Search classes"
              value={classSearch}
              onChange={(e) => setClassSearch(e.target.value)}
            />
            <select
              aria-label="Filter classes"
              data-testid="class-filter"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value as ClassFilter);
                setSelectedClasses(new Set());
              }}
            >
              {FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {classFilter === "duplicates" && (
          <ClassDuplicatesView search={classSearch} onOpenRoster={setRosterTarget} />
        )}

        {classFilter !== "duplicates" && selectedClasses.size > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2 text-sm">
            <span>
              {selectedClasses.size} class{selectedClasses.size === 1 ? "" : "es"} selected
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSelectedClasses(new Set())}>
                Clear
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  const chosen = (data?.classes ?? []).filter((c) => selectedClasses.has(c.id));
                  setClassesToDelete(
                    chosen.map((c) => ({
                      id: c.id,
                      label: `${c.subject} (${c.code})`,
                      notes: c.notes_count,
                    })),
                  );
                }}
              >
                <Trash2 className="mr-1.5 h-4 w-4" />
                Delete selected
              </Button>
            </div>
          </div>
        )}

        <div className={classFilter === "duplicates" ? "hidden" : "mt-4 grid gap-3"}>
          {visibleClasses.length > 0 && (
            <label className="flex items-center gap-3 px-1 text-xs text-muted-foreground">
              <Checkbox
                checked={visibleClasses.every((c) => selectedClasses.has(c.id))}
                onCheckedChange={(v) => {
                  const next = new Set(selectedClasses);
                  for (const c of visibleClasses) {
                    if (v === true) next.add(c.id);
                    else next.delete(c.id);
                  }
                  setSelectedClasses(next);
                }}
                aria-label="Select all shown classes"
              />
              Select all shown ({visibleClasses.length})
            </label>
          )}
          {visibleClasses.map((c) => (
            <div
              key={c.id}
              className="surface-paper grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 rounded-xl p-4 md:grid-cols-[auto_minmax(0,1fr)_12rem_auto]"
            >
              <Checkbox
                checked={selectedClasses.has(c.id)}
                onCheckedChange={(v) => {
                  const next = new Set(selectedClasses);
                  if (v === true) next.add(c.id);
                  else next.delete(c.id);
                  setSelectedClasses(next);
                }}
                aria-label={`Select ${c.subject}`}
              />
              <div className="min-w-0">
                <p className="truncate text-lg font-medium">{c.subject}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {c.code} · {c.professor}
                  {c.term ? ` · ${c.term}` : ""}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  <Badge variant={c.created_by_admin ? "secondary" : "outline"} className="mr-1.5">
                    {c.created_by_admin ? "Admin" : "Student-added"}
                  </Badge>
                  {c.created_by_name ? `Added by ${c.created_by_name}` : "Added by an admin upload"}
                  {" · "}
                  {new Date(c.created_at).toLocaleDateString()}
                </p>
              </div>
              <div className="col-span-3 text-sm text-muted-foreground md:col-span-1 md:text-right">
                <Button
                  variant="outline"
                  size="sm"
                  className="mb-1 h-7 px-2 text-xs"
                  data-testid="class-students"
                  aria-label={`Students (${c.enrolled}) in ${c.subject}`}
                  onClick={() =>
                    setRosterTarget({
                      id: c.id,
                      subject: c.subject,
                      code: c.code,
                      enrolled: c.enrolled,
                    })
                  }
                >
                  <Users className="mr-1 h-3.5 w-3.5" />
                  Students ({c.enrolled})
                </Button>
                <span className="ml-2 md:ml-0 md:block">{c.notes_count} notes</span>
                <span className="block text-xs">
                  {c.last_note_at
                    ? `Last note ${new Date(c.last_note_at).toLocaleDateString()}`
                    : "No notes yet"}
                </span>
              </div>
              <div className="col-start-3 row-start-1 flex items-center gap-1 md:col-start-auto md:row-start-auto">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Edit ${c.subject}`}
                  title="Edit class details"
                  onClick={() =>
                    setEditTarget({
                      classId: c.id,
                      subject: c.subject,
                      code: c.code,
                      professor: c.professor,
                      term: c.term ?? "",
                    })
                  }
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Delete ${c.subject}`}
                  title="Delete class"
                  className="text-destructive hover:text-destructive"
                  onClick={() =>
                    setClassesToDelete([
                      { id: c.id, label: `${c.subject} (${c.code})`, notes: c.notes_count },
                    ])
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
          {!isPending && data?.classes.length === 0 && (
            <p className="text-muted-foreground">No classes yet.</p>
          )}
          {!isPending && (data?.classes.length ?? 0) > 0 && visibleClasses.length === 0 && (
            <p className="text-muted-foreground">No classes match this search.</p>
          )}
        </div>
      </section>

      <ClassRosterPanel target={rosterTarget} onClose={() => setRosterTarget(null)} />

      <Dialog open={Boolean(editTarget)} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit class details</DialogTitle>
            <DialogDescription>
              Changes are visible to every student enrolled in this class.
            </DialogDescription>
          </DialogHeader>
          {editTarget && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                editMutation.mutate(editTarget);
              }}
            >
              {(
                [
                  ["subject", "Subject", "e.g. Data Structures"],
                  ["code", "Class code", "e.g. CS-221"],
                  ["professor", "Professor", "e.g. Prof. Menon"],
                  ["term", "Term", "e.g. Fall 2026 (optional)"],
                ] as const
              ).map(([field, label, placeholder]) => (
                <div key={field} className="space-y-2">
                  <Label htmlFor={`edit-${field}`}>{label}</Label>
                  <Input
                    id={`edit-${field}`}
                    value={editTarget[field]}
                    placeholder={placeholder}
                    required={field !== "term"}
                    maxLength={field === "code" ? 50 : field === "term" ? 100 : 200}
                    onChange={(e) => setEditTarget({ ...editTarget, [field]: e.target.value })}
                  />
                </div>
              ))}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={editMutation.isPending}>
                  {editMutation.isPending ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(classesToDelete)}
        onOpenChange={(open) => !open && setClassesToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {classesToDelete?.length === 1
                ? `Delete ${classesToDelete[0]?.label}?`
                : `Delete ${classesToDelete?.length ?? 0} classes?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {classesToDelete?.length === 1 ? "The class" : "These classes"} will be hidden from
              every student and moved to <strong>Recently deleted</strong>. Nothing is erased yet:{" "}
              <strong>
                {(classesToDelete ?? []).reduce((n, c) => n + c.notes, 0)} student note(s)
              </strong>
              , enrollments, slides and handwriting are kept, and you can restore{" "}
              {classesToDelete?.length === 1 ? "it" : "them"} at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {classesToDelete && classesToDelete.length > 1 && (
            <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-sm text-muted-foreground">
              {classesToDelete.map((c) => (
                <li key={c.id}>
                  {c.label}
                  {c.notes ? ` — ${c.notes} note(s)` : ""}
                </li>
              ))}
            </ul>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={deleteMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (classesToDelete) deleteMutation.mutate(classesToDelete.map((c) => c.id));
              }}
            >
              {deleteMutation.isPending
                ? "Deleting…"
                : classesToDelete?.length === 1
                  ? "Delete class"
                  : `Delete ${classesToDelete?.length ?? 0} classes`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

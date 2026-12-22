import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCheck, ExternalLink, Flag, Trash2, Upload } from "lucide-react";
import {
  adminDeleteSharedSlide,
  adminDismissSharedSlideReports,
  adminListSharedSlides,
  adminSharedSlideUrl,
} from "@/lib/shared-slides.functions";
import { reportReasonLabel, shortDate } from "@/lib/shared-slides";
import { ShareSlidesDialog } from "@/components/ShareSlidesDialog";
import { adminErrorToast } from "@/components/admin/AdminStepUp";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

const KEY = ["admin-shared-slides"];

/**
 * Admin portal: slide decks shared with classes. List per class (with who uploaded each deck
 * and the students' reports), open, delete (audit-logged), dismiss reports, and share a deck with
 * any class in scope (same duplicate check as students, no daily limit).
 */
export function AdminSharedSlidesSection() {
  const queryClient = useQueryClient();
  const fetchList = useServerFn(adminListSharedSlides);
  const openUrl = useServerFn(adminSharedSlideUrl);
  const remove = useServerFn(adminDeleteSharedSlide);
  const dismiss = useServerFn(adminDismissSharedSlideReports);
  const [classFilter, setClassFilter] = useState("all");
  const [reportedOnly, setReportedOnly] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: string; title: string } | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);

  const { data, isPending, isError } = useQuery({
    queryKey: KEY,
    queryFn: () => fetchList(),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: KEY });
    void queryClient.invalidateQueries({ queryKey: ["admin-audit-log"] });
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: () => {
      toast.success("Shared slides deleted");
      setToDelete(null);
      refresh();
    },
    onError: (e: Error) => adminErrorToast(e, "Couldn't delete the slides."),
  });
  const dismissMutation = useMutation({
    mutationFn: (id: string) => dismiss({ data: { id } }),
    onSuccess: (res) => {
      toast.success(`${res.dismissed} report${res.dismissed === 1 ? "" : "s"} dismissed`);
      refresh();
    },
    onError: (e: Error) => adminErrorToast(e, "Couldn't dismiss the reports."),
  });

  async function openDeck(id: string) {
    // Open the tab first (popup blockers), then point it at the signed link.
    const tab = window.open("about:blank", "_blank");
    try {
      const { url } = await openUrl({ data: { id } });
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (e) {
      tab?.close();
      adminErrorToast(e as Error, "Couldn't open the slides.");
    }
  }

  const classesWithDecks = useMemo(() => {
    const ids = new Set((data?.decks ?? []).map((d) => d.classId));
    return (data?.classes ?? []).filter((c) => ids.has(c.id));
  }, [data]);

  const visible = (data?.decks ?? []).filter(
    (d) =>
      (classFilter === "all" || d.classId === classFilter) &&
      (!reportedOnly || d.reports.some((r) => r.status === "open")),
  );
  const openReports = (data?.decks ?? []).reduce(
    (n, d) => n + d.reports.filter((r) => r.status === "open").length,
    0,
  );

  return (
    <>
      <section aria-labelledby="shared-slides-heading" data-testid="admin-shared-slides">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="shared-slides-heading" className="text-2xl">
              Shared slides
            </h2>
            <p className="text-sm text-muted-foreground">
              Slide decks shared with a whole class by students or admins.{" "}
              {openReports > 0 && (
                <span className="font-medium text-foreground">
                  {openReports} open report{openReports === 1 ? "" : "s"}.
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by class"
              className="h-9 max-w-[16rem] rounded-md border border-input bg-background px-2 text-sm"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
            >
              <option value="all">All classes</option>
              {classesWithDecks.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <label className="flex h-9 items-center gap-2 rounded-md border border-input px-2.5 text-sm">
              <input
                type="checkbox"
                checked={reportedOnly}
                onChange={(e) => setReportedOnly(e.target.checked)}
              />
              Reported only
            </label>
            <Button size="sm" onClick={() => setUploadOpen(true)} disabled={!data}>
              <Upload className="mr-1.5 h-4 w-4" />
              Share slides with a class
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3">
          {isPending && <p className="text-muted-foreground">Loading…</p>}
          {isError && <p className="text-destructive">Couldn't load shared slides.</p>}
          {!isPending && !isError && visible.length === 0 && (
            <p className="text-muted-foreground" data-testid="admin-shared-empty">
              {(data?.decks.length ?? 0) === 0
                ? "No slides have been shared with a class yet."
                : "No shared slides match this filter."}
            </p>
          )}
          {visible.map((d) => {
            const open = d.reports.filter((r) => r.status === "open");
            return (
              <article
                key={d.id}
                className={`surface-paper grid gap-3 rounded-xl p-4 md:grid-cols-[minmax(0,1fr)_auto] ${
                  highlight === d.id ? "ring-2 ring-primary" : ""
                }`}
                data-testid="admin-shared-deck"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-lg font-medium">
                    <span className="truncate">{d.title}</span>
                    <Badge variant="outline">
                      {d.contentType.includes("pdf") ? "PDF" : "PPTX"}
                    </Badge>
                    {open.length > 0 && (
                      <Badge variant="destructive" data-testid="admin-open-reports">
                        <Flag className="mr-1 h-3 w-3" />
                        {open.length} report{open.length === 1 ? "" : "s"}
                      </Badge>
                    )}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">{d.classLabel}</p>
                  <p className="mt-1 text-xs text-muted-foreground" data-testid="admin-uploader">
                    {d.uploaderIsAdmin ? "Admin upload · " : "Shared by "}
                    {d.uploaderName || d.uploaderEmail
                      ? `${d.uploaderName ?? ""}${d.uploaderName && d.uploaderEmail ? " · " : ""}${d.uploaderEmail ?? ""}`
                      : "deleted account"}
                    {" · "}
                    {shortDate(d.createdAt)}
                    {d.lectureDate ? ` · lecture ${shortDate(d.lectureDate)}` : ""}
                    {" · "}
                    {d.sizeBytes >= 1024 * 1024
                      ? `${(d.sizeBytes / 1024 / 1024).toFixed(1)} MB`
                      : `${Math.max(1, Math.round(d.sizeBytes / 1024))} KB`}
                    {d.pageCount ? ` · ${d.pageCount} pages` : ""}
                  </p>
                  {d.reports.length > 0 && (
                    <ul className="mt-2 space-y-1 text-sm" aria-label="Reports">
                      {d.reports.map((r) => (
                        <li
                          key={r.id}
                          className={
                            r.status === "open" ? "" : "text-muted-foreground line-through"
                          }
                        >
                          <span className="font-medium">{reportReasonLabel(r.reason)}</span>
                          {r.details ? ` — ${r.details}` : ""}
                          <span className="text-xs text-muted-foreground">
                            {" "}
                            · {shortDate(r.createdAt)}
                            {r.status === "dismissed" ? " · dismissed" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex flex-wrap items-start gap-1 md:justify-end">
                  <Button variant="outline" size="sm" onClick={() => void openDeck(d.id)}>
                    <ExternalLink className="mr-1.5 h-4 w-4" /> Open
                  </Button>
                  {open.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={dismissMutation.isPending}
                      onClick={() => dismissMutation.mutate(d.id)}
                    >
                      <CheckCheck className="mr-1.5 h-4 w-4" /> Dismiss reports
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    aria-label={`Delete ${d.title}`}
                    onClick={() => setToDelete({ id: d.id, title: d.title })}
                  >
                    <Trash2 className="mr-1.5 h-4 w-4" /> Delete
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <ShareSlidesDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        mode="admin"
        classId={classFilter === "all" ? undefined : classFilter}
        classes={data?.classes ?? []}
        onShared={(id, classId) => {
          setClassFilter(classId);
          setHighlight(id);
          refresh();
        }}
        onOpenExisting={(id, classId) => {
          setClassFilter(classId);
          setReportedOnly(false);
          setHighlight(id);
        }}
      />

      <AlertDialog open={Boolean(toDelete)} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete shared slides?</AlertDialogTitle>
            <AlertDialogDescription>
              "{toDelete?.title}" will be removed for every student of the class, with its file.
              This is recorded in the audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => toDelete && deleteMutation.mutate(toDelete.id)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

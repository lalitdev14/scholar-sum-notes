import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { OfflineNotice } from "@/components/OfflineStatus";
import { SafeNoteHtml } from "@/components/SafeNoteHtml";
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
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import {
  countNoteWords,
  isHistoryMissing,
  withWordChanges,
  wordsLabel,
  type NoteVersion,
} from "@/lib/note-versions";
import { cn } from "@/lib/utils";

export type NoteHistoryPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The student's note for this class, or null before the first save. */
  noteId: string | null;
  /** The text in the editor now. */
  content: string;
  offline: boolean;
  /** Notes are being saved or still wait to sync: restoring has to wait. */
  busy: boolean;
  /** Puts the text in the editor and saves it. Resolves false when it wasn't saved. */
  onRestore: (content: string) => Promise<boolean>;
};

const versionTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** Earlier versions of the typed notes: a list, a read-only preview and "Restore". */
export function NoteHistoryPanel(props: NoteHistoryPanelProps) {
  const [restoring, setRestoring] = useState(false);
  return (
    <Dialog open={props.open} onOpenChange={(o) => !restoring && props.onOpenChange(o)}>
      <DialogContent
        data-testid="note-history-panel"
        className="flex max-h-[calc(100dvh-2rem)] max-w-4xl flex-col gap-3 overflow-hidden max-sm:p-4"
        // The button that opened the panel takes the focus back (see NoteHistoryButton).
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader className="text-left">
          <DialogTitle className="pr-8">Version history</DialogTitle>
          <DialogDescription>
            Earlier versions of your typed notes, kept automatically. Only you can see them.
          </DialogDescription>
        </DialogHeader>
        {props.offline && !restoring ? (
          <OfflineNotice>Version history opens when you're back online.</OfflineNotice>
        ) : props.noteId ? (
          <History
            {...props}
            noteId={props.noteId}
            restoring={restoring}
            setRestoring={setRestoring}
          />
        ) : (
          <NoVersions />
        )}
      </DialogContent>
    </Dialog>
  );
}

function NoVersions() {
  return (
    <p className="py-6 text-sm text-muted-foreground" data-testid="note-history-empty">
      No earlier versions yet. When you change your saved notes, the text they replace is kept here.
    </p>
  );
}

function Loading({ children }: { children: string }) {
  return (
    <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground" role="status">
      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> {children}
    </p>
  );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-6 text-sm" role="alert">
      <span className="text-destructive">Could not load this. Please try again.</span>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

function History({
  onOpenChange,
  noteId,
  content,
  busy,
  onRestore,
  restoring,
  setRestoring,
}: Omit<NoteHistoryPanelProps, "noteId"> & {
  noteId: string;
  restoring: boolean;
  setRestoring: (restoring: boolean) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const backRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const versions = useQuery({
    queryKey: ["note-versions", noteId],
    // Always the latest list when the panel opens; the rest of the time it isn't needed.
    staleTime: 0,
    gcTime: 0,
    retry: (count, err) => !isHistoryMissing(err) && count < 1,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("note_versions")
        .select("id, saved_at, words")
        .eq("note_id", noteId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data satisfies NoteVersion[];
    },
  });

  const preview = useQuery({
    queryKey: ["note-version", selectedId],
    enabled: selectedId !== null,
    staleTime: Infinity,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("note_versions")
        .select("content")
        .eq("id", selectedId!)
        .maybeSingle();
      if (error) throw error;
      return data?.content ?? null;
    },
  });

  // On phones the preview replaces the list, so the focus moves with it.
  useEffect(() => {
    if (selectedId && backRef.current?.offsetParent) backRef.current.focus();
  }, [selectedId]);

  if (versions.isPending) return <Loading>Loading versions…</Loading>;
  if (versions.error) {
    if (isHistoryMissing(versions.error))
      return (
        <p className="py-6 text-sm text-muted-foreground" data-testid="note-history-unavailable">
          Version history isn't available yet. Your notes save as usual.
        </p>
      );
    return <LoadError onRetry={() => void versions.refetch()} />;
  }
  if (!versions.data.length) return <NoVersions />;

  const list = withWordChanges(versions.data);
  const selected = list.find((v) => v.id === selectedId) ?? null;
  const text = preview.data ?? null;
  const isCurrent = text !== null && text === content;

  function backToList() {
    const id = selectedId;
    setSelectedId(null);
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-version-id="${id}"]`)?.focus(),
    );
  }

  async function restore() {
    if (text === null || busy) return;
    setRestoring(true);
    let restored = false;
    try {
      restored = await onRestore(text);
    } finally {
      setRestoring(false);
      setConfirming(false);
    }
    if (restored) {
      toast.success("Earlier version restored", {
        description: "The text it replaced is in Version history.",
      });
      onOpenChange(false);
    } else {
      toast.error("The version wasn't restored. Please try again once your notes are saved.");
      void versions.refetch();
    }
  }

  return (
    <>
      <p className="text-sm" data-testid="note-history-now">
        <span className="font-medium">In the editor now:</span>{" "}
        {wordsLabel(countNoteWords(content))}
      </p>
      <div className="grid min-h-0 flex-1 gap-4 sm:h-[60dvh] sm:flex-none sm:grid-cols-[17rem_minmax(0,1fr)]">
        <ul
          ref={listRef}
          aria-label="Versions, newest first"
          className={cn(
            "min-h-0 divide-y overflow-y-auto overscroll-contain rounded-lg border max-sm:max-h-[60dvh]",
            selected && "max-sm:hidden",
          )}
        >
          {list.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                data-testid="note-version"
                data-version-id={v.id}
                aria-current={v.id === selectedId ? "true" : undefined}
                onClick={() => setSelectedId(v.id)}
                className={cn(
                  "w-full px-3 py-2.5 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  v.id === selectedId && "bg-muted",
                )}
              >
                <time dateTime={v.saved_at} className="block font-medium">
                  {versionTime(v.saved_at)}
                </time>
                <span className="text-xs text-muted-foreground">
                  {wordsLabel(v.words)} · {v.change ?? "Oldest version kept"}
                </span>
              </button>
            </li>
          ))}
        </ul>

        <section
          aria-label="Version preview"
          className={cn("flex min-h-0 min-w-0 flex-col gap-3", !selected && "max-sm:hidden")}
        >
          {!selected ? (
            <p className="m-auto text-sm text-muted-foreground">
              Choose a version to read it here.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  ref={backRef}
                  variant="ghost"
                  size="sm"
                  className="sm:hidden"
                  onClick={backToList}
                >
                  <ArrowLeft className="mr-2 h-4 w-4" /> All versions
                </Button>
                <p className="min-w-0 flex-1 text-sm font-medium max-sm:order-last max-sm:basis-full">
                  {versionTime(selected.saved_at)}
                </p>
                <Button
                  size="sm"
                  className="max-sm:ml-auto"
                  onClick={() => setConfirming(true)}
                  disabled={text === null || isCurrent || busy || restoring}
                  data-testid="restore-version"
                >
                  <RotateCcw className="mr-2 h-4 w-4" /> Restore this version
                </Button>
              </div>
              {(isCurrent || (busy && !restoring)) && (
                <p className="text-xs text-muted-foreground" role="status">
                  {isCurrent
                    ? "This is the text in the editor now."
                    : "Your latest notes are still being saved. You can restore once that's done."}
                </p>
              )}
              {/* Scrolls with the keyboard too. */}
              <div
                tabIndex={0}
                role="region"
                aria-label="Text of this version, read-only"
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:max-h-[55dvh]"
                data-testid="version-preview"
              >
                {preview.isPending ? (
                  <div className="px-5">
                    <Loading>Loading this version…</Loading>
                  </div>
                ) : preview.error ? (
                  <div className="px-5">
                    <LoadError onRetry={() => void preview.refetch()} />
                  </div>
                ) : text === null ? (
                  <p className="px-5 py-6 text-sm text-muted-foreground">
                    This version is no longer kept.
                  </p>
                ) : (
                  <SafeNoteHtml content={text} className="note-doc break-words px-5 py-4" />
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Unmounted at once: reopened while still fading out, its backdrop would cover it. */}
      {confirming && (
        <AlertDialog open onOpenChange={(o) => !restoring && setConfirming(o)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Restore this version?</AlertDialogTitle>
              <AlertDialogDescription>
                Your notes go back to the text from {selected && versionTime(selected.saved_at)}.
                The text you have now is saved first and kept in Version history, so you can undo
                this.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={restoring}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  void restore();
                }}
                disabled={restoring || busy}
                data-testid="confirm-restore"
              >
                {restoring ? "Restoring…" : "Restore"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}

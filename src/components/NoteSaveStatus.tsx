import { AlertTriangle, Check, CircleDashed, CopyPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { SyncStateLabel } from "@/components/OfflineStatus";
import { Button } from "@/components/ui/button";
import { countNoteWords, wordsLabel } from "@/lib/note-versions";
import { noteKey, useItemSyncState } from "@/lib/offline/engine";
import type { NoteSaver, SaverSnapshot, SaveStatus } from "@/lib/typed-notes-saver";
import { cn } from "@/lib/utils";

const LABELS: Record<Exclude<SaveStatus, "idle">, string> = {
  saving: "Saving…",
  saved: "Saved",
  unsaved: "Not saved yet",
  failed: "Not saved · will retry",
  cleared: "Empty notes aren't saved",
};

/** Whether the typed notes are saved: the offline queue's state, or this page's own saves. */
export function NoteSaveStatus({
  classId,
  notes,
  className,
}: {
  classId: string;
  notes: SaverSnapshot;
  className?: string;
}) {
  const sync = useItemSyncState(noteKey(classId));
  const { status } = notes;
  const quiet = status === "idle" || status === "saved";
  if (sync && (sync !== "synced" || quiet))
    return <SyncStateLabel itemKey={noteKey(classId)} className={cn(className)} />;
  if (status === "idle") return null;
  const Icon =
    status === "saving"
      ? Loader2
      : status === "saved"
        ? Check
        : status === "failed"
          ? AlertTriangle
          : CircleDashed;
  return (
    // Not a live region: it changes every few seconds while typing.
    <span
      data-testid="note-save-state"
      data-state={status}
      className={cn(
        "inline-flex min-w-0 items-center gap-1 text-xs font-medium",
        status === "failed" ? "text-destructive" : "text-muted-foreground",
        className,
      )}
    >
      <Icon
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          status === "saving" && "animate-spin motion-reduce:animate-none",
        )}
        aria-hidden
      />
      <span className="truncate">{LABELS[status]}</span>
    </span>
  );
}

/** Offers the copy of these notes that another device or tab saved meanwhile. */
export function OtherCopyNotice({ saver, notes }: { saver: NoteSaver; notes: SaverSnapshot }) {
  const { other } = notes;
  if (!other) return null;
  const time = new Date(other.updatedAt).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

  function useOther() {
    const mine = saver.useOther();
    toast.message("Showing the other copy", {
      duration: 15_000,
      action: { label: "Undo", onClick: () => saver.update(() => mine) },
    });
  }
  function keepMine() {
    const theirs = saver.keepMine();
    toast.message("Keeping your text", {
      duration: 15_000,
      action: { label: "Undo", onClick: () => saver.update(() => theirs) },
    });
  }

  return (
    <div
      role="status"
      data-testid="other-copy-notice"
      className="mt-3 flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-sm"
    >
      <p className="min-w-0 flex-1 basis-64 text-muted-foreground">
        <span className="font-semibold text-foreground">
          These notes were also changed on another device or tab.
        </span>{" "}
        That copy has {wordsLabel(countNoteWords(other.content))}, saved {time}. Yours stays here
        and isn't saved until you choose.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => saver.keepBoth()} data-testid="keep-both">
          <CopyPlus className="mr-2 h-4 w-4" />
          Keep both
        </Button>
        <Button size="sm" variant="outline" onClick={keepMine} data-testid="keep-mine">
          Keep mine
        </Button>
        <Button size="sm" variant="outline" onClick={useOther} data-testid="use-other">
          Use the other copy
        </Button>
      </div>
    </div>
  );
}

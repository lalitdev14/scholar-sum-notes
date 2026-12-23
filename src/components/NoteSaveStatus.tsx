import { AlertTriangle, Check, CircleDashed, Loader2 } from "lucide-react";
import { SyncStateLabel } from "@/components/OfflineStatus";
import { noteKey, useItemSyncState } from "@/lib/offline/engine";
import type { SaverSnapshot, SaveStatus } from "@/lib/typed-notes-saver";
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

import { useRef, useState, type ComponentType } from "react";
import { History, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { NoteHistoryPanelProps } from "@/components/NoteHistoryPanel";
import { loadWithoutReload } from "@/lib/stale-deploy";

type Panel = ComponentType<NoteHistoryPanelProps>;

/** "Version history" next to the notes' Save button; the panel loads when first opened. */
export function NoteHistoryButton(props: Omit<NoteHistoryPanelProps, "open" | "onOpenChange">) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [Panel, setPanel] = useState<Panel | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  async function show() {
    if (!Panel) {
      setLoading(true);
      try {
        // Never reload the page here: the editor may hold unsaved notes.
        const loaded = await loadWithoutReload(() => import("@/components/NoteHistoryPanel"));
        setPanel(() => loaded.NoteHistoryPanel);
      } catch (err) {
        console.error("[note-history]", err);
        toast.error(
          props.offline
            ? "Version history needs internet."
            : "Could not open version history. Save your notes, then reload the page.",
        );
        return;
      } finally {
        setLoading(false);
      }
    }
    setOpen(true);
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    // The dialog has no trigger of its own to give the focus back to.
    if (!next) setTimeout(() => buttonRef.current?.focus(), 0);
  }

  return (
    <>
      <Button
        ref={buttonRef}
        variant="outline"
        size="sm"
        onClick={() => void show()}
        aria-haspopup="dialog"
        aria-busy={loading}
        data-testid="note-history-button"
      >
        {loading ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
        ) : (
          <History className="mr-2 h-4 w-4" />
        )}
        Version history
      </Button>
      {Panel && <Panel {...props} open={open} onOpenChange={handleOpenChange} />}
    </>
  );
}

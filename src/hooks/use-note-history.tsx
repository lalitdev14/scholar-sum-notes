import { useState, type ComponentType, type RefObject } from "react";
import { toast } from "sonner";
import type { NoteHistoryPanelProps } from "@/components/NoteHistoryPanel";
import { loadWithoutReload } from "@/lib/stale-deploy";

type Panel = ComponentType<NoteHistoryPanelProps>;

/** "Version history" of the typed notes: the panel loads when it is first opened. */
export function useNoteHistory(
  props: Omit<NoteHistoryPanelProps, "open" | "onOpenChange">,
  /** Gets the focus when the panel closes. */
  returnFocusTo: RefObject<HTMLElement | null>,
) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [Panel, setPanel] = useState<Panel | null>(null);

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
    if (!next) setTimeout(() => returnFocusTo.current?.focus(), 0);
  }

  return {
    show: () => void show(),
    loading,
    panel: Panel && <Panel {...props} open={open} onOpenChange={handleOpenChange} />,
  };
}

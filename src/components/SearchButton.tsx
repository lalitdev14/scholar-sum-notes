import { useCallback, useEffect, useState } from "react";
import type { ComponentType } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import type { SearchDialogProps } from "@/components/SearchDialog";

const loadDialog = () => import("@/components/SearchDialog");

/** Ctrl+K, or Cmd+K on a Mac (where Ctrl+K deletes to the end of the line while typing). */
function isSearchShortcut(e: KeyboardEvent, mac: boolean): boolean {
  if (e.shiftKey || e.altKey || (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey))
    return false;
  // Keyboards for other scripts report their own letter: go by the key's position there.
  return e.key.toLowerCase() === "k" || (e.code === "KeyK" && !/^[a-z]$/i.test(e.key));
}

const isMac = () => /mac|iphone|ipad/i.test(navigator.platform);

/** The header's search button and its shortcut. The dialog itself is loaded on first use. */
export function SearchButton() {
  const [open, setOpen] = useState(false);
  const [Dialog, setDialog] = useState<ComponentType<SearchDialogProps> | null>(null);
  const [mac, setMac] = useState(false);

  const show = useCallback(() => {
    setOpen(true);
    loadDialog()
      .then((m) => setDialog(() => m.SearchDialog))
      .catch(() => {
        setOpen(false);
        toast.error("Could not open search. Check your connection and try again.");
      });
  }, []);

  useEffect(() => {
    const onMac = isMac();
    setMac(onMac);
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isSearchShortcut(e, onMac)) return;
      // Already searching: keep the browser from taking the shortcut.
      if (document.querySelector("[data-search-dialog]")) return e.preventDefault();
      // Another dialog is open: the shortcut is its to use.
      if (
        document.querySelector(
          '[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])',
        )
      )
        return;
      e.preventDefault();
      show();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  const preload = () => void loadDialog().catch(() => undefined);

  return (
    <>
      <button
        type="button"
        onClick={show}
        onPointerEnter={preload}
        onFocus={preload}
        aria-label="Search my notes"
        aria-haspopup="dialog"
        aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
        title={`Search my notes (${mac ? "⌘K" : "Ctrl+K"})`}
        data-testid="search-button"
        className="inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-2 rounded-lg text-sm font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white max-md:h-10 max-md:min-w-10 2xl:border 2xl:border-white/25 2xl:px-3"
      >
        <Search className="h-4 w-4" aria-hidden="true" />
        <span className="hidden 2xl:inline">Search</span>
        <kbd className="hidden font-sans text-xs text-white/75 2xl:inline">
          {mac ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      {Dialog && <Dialog open={open} onOpenChange={setOpen} />}
    </>
  );
}

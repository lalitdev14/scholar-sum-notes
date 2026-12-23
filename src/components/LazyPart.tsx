import { createElement, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { loadInPlace, reloadClearingMissingAssets } from "@/lib/stale-deploy";
import { cn } from "@/lib/utils";

/** Wait before asking once more for a code file that didn't load (a Wi-Fi hiccup). */
const RETRY_MS = 1000;
/** Browsers without requestIdleCallback (Safari): load the closed dialogs after this long. */
const IDLE_FALLBACK_MS = 1500;

type Options<P> = {
  /** Shown while the part loads; give it the part's size so the page doesn't jump. */
  placeholder?: ReactNode;
  /** Dialogs: whether it is open. A closed one loads once the page is idle, ready for later. */
  isOpen?: (props: P) => boolean;
  /** Dialogs: closes it when it couldn't be loaded. */
  close?: (props: P) => void;
};

/** Options for a dialog: loaded when the page is idle, or at once when opened. */
export function dialogPart<P>(isOpen: (props: P) => boolean, close: (props: P) => void) {
  return { isOpen, close };
}

function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 5000 });
    return () => window.cancelIdleCallback(id);
  }
  const t = setTimeout(run, IDLE_FALLBACK_MS);
  return () => clearTimeout(t);
}

/**
 * A component whose code loads after the page is on screen. Unlike React.lazy with Suspense, a
 * file that fails to load (offline before it was ever cached, or an old version after a deploy)
 * only replaces this part with a message: the rest of the page, and unsaved notes, stay as they
 * are. Every part loads soon after the page opens, so none is first asked for in the middle of a
 * lecture. Props, including `ref`, are passed on.
 */
export function lazyPart<P extends object>(
  load: () => Promise<ComponentType<P>>,
  { placeholder = null, isOpen, close }: Options<P> = {},
) {
  let Loaded: ComponentType<P> | null = null;
  let loading: Promise<void> | null = null;

  /** Loads the code once; after a failure, the next call tries again. */
  function preload(): Promise<void> {
    loading ??= loadInPlace(load)
      .catch(async () => {
        await new Promise((r) => setTimeout(r, RETRY_MS));
        return loadInPlace(load);
      })
      .then(
        (c) => {
          Loaded = c;
        },
        (err) => {
          loading = null;
          throw err;
        },
      );
    return loading;
  }

  function Part(props: P) {
    const [status, setStatus] = useState<"loading" | "ready" | "failed">(
      Loaded ? "ready" : "loading",
    );
    const open = isOpen ? isOpen(props) : true;

    useEffect(() => {
      if (Loaded) return;
      let current = true;
      const run = () => {
        setStatus("loading");
        preload().then(
          () => current && setStatus("ready"),
          () => current && setStatus("failed"),
        );
      };
      const cancel = open ? run() : whenIdle(run);
      window.addEventListener("online", run);
      return () => {
        current = false;
        cancel?.();
        window.removeEventListener("online", run);
      };
    }, [open]);

    if (Loaded) return createElement(Loaded, props);
    if (!open) return null;
    if (status === "failed")
      return <PartFailed dialog={Boolean(isOpen)} onClose={close && (() => close(props))} />;
    return placeholder;
  }

  return Object.assign(Part, { preload });
}

function PartFailed({ dialog, onClose }: { dialog: boolean; onClose?: (() => void) | undefined }) {
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  return (
    <div
      role="alert"
      data-testid="part-failed"
      className={cn(
        "rounded-lg border border-border bg-background p-4 text-sm",
        dialog ? "fixed inset-x-4 bottom-4 z-50 shadow-lg sm:left-auto sm:w-80" : "mt-3",
      )}
    >
      <p>
        {offline
          ? "This part isn't on this device yet. It opens by itself when you're back online."
          : "This part didn't load. Save your notes, then reload the page."}
      </p>
      <div className="mt-3 flex gap-2">
        {!offline && (
          <Button size="sm" variant="outline" onClick={() => void reloadClearingMissingAssets()}>
            Reload
          </Button>
        )}
        {onClose && (
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        )}
      </div>
    </div>
  );
}

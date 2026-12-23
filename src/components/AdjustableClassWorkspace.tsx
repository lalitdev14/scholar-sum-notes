import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useDefaultLayout } from "react-resizable-panels";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";

// Explicit storage keeps browser APIs out of server rendering and tolerates
// browsers where persistent storage is unavailable.
const layoutStorage = {
  getItem: (key: string) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* Optional preference. */
    }
  },
};

/**
 * Notes and slides: side by side with a bar to resize them from 1024 px up, stacked below it.
 *
 * Both layouts are the same elements with different styles. Turning a tablet therefore never
 * rebuilds the notes editor, the notebook or a running recording: cursor, undo and ink stay.
 *
 * Stacked, a small sticky switcher keeps both one tap away, so a student can jump between their
 * notes and the slides during a lecture without scrolling past the whole editor.
 */
export function AdjustableClassWorkspace({ children }: { children: [ReactNode, ReactNode] }) {
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "lectureloop-notes-slides",
    panelIds: ["notes", "slides"],
    storage: layoutStorage,
    onlySaveAfterUserInteractions: true,
  });
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const notesRef = useRef<HTMLDivElement>(null);
  const slidesRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<"notes" | "slides">("notes");
  useEffect(() => {
    if (desktop) return;
    const onScroll = () => {
      const top = slidesRef.current?.getBoundingClientRect().top;
      if (top === undefined) return;
      setActive(top < window.innerHeight * 0.45 ? "slides" : "notes");
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [desktop]);
  const go = (which: "notes" | "slides") => {
    const el = (which === "notes" ? notesRef : slidesRef).current;
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActive(which);
  };

  const panel = "min-w-0 !touch-auto max-lg:!overflow-visible lg:h-full lg:overflow-y-auto";
  return (
    <div className="relative min-w-0 lg:min-h-[26rem] lg:max-h-[100rem] lg:flex-1">
      {/* From 1024 px the page is a column as tall as the window and the panels take what the
          headers leave, whatever their height. The panel library sets an inline `height: 100%`
          on the group, so it needs a definite height: absolutely placed in its parent's room. */}
      <div className="lg:absolute lg:inset-0">
        <div
          className="sticky top-[env(safe-area-inset-top)] z-20 -mx-4 mb-4 bg-background/90 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden"
          data-testid="workspace-switcher"
        >
          <div
            className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
            role="group"
            aria-label="Jump to"
          >
            {(
              [
                ["notes", "My notes"],
                ["slides", "Slides & summary"],
              ] as const
            ).map(([which, label]) => (
              <button
                key={which}
                type="button"
                onClick={() => go(which)}
                aria-pressed={active === which}
                className={cn(
                  "min-h-10 rounded-md px-3 text-sm font-medium transition-colors",
                  active === which
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <ResizablePanelGroup
          orientation="horizontal"
          disabled={!desktop}
          defaultLayout={defaultLayout}
          onLayoutChanged={onLayoutChanged}
          className="max-lg:!block max-lg:!h-auto max-lg:!overflow-visible"
        >
          <ResizablePanel id="notes" defaultSize="50%" minSize="30%" className={panel}>
            <div ref={notesRef} className="min-w-0 scroll-mt-16 lg:h-full">
              {children[0]}
            </div>
          </ResizablePanel>
          <ResizableHandle
            withHandle
            disabled={!desktop}
            aria-label="Resize notes and slides"
            title="Resize notes and slides"
            className="mx-2 shrink-0 touch-none max-lg:!hidden"
          />
          <ResizablePanel id="slides" defaultSize="50%" minSize="30%" className={panel}>
            <div ref={slidesRef} className="min-w-0 scroll-mt-16 max-lg:mt-6 lg:h-full">
              {children[1]}
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  );
}

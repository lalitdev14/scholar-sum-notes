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

function DesktopWorkspace({ children }: { children: [ReactNode, ReactNode] }) {
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "lectureloop-notes-slides",
    panelIds: ["notes", "slides"],
    storage: layoutStorage,
    onlySaveAfterUserInteractions: true,
  });

  // The page is a column as tall as the window; the panels take what the headers leave, whatever
  // their height. The panel library sets an inline `height: 100%` on the group, so this wrapper
  // needs a definite height: it is absolutely placed in the room its parent has.
  return (
    <div className="absolute inset-0">
      <ResizablePanelGroup
        orientation="horizontal"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
      >
        <ResizablePanel
          id="notes"
          defaultSize="50%"
          minSize="30%"
          className="h-full overflow-y-auto"
        >
          {children[0]}
        </ResizablePanel>
        <ResizableHandle
          withHandle
          aria-label="Resize notes and slides"
          title="Resize notes and slides"
          className="mx-2 shrink-0 touch-none"
        />
        <ResizablePanel
          id="slides"
          defaultSize="50%"
          minSize="30%"
          className="h-full overflow-y-auto"
        >
          {children[1]}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

/**
 * Below the desktop breakpoint the notes and the slides/summary panel stack. A small sticky
 * switcher keeps both one tap away, so a student can jump between their notes and the slides
 * during a lecture without scrolling past the whole editor.
 */
function StackedWorkspace({ children }: { children: [ReactNode, ReactNode] }) {
  const notesRef = useRef<HTMLDivElement>(null);
  const slidesRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<"notes" | "slides">("notes");

  useEffect(() => {
    const onScroll = () => {
      const top = slidesRef.current?.getBoundingClientRect().top;
      if (top === undefined) return;
      setActive(top < window.innerHeight * 0.45 ? "slides" : "notes");
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const go = (which: "notes" | "slides") => {
    const el = (which === "notes" ? notesRef : slidesRef).current;
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActive(which);
  };

  return (
    <div className="grid min-w-0 gap-4">
      <div
        className="sticky top-[env(safe-area-inset-top)] z-20 -mx-4 bg-background/90 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6"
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
      <div ref={notesRef} className="min-w-0 scroll-mt-16">
        {children[0]}
      </div>
      <div ref={slidesRef} className="mt-2 min-w-0 scroll-mt-16">
        {children[1]}
      </div>
    </div>
  );
}

export function AdjustableClassWorkspace({ children }: { children: [ReactNode, ReactNode] }) {
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return (
    <div className="relative min-w-0 lg:min-h-[26rem] lg:max-h-[100rem] lg:flex-1">
      {desktop ? (
        <DesktopWorkspace>{children}</DesktopWorkspace>
      ) : (
        <StackedWorkspace>{children}</StackedWorkspace>
      )}
    </div>
  );
}

import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { X } from "lucide-react";

const SLIDES_WIDTH_KEY = "lectureloop:fullscreen-slides-width";

/** The slides beside full-screen notes, with a handle to give either side more room. */
export function FullScreenSlides({
  children,
  onClose,
}: {
  /** The slide viewer; nothing when the class has no slides. */
  children: ReactNode;
  onClose: () => void;
}) {
  const asideRef = useRef<HTMLElement>(null);
  /** The panel's share of the width. */
  const [frac, setFrac] = useState<number | null>(() => {
    try {
      const v = Number(localStorage.getItem(SLIDES_WIDTH_KEY));
      return v > 0.15 && v < 0.85 ? v : null;
    } catch {
      return null;
    }
  });
  function setWidth(value: number) {
    const f = Math.min(0.85, Math.max(0.2, value));
    setFrac(f);
    try {
      localStorage.setItem(SLIDES_WIDTH_KEY, f.toFixed(3));
    } catch {
      /* private mode */
    }
  }
  function onDown(e: ReactPointerEvent<HTMLDivElement>) {
    const box = asideRef.current?.parentElement?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    // The handle is the panel's left edge: the panel spans from the pointer to its right edge.
    const right = el.parentElement?.getBoundingClientRect().right ?? box.right;
    const move = (ev: PointerEvent) => setWidth((right - ev.clientX) / box.width);
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }

  return (
    <aside
      ref={asideRef}
      id="notebook-slides"
      aria-label="Lecture slides"
      style={frac ? { width: `${frac * 100}%` } : undefined}
      className="relative flex w-[42%] min-w-[15rem] shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-background p-3 pl-5 max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-10 max-lg:!w-[85%] max-lg:shadow-xl"
    >
      {/* Drag to give the page or the slides more room (arrow keys work too). */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize slides panel"
        aria-valuenow={Math.round((frac ?? 0.42) * 100)}
        aria-valuemin={20}
        aria-valuemax={85}
        tabIndex={0}
        onPointerDown={onDown}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setWidth((frac ?? 0.42) + 0.03);
          if (e.key === "ArrowRight") setWidth((frac ?? 0.42) - 0.03);
        }}
        className="group absolute inset-y-0 left-0 z-10 flex w-4 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none max-lg:hidden"
      >
        <span className="flex h-14 w-1.5 items-center justify-center rounded-full bg-border transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary group-active:bg-primary" />
      </div>
      {/* Over the notes on narrower screens: a way back right on the panel. */}
      <button
        type="button"
        onClick={onClose}
        className="absolute right-2 top-2 z-10 grid h-11 w-11 place-items-center rounded-full border border-border bg-background/90 text-muted-foreground shadow-sm lg:hidden"
        aria-label="Close slides"
      >
        <X className="h-4 w-4" />
      </button>
      {children ?? (
        <p className="m-auto max-w-xs text-center text-sm text-muted-foreground">
          Add lecture slides on the Slides side to see them here.
        </p>
      )}
    </aside>
  );
}

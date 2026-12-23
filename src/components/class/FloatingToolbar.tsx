import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { GripVertical, SlidersHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type Edge = "top" | "bottom" | "left" | "right";
const EDGES: readonly (readonly [Edge, string])[] = [
  ["top", "Top"],
  ["bottom", "Bottom"],
  ["left", "Left"],
  ["right", "Right"],
];
const EDGE_KEY = "lectureloop:toolbar-edge";
/** A press that moves less than this is a tap, not a drag. */
const DRAG_START = 8;

/** Where the toolbar sits, remembered on this device. */
export function useToolbarEdge() {
  const [edge, setEdge] = useState<Edge>(() => {
    try {
      const saved = localStorage.getItem(EDGE_KEY);
      return EDGES.find(([e]) => e === saved)?.[0] ?? "top";
    } catch {
      return "top";
    }
  });
  const move = useCallback((to: Edge) => {
    setEdge(to);
    try {
      localStorage.setItem(EDGE_KEY, to);
    } catch {
      /* private mode */
    }
  }, []);
  return [edge, move] as const;
}

/** The side on which a toolbar's own menus open: away from its edge. */
const MenuSide = createContext<Edge>("bottom");
export const ToolbarEdgeProvider = ({ edge, children }: { edge: Edge; children: ReactNode }) => (
  <MenuSide.Provider
    value={({ top: "bottom", bottom: "top", left: "right", right: "left" } as const)[edge]}
  >
    {children}
  </MenuSide.Provider>
);
export const useToolbarMenuSide = () => useContext(MenuSide);

/** One button of the toolbar's own (not the tools of a mode). */
export const BAR_BUTTON =
  "inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0";

const POSITION: Record<Edge, string> = {
  top: "inset-x-0 top-[max(0.625rem,env(safe-area-inset-top))] justify-center px-[max(0.625rem,env(safe-area-inset-left))]",
  bottom:
    "inset-x-0 bottom-[max(0.625rem,env(safe-area-inset-bottom))] justify-center px-[max(0.625rem,env(safe-area-inset-left))]",
  left: "inset-y-0 left-[max(0.625rem,env(safe-area-inset-left))] items-center py-[max(0.625rem,env(safe-area-inset-top))]",
  right:
    "inset-y-0 right-[max(0.625rem,env(safe-area-inset-right))] items-center py-[max(0.625rem,env(safe-area-inset-top))]",
};

/**
 * The floating toolbar of full-screen notes, for typing and handwriting. The middle (`slotRef`)
 * is an empty box that the open mode fills with its own tools; it scrolls when they don't fit.
 */
export function FloatingToolbar({
  label,
  edge,
  onEdge,
  movable = true,
  touch,
  hidden,
  ghost,
  collapsed,
  onExpand,
  barRef,
  slotRef,
  start,
  end,
  floatRef,
}: {
  label: string;
  edge: Edge;
  onEdge: (edge: Edge) => void;
  /** Off while it is held in place, above the on-screen keyboard. */
  movable?: boolean;
  /** Fingers and pens: targets of at least 44 px. */
  touch: boolean;
  /** Faded out while typing on a computer. Still there for the keyboard and screen readers. */
  hidden: boolean;
  /** Nearly clear, and strokes pass through it: the pen is drawing. */
  ghost: boolean;
  collapsed: boolean;
  onExpand: () => void;
  barRef: RefObject<HTMLDivElement | null>;
  slotRef: (el: HTMLDivElement | null) => void;
  start: ReactNode;
  end: ReactNode;
  /** The whole of it, also while collapsed. */
  floatRef: RefObject<HTMLDivElement | null>;
}) {
  const vertical = edge === "left" || edge === "right";
  const slot = useRef<HTMLDivElement | null>(null);
  const setSlot = useCallback(
    (el: HTMLDivElement | null) => {
      slot.current = el;
      slotRef(el);
    },
    [slotRef],
  );
  const more = useMoreToScroll(slot, vertical);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const look = cn(
    "pointer-events-auto border border-border bg-background shadow-lg transition-opacity duration-200 motion-reduce:transition-none",
    hidden && "opacity-0 focus-within:opacity-100",
    ghost && "!pointer-events-none opacity-[0.12]",
  );

  return (
    <div
      ref={floatRef}
      className={cn("pointer-events-none absolute z-20 flex", POSITION[edge])}
      data-testid="floating-toolbar"
      data-edge={edge}
      data-hidden={hidden || undefined}
      data-ghost={ghost || undefined}
      data-collapsed={collapsed || undefined}
    >
      {/* Kept while collapsed, so the tools in it aren't rebuilt. */}
      <div
        ref={barRef}
        role="toolbar"
        aria-label={label}
        aria-orientation={vertical ? "vertical" : "horizontal"}
        className={cn(
          look,
          "flex min-h-0 min-w-0 items-center gap-1 rounded-2xl p-1.5",
          vertical
            ? "max-h-full flex-col [&_[data-group]]:flex-col [&_[data-line]]:mx-0 [&_[data-line]]:my-0.5 [&_[data-line]]:h-px [&_[data-line]]:w-6"
            : // Phones: the whole row scrolls, "Exit" stays in sight.
              "max-w-full [scrollbar-width:none] max-sm:overflow-x-auto max-sm:overscroll-x-contain",
          touch &&
            "[&_button]:h-11 [&_button]:min-w-11 [&_button]:max-sm:min-w-10 [&_button]:max-sm:px-1",
          !touch && "[&_[data-tool]]:h-8 [&_[data-tool]]:min-w-8",
          collapsed && "hidden",
        )}
        style={
          drag
            ? { transform: `translate(${drag.x}px, ${drag.y}px)`, transition: "none" }
            : undefined
        }
      >
        {movable && <MoveHandle edge={edge} onEdge={onEdge} vertical={vertical} onDrag={setDrag} />}
        {start}
        <Line />
        <div
          ref={setSlot}
          data-testid="toolbar-tools"
          className={cn(
            "flex min-h-0 min-w-0 shrink items-center gap-0.5 [scrollbar-width:none] [&>*]:shrink-0",
            vertical
              ? "flex-col overflow-y-auto overscroll-y-contain"
              : "overflow-x-auto overscroll-x-contain max-sm:shrink-0 max-sm:overflow-visible",
            // Fades out where there are more tools to scroll to.
            more &&
              (vertical
                ? "[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]"
                : "sm:[mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)]"),
          )}
        />
        <Line />
        {end}
      </div>
      {collapsed && (
        <button
          type="button"
          onClick={onExpand}
          className={cn(
            look,
            "grid h-11 w-11 place-items-center rounded-full text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5",
            vertical ? "mt-auto" : "ml-auto",
          )}
          aria-label="Show toolbar"
          title="Show toolbar"
          data-testid="toolbar-expand"
        >
          <SlidersHorizontal />
        </button>
      )}
    </div>
  );
}

/** Whether tools are out of sight past the end of the box. */
function useMoreToScroll(box: RefObject<HTMLElement | null>, vertical: boolean) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () =>
      setMore(
        vertical
          ? el.scrollHeight - el.clientHeight - el.scrollTop > 4
          : el.scrollWidth - el.clientWidth - el.scrollLeft > 4,
      );
    read();
    const size = new ResizeObserver(read);
    size.observe(el);
    const tools = new MutationObserver(read);
    tools.observe(el, { childList: true, subtree: true });
    el.addEventListener("scroll", read, { passive: true });
    return () => {
      size.disconnect();
      tools.disconnect();
      el.removeEventListener("scroll", read);
    };
  }, [box, vertical]);
  return more;
}

/** Between the groups of a toolbar; turns with it. */
export function Line() {
  return <span data-line className="mx-0.5 h-6 w-px shrink-0 bg-border" aria-hidden />;
}

/** Drag it to another edge, or press it for a menu with the four places. */
function MoveHandle({
  edge,
  onEdge,
  vertical,
  onDrag,
}: {
  edge: Edge;
  onEdge: (edge: Edge) => void;
  vertical: boolean;
  onDrag: (by: { x: number; y: number } | null) => void;
}) {
  const side = useToolbarMenuSide();
  const [open, setOpen] = useState(false);
  const from = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
  const dragged = useRef(false);
  const latest = useRef(onDrag);
  latest.current = onDrag;
  useEffect(() => () => latest.current(null), []);

  const onMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const f = from.current;
    if (!f || f.id !== e.pointerId) return;
    const by = { x: e.clientX - f.x, y: e.clientY - f.y };
    if (!f.dragging && Math.hypot(by.x, by.y) < DRAG_START) return;
    f.dragging = true;
    onDrag(by);
  };
  const onEnd = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const f = from.current;
    if (!f || f.id !== e.pointerId) return;
    from.current = null;
    onDrag(null);
    dragged.current = f.dragging;
    const area = e.currentTarget.closest("[data-fullscreen-shell]")?.getBoundingClientRect();
    if (!f.dragging || !area || e.type !== "pointerup") return;
    // Snaps to the nearest edge, measured in shares of the width and the height.
    const x = (e.clientX - area.left) / area.width;
    const y = (e.clientY - area.top) / area.height;
    const far: [Edge, number][] = [
      ["left", x],
      ["right", 1 - x],
      ["top", y],
      ["bottom", 1 - y],
    ];
    onEdge(far.sort((a, b) => a[1] - b[1])[0]![0]);
  };

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            BAR_BUTTON,
            "cursor-grab touch-none px-0 text-muted-foreground active:cursor-grabbing",
          )}
          aria-label="Move toolbar"
          title="Move toolbar: drag it to an edge, or press for a menu"
          data-testid="toolbar-move"
          onPointerDown={(e) => {
            e.preventDefault(); // the menu opens on a tap, not on the way to a drag
            if (e.button !== 0) return;
            dragged.current = false;
            from.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={onMove}
          onPointerUp={onEnd}
          onPointerCancel={onEnd}
          onLostPointerCapture={onEnd}
          onClick={() => {
            if (!dragged.current) setOpen((o) => !o);
            dragged.current = false;
          }}
        >
          <GripVertical className={cn(vertical && "rotate-90")} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="start" className="w-44">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Move toolbar
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup value={edge} onValueChange={(v) => onEdge(v as Edge)}>
          {EDGES.map(([value, name]) => (
            <DropdownMenuRadioItem key={value} value={value} className="min-h-11">
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

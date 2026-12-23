import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronsDownUp, Keyboard, PenLine, Presentation, Shrink } from "lucide-react";
import {
  BAR_BUTTON,
  FloatingToolbar,
  ToolbarEdgeProvider,
  useToolbarEdge,
  type Edge,
} from "@/components/class/FloatingToolbar";
import { FullScreenSlides } from "@/components/class/FullScreenSlides";
import { useInputKind } from "@/hooks/use-input-kind";
import { useKeyboardArea } from "@/hooks/use-keyboard-area";
import { usePenGuard } from "@/hooks/use-pen-guard";
import { cn } from "@/lib/utils";

export type FullScreenMode = "type" | "write";

/** Room for the toolbar beside the page, so it never covers what is being written. */
const ROOM: Record<Edge, string> = {
  top: "pt-[calc(var(--bar)+env(safe-area-inset-top))]",
  bottom: "pb-[calc(var(--bar)+env(safe-area-inset-bottom))]",
  left: "pl-[calc(var(--bar)+env(safe-area-inset-left))]",
  right: "pr-[calc(var(--bar)+env(safe-area-inset-right))]",
};
const CHIP: Record<Edge, string> = {
  top: "bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))]",
  right:
    "bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))]",
  left: "bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-[calc(5rem+env(safe-area-inset-left))]",
  bottom:
    "top-[max(0.5rem,env(safe-area-inset-top))] left-[max(0.75rem,env(safe-area-inset-left))]",
};

/**
 * The notes panel, and the same panel over the whole window. Going to full screen only changes
 * styles: the typed notes, the notebook and a running recording are the same ones, so cursor,
 * undo, unsaved text and ink all stay. Only the open mode's tools show, in one floating toolbar.
 */
export function FullScreenNotes({
  rootRef,
  on,
  mode,
  onMode,
  onExit,
  status,
  recording,
  slides,
  slotRef,
  onPenUsed,
  children,
}: {
  rootRef: RefObject<HTMLElement | null>;
  on: boolean;
  mode: FullScreenMode;
  onMode: (mode: FullScreenMode) => void;
  onExit: () => void;
  /** Whether the typed notes are saved. */
  status: ReactNode;
  recording: boolean;
  slides: ReactNode;
  /** Gets the empty box in the toolbar that the open mode fills with its tools. */
  slotRef: (el: HTMLDivElement | null) => void;
  /** Whether the student is writing with a pen (they zoom by pinching). */
  onPenUsed: (used: boolean) => void;
  children: ReactNode;
}) {
  const kind = useInputKind();
  const touch = kind !== "mouse";
  const typing = on && mode === "type";
  const area = useKeyboardArea(on);
  const keyboard = typing && area !== null;
  const [savedEdge, setEdge] = useToolbarEdge();
  // Above the keyboard, whatever its usual place is.
  const edge = keyboard ? "bottom" : savedEdge;
  const [collapsed, setCollapsed] = useState(false);
  const [slidesOpen, setSlidesOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const drawing = usePenGuard(rootRef, floatRef, on, on && mode === "write");
  const faded = useTypingFade(typing && !touch, barRef, rootRef);

  // A finger after the pen is the hand that holds it: still a pen user. A mouse isn't.
  const [penUsed, setPenUsed] = useState(false);
  if (kind === "pen" && !penUsed) setPenUsed(true);
  if (kind === "mouse" && penUsed) setPenUsed(false);
  useEffect(() => onPenUsed(on && penUsed), [on, penUsed, onPenUsed]);
  // Next time it opens with the tools and without the slides.
  if (!on && (collapsed || slidesOpen)) {
    setCollapsed(false);
    setSlidesOpen(false);
  }

  // Keyboard users: into the text on the way in, back to the button on the way out.
  const wasOn = useRef(on);
  useEffect(() => {
    if (wasOn.current === on) return;
    wasOn.current = on;
    const frame = requestAnimationFrame(() => {
      const root = rootRef.current;
      const now = document.activeElement;
      if (!root || (now instanceof HTMLElement && now !== document.body && now.offsetParent))
        return;
      const visible = (selector: string) =>
        [...root.querySelectorAll<HTMLElement>(selector)].find((el) => el.offsetParent);
      // Not into the text on a tablet: that would open the on-screen keyboard.
      const target = !on
        ? visible("[data-enter-full-screen]")
        : (!touch && visible(".ProseMirror")) || root;
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [on, touch, rootRef]);

  return (
    <section
      ref={rootRef}
      className={
        on
          ? "fixed inset-0 z-50 min-w-0 overflow-hidden bg-background outline-none"
          : "surface-paper flex min-w-0 flex-col overflow-hidden rounded-xl lg:h-full"
      }
      tabIndex={on ? -1 : undefined}
      data-tour="notes"
      data-fullscreen-shell={on ? mode : undefined}
      data-input={on ? kind : undefined}
      role={on ? "dialog" : undefined}
      aria-modal={on || undefined}
      aria-label={
        on ? (mode === "type" ? "Full-screen notes" : "Full-screen handwriting") : undefined
      }
    >
      <ToolbarEdgeProvider edge={edge}>
        <div
          className={
            on
              ? "absolute inset-0 flex flex-col [--bar:4rem] data-touch:[--bar:4.75rem]"
              : "contents"
          }
          data-touch={touch || undefined}
          // The visible part only: behind the on-screen keyboard nothing could be reached.
          style={on && area ? { top: area.top, height: area.height, bottom: "auto" } : undefined}
        >
          {on && (
            <FloatingToolbar
              label={mode === "type" ? "Formatting" : "Handwriting tools"}
              edge={edge}
              onEdge={setEdge}
              movable={!keyboard}
              touch={touch}
              hidden={faded}
              ghost={drawing}
              collapsed={collapsed}
              onExpand={() => setCollapsed(false)}
              barRef={barRef}
              slotRef={slotRef}
              floatRef={floatRef}
              start={
                <div
                  data-group
                  role="group"
                  aria-label="Type or handwrite"
                  className="flex shrink-0 items-center gap-0.5 rounded-xl bg-muted p-0.5"
                >
                  {(
                    [
                      ["type", "Type", Keyboard],
                      ["write", "Handwrite", PenLine],
                    ] as const
                  ).map(([value, name, Icon]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={mode === value}
                      aria-label={name}
                      title={name}
                      onClick={() => onMode(value)}
                      className={cn(
                        BAR_BUTTON,
                        !touch && "h-7",
                        // Phones have room for one: the mode to go to.
                        "max-sm:aria-pressed:hidden",
                        mode === value && "bg-background text-foreground shadow-sm",
                      )}
                      data-testid={`fullscreen-${value}`}
                    >
                      <Icon />
                    </button>
                  ))}
                </div>
              }
              end={
                <div data-group className="flex shrink-0 items-center gap-0.5 max-sm:contents">
                  <button
                    type="button"
                    onClick={() => setSlidesOpen((o) => !o)}
                    onMouseDown={(e) => e.preventDefault()}
                    aria-expanded={slidesOpen}
                    aria-controls="notebook-slides"
                    aria-label={slidesOpen ? "Hide slides" : "Show slides"}
                    title={slidesOpen ? "Hide slides" : "Show slides"}
                    className={cn(BAR_BUTTON, slidesOpen && "bg-primary/10 text-primary")}
                  >
                    <Presentation />
                  </button>
                  {touch && !keyboard && (
                    <button
                      type="button"
                      onClick={() => setCollapsed(true)}
                      className={cn(BAR_BUTTON, "max-sm:hidden")}
                      aria-label="Hide toolbar"
                      title="Hide toolbar"
                      data-testid="toolbar-collapse"
                    >
                      <ChevronsDownUp
                        className={cn((edge === "left" || edge === "right") && "rotate-90")}
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onExit}
                    className={cn(
                      BAR_BUTTON,
                      "max-sm:sticky max-sm:right-0 max-sm:rounded-none max-sm:bg-background max-sm:shadow-[0.375rem_0_0_0_var(--background)]",
                    )}
                    aria-label="Exit full screen"
                    title="Exit full screen (Esc)"
                    data-testid="fullscreen-exit"
                  >
                    <Shrink />
                    {!touch && "Exit"}
                  </button>
                </div>
              }
            />
          )}
          <div
            className={
              on
                ? cn(
                    "relative flex min-h-0 flex-1 gap-3 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]",
                    (mode === "write" || slidesOpen) && "p-3",
                    !collapsed && ROOM[edge],
                    // The status is above the text then.
                    edge === "bottom" && typing && "[--note-top:2.75rem]",
                  )
                : "contents"
            }
          >
            <div className={on ? "flex min-w-0 flex-1 flex-col" : "contents"}>{children}</div>
            {on && slidesOpen && (
              <FullScreenSlides onClose={() => setSlidesOpen(false)}>{slides}</FullScreenSlides>
            )}
          </div>
          {on && (typing || recording) && (
            <div
              className={cn(
                "pointer-events-none absolute z-10 flex max-w-[60%] items-center gap-3 rounded-full bg-background/85 px-2 py-1 text-xs",
                CHIP[edge],
              )}
              data-testid="fullscreen-status"
            >
              {recording && (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span
                    className="h-2 w-2 animate-pulse rounded-full bg-red-500 motion-reduce:animate-none"
                    aria-hidden
                  />
                  Recording
                </span>
              )}
              {typing && status}
            </div>
          )}
        </div>
      </ToolbarEdgeProvider>
    </section>
  );
}

/**
 * On a computer the toolbar fades out while the student types. It is back when the mouse moves,
 * when text is selected or when it gets the focus, and never fades with a menu open.
 * Alt+F10 goes from the text to the toolbar.
 */
function useTypingFade(
  on: boolean,
  barRef: RefObject<HTMLElement | null>,
  rootRef: RefObject<HTMLElement | null>,
) {
  const [faded, setFaded] = useState(false);
  useEffect(() => {
    if (!on) return;
    let x = NaN;
    let y = NaN;
    const inText = (n: EventTarget | null) =>
      n instanceof Element && Boolean(n.closest(".ProseMirror")) && rootRef.current?.contains(n);
    const onInput = (e: Event) => {
      const bar = barRef.current;
      if (!bar || !inText(e.target) || bar.contains(document.activeElement)) return;
      if (bar.querySelector('[aria-haspopup][data-state="open"]')) return;
      setFaded(true);
    };
    const onMove = (e: PointerEvent) => {
      const moved = !Number.isNaN(x) && (e.clientX !== x || e.clientY !== y);
      [x, y] = [e.clientX, e.clientY];
      if (moved) setFaded(false);
    };
    const onSelect = () => {
      const s = window.getSelection();
      if (s && !s.isCollapsed && inText(s.anchorNode?.parentElement ?? null)) setFaded(false);
    };
    const onFocus = (e: FocusEvent) => {
      if (barRef.current?.contains(e.target as Node)) setFaded(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F10" || !e.altKey || !inText(e.target)) return;
      e.preventDefault();
      barRef.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus();
    };
    window.addEventListener("input", onInput, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("focusin", onFocus, true);
    document.addEventListener("selectionchange", onSelect);
    return () => {
      setFaded(false);
      window.removeEventListener("input", onInput, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("selectionchange", onSelect);
    };
  }, [on, barRef, rootRef]);
  return on && faded;
}

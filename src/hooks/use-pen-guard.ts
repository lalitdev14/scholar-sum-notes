import { useEffect, useRef, useState, type RefObject } from "react";

/** A contact wider or taller than this is a palm, not a fingertip (as on the page itself). */
const PALM_SIZE = 32;
/** How long the pen must be up before the toolbar comes back and touches count again. */
const PEN_REST_MS = 600;

/**
 * Keeps the writing hand off a floating toolbar. `drawing` is true from the moment a pen touches
 * the page until it has been up for a moment. On the toolbar, touches from a palm are swallowed:
 * big contacts, and anything that touches while the pen is in use.
 * It only watches; drawing and palm rejection on the page itself are the notebook's own.
 */
export function usePenGuard(
  root: RefObject<HTMLElement | null>,
  toolbar: RefObject<HTMLElement | null>,
  open: boolean,
  on: boolean,
) {
  const [drawing, setDrawing] = useState(false);
  const pen = useRef({ down: false, at: -Infinity });

  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "pen") return;
      pen.current.at = performance.now();
      if (!(e.target instanceof HTMLCanvasElement) || !root.current?.contains(e.target)) return;
      clearTimeout(timer);
      pen.current.down = true;
      setDrawing(true);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "pen" || !pen.current.down) return;
      pen.current = { down: false, at: performance.now() };
      clearTimeout(timer);
      timer = setTimeout(() => setDrawing(false), PEN_REST_MS);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      clearTimeout(timer);
      pen.current = { down: false, at: -Infinity };
      setDrawing(false);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [on, root]);

  // The browser's own listeners: the tools come from the open mode's component, so React would
  // hand their events to that component's parents instead of to the toolbar.
  useEffect(() => {
    const bar = toolbar.current;
    if (!open || !bar) return;
    let palm = false;
    let at = Infinity;
    const inUse = () => pen.current.down || performance.now() - pen.current.at < PEN_REST_MS;
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const onDown = (e: PointerEvent) => {
      const touch = e.pointerType === "touch";
      palm = touch && (e.width > PALM_SIZE || e.height > PALM_SIZE || inUse());
      at = touch ? performance.now() : Infinity;
      if (palm) stop(e);
    };
    const onClick = (e: MouseEvent) => {
      // Also a hand that rested on the toolbar before the pen came down.
      if (e.detail !== 0 && (palm || pen.current.at > at)) stop(e);
    };
    bar.addEventListener("pointerdown", onDown, true);
    bar.addEventListener("click", onClick, true);
    return () => {
      bar.removeEventListener("pointerdown", onDown, true);
      bar.removeEventListener("click", onClick, true);
    };
  }, [open, toolbar]);

  return drawing;
}

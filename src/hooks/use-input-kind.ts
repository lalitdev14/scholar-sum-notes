import { useEffect, useState } from "react";

export type InputKind = "mouse" | "touch" | "pen";

/** Longer than the click that follows a tap. */
const SETTLE_MS = 120;

/**
 * What the student is pointing with right now: the last pointer used, or the device's main
 * pointer before any was. So an iPad with a trackpad and a laptop with a touch screen get the
 * controls that suit what is in the student's hand, and can switch at any moment.
 */
export function useInputKind(): InputKind {
  const [kind, setKind] = useState<InputKind>("mouse");
  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches) setKind("touch");
    let x = NaN;
    let y = NaN;
    let next: InputKind | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const known = (t: string): t is InputKind => t === "mouse" || t === "touch" || t === "pen";
    // Only once the finger or pen is up again: other controls have other sizes, and nothing may
    // move under a tap or a stroke.
    const onDown = (e: PointerEvent) => {
      clearTimeout(timer);
      if (known(e.pointerType)) next = e.pointerType;
    };
    const onUp = () => {
      clearTimeout(timer);
      timer = setTimeout(() => next && setKind(next), SETTLE_MS);
    };
    const onMove = (e: PointerEvent) => {
      if (e.buttons !== 0) return;
      if (e.pointerType === "pen") {
        next = "pen"; // hovering over the page
        setKind("pen");
      } else if (e.pointerType === "mouse") {
        // Browsers also report a "move" when the page changes under a mouse that stands still.
        const moved = !Number.isNaN(x) && (e.clientX !== x || e.clientY !== y);
        [x, y] = [e.clientX, e.clientY];
        if (!moved) return;
        next = "mouse";
        setKind("mouse");
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    window.addEventListener("pointermove", onMove, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("pointermove", onMove, true);
    };
  }, []);
  return kind;
}

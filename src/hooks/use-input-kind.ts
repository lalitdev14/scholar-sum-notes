import { useEffect, useState } from "react";

export type InputKind = "mouse" | "touch" | "pen";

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
    const on = (e: PointerEvent) => {
      // Browsers also report a "move" when the page changes under a mouse that stands still.
      const still =
        e.type === "pointermove" && (Number.isNaN(x) || (e.clientX === x && e.clientY === y));
      if (e.pointerType === "mouse") [x, y] = [e.clientX, e.clientY];
      if (still || (e.type === "pointermove" && e.pointerType === "touch")) return;
      if (e.pointerType === "mouse" || e.pointerType === "touch" || e.pointerType === "pen")
        setKind(e.pointerType);
    };
    window.addEventListener("pointerdown", on, true);
    window.addEventListener("pointermove", on, true);
    return () => {
      window.removeEventListener("pointerdown", on, true);
      window.removeEventListener("pointermove", on, true);
    };
  }, []);
  return kind;
}

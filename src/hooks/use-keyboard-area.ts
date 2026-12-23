import { useEffect, useState } from "react";

/** The part of the window above the on-screen keyboard, or null while the keyboard is closed. */
export type KeyboardArea = { top: number; height: number } | null;

/** Smaller changes are browser bars (or the iPad's shortcut bar), not a keyboard. */
const MIN_KEYBOARD = 120;

/**
 * Follows the on-screen keyboard through the visual viewport: on tablets and phones the keyboard
 * covers the page instead of resizing it, so `bottom: 0` would be behind it.
 */
export function useKeyboardArea(on: boolean): KeyboardArea {
  const [area, setArea] = useState<KeyboardArea>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!on || !vv) return;
    const read = () => {
      // Pinched in: the visible part is smaller for another reason.
      const full = Math.max(window.innerHeight, document.documentElement.clientHeight);
      const open = vv.scale < 1.05 && full - vv.height > MIN_KEYBOARD;
      const next = open ? { top: Math.round(vv.offsetTop), height: Math.round(vv.height) } : null;
      setArea((a) => (a?.top === next?.top && a?.height === next?.height ? a : next));
    };
    read();
    vv.addEventListener("resize", read);
    vv.addEventListener("scroll", read);
    window.addEventListener("orientationchange", read);
    return () => {
      vv.removeEventListener("resize", read);
      vv.removeEventListener("scroll", read);
      window.removeEventListener("orientationchange", read);
      setArea(null);
    };
  }, [on]);
  return area;
}

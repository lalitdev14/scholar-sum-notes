import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

const touchScreen = () =>
  navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches;

/**
 * Full screen for a part of the page: an overlay over the whole window, plus the browser's own
 * full screen on computers when it's allowed. The part keeps its place in the page (nothing is
 * rebuilt), so the caller only changes its styles while `on`.
 */
export function useFullScreen(root: RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(false);
  const leaving = useRef(false);

  const enter = useCallback(() => {
    setOn(true);
    // Also hide the browser's own bars where supported (the whole document, so messages
    // and dialogs stay visible). Not on touch screens: there a downward pen or finger swipe
    // ends the browser's full screen. The overlay alone covers the window just as well.
    const doc = document.documentElement;
    if (!touchScreen() && !document.fullscreenElement && doc.requestFullscreen) {
      doc.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    }
  }, []);
  const exit = useCallback(() => {
    setOn(false);
    if (!document.fullscreenElement) return;
    leaving.current = true;
    document.exitFullscreen().catch(() => (leaving.current = false));
  }, []);

  // Leaving the browser's full screen (Esc, gesture) also leaves this one. Not when this one was
  // left first: it may be open again by the time the browser is done.
  useEffect(() => {
    let wasNative = false;
    const onChange = () => {
      if (document.fullscreenElement) wasNative = true;
      else {
        if (wasNative && !leaving.current) setOn(false);
        wasNative = leaving.current = false;
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (!on) return;
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    const prevOverscroll = html.style.overscrollBehavior;
    html.style.overflow = "hidden"; // no page scrolling behind the overlay
    html.style.overscrollBehavior = "none"; // no pull-to-refresh / bounce while writing
    // The rest of the page is hidden behind it: out of reach for Tab and screen readers too.
    // Messages (toasts) stay, and dialogs and menus open outside of what is on the page now.
    const hidden: Element[] = [];
    for (let el: Element | null = root.current; el && el !== document.body; el = el.parentElement) {
      for (const other of el.parentElement?.children ?? []) {
        if (other === el || other.hasAttribute("inert") || other.matches("script, style")) continue;
        if (other.matches("[aria-live]") || other.querySelector("[data-sonner-toaster]")) continue;
        other.setAttribute("inert", "");
        hidden.push(other);
      }
    }
    // Esc closes an open menu first (it marks the event handled), then full screen. The text
    // editor marks every Esc as handled, so there the menu itself is looked for, before it closes.
    let menuOpen = false;
    const onKeyFirst = (e: KeyboardEvent) => {
      if (e.key === "Escape")
        menuOpen = Boolean(document.querySelector("[data-radix-popper-content-wrapper]"));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || menuOpen) return;
      const inText = e.target instanceof Element && Boolean(e.target.closest(".ProseMirror"));
      if (!e.defaultPrevented || inText) exit();
    };
    window.addEventListener("keydown", onKeyFirst, true);
    window.addEventListener("keydown", onKey);
    return () => {
      html.style.overflow = prevOverflow;
      html.style.overscrollBehavior = prevOverscroll;
      for (const el of hidden) el.removeAttribute("inert");
      window.removeEventListener("keydown", onKeyFirst, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [on, exit, root]);

  return { on, enter, exit };
}

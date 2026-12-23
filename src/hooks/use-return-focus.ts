import { useRef } from "react";

/** Whether the student already moved on to something outside the menu or dialog that is closing. */
export function focusMovedOn(closing: Event) {
  const now = document.activeElement;
  const from = closing.currentTarget;
  return !!now && now !== document.body && !(from instanceof Node && from.contains(now));
}

/**
 * Dialogs opened from state (not from a `Trigger`) give the focus back to whatever had it, so a
 * keyboard user carries on where they were. The dialog library only does that for its own triggers.
 */
export function useReturnFocus(
  onOpenAutoFocus?: (event: Event) => void,
  onCloseAutoFocus?: (event: Event) => void,
) {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: (event: Event) => {
      opener.current = document.activeElement as HTMLElement | null;
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus: (event: Event) => {
      onCloseAutoFocus?.(event);
      const back = opener.current;
      if (event.defaultPrevented || !back?.isConnected || back === document.body) return;
      event.preventDefault();
      if (!focusMovedOn(event)) back.focus({ preventScroll: true });
    },
  };
}

import { useRef, type ReactNode } from "react";
import { focusMovedOn } from "@/hooks/use-return-focus";

/**
 * For menus whose items open a dialog or a prompt: the menu button gets the focus first, so the
 * dialog gives it back there when it closes. Spread `contentProps` on the menu's content and wrap
 * those items' actions in `run`.
 */
export function useMenuAction() {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const acted = useRef(false);
  return {
    triggerRef,
    run: (action: () => void) => () => {
      acted.current = true;
      const focus = () => triggerRef.current?.focus({ preventScroll: true });
      focus();
      setTimeout(() => {
        focus(); // the closing menu may have taken it back
        action();
      }, 0);
    },
    contentProps: {
      onCloseAutoFocus: (e: Event) => {
        if (acted.current || focusMovedOn(e)) e.preventDefault();
        acted.current = false;
      },
    },
  };
}

/** Why a menu item is off, or its current value, in small print at the end of the row. */
export function MenuHint({ children }: { children: ReactNode }) {
  return (
    <span className="ml-auto min-w-0 truncate pl-3 text-xs text-muted-foreground">{children}</span>
  );
}

/** Menu rows are at least 44 px tall on phones and tablets. */
export const MENU_ROW = "min-h-9 pointer-coarse:min-h-11 max-lg:min-h-11";

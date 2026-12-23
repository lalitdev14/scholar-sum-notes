import { useEffect, useRef } from "react";
import type { ClassTab } from "@/lib/class-tab";

const TAB_BUTTON: Record<ClassTab, string> = {
  type: '[data-tour="tab-type"]',
  write: '[data-tour="tab-write"]',
  record: '[data-tour="tab-record"]',
  summary: '[data-class-tab="summary"]',
};

/**
 * Opens the tab named in `?tab=` once, brings it into view, and drops it from the address so
 * the same link works again later and a reload doesn't undo the student's own tab choice.
 */
export function useOpenClassTab(
  tab: ClassTab | undefined,
  navigate: (to: { search: { tab?: ClassTab }; replace: true; resetScroll: false }) => unknown,
  open: (tab: ClassTab) => void,
) {
  const latest = useRef({ navigate, open });
  latest.current = { navigate, open };
  useEffect(() => {
    if (!tab) return;
    latest.current.open(tab);
    void latest.current.navigate({ search: {}, replace: true, resetScroll: false });
    // After the router has put the page at the top. Not cancelled when `tab` is dropped above.
    setTimeout(() => {
      const button = document.querySelector<HTMLElement>(TAB_BUTTON[tab]);
      if (!button) return;
      button.focus({ preventScroll: true });
      // Phones stack the panels: the summary is below the notes.
      if (window.innerWidth < 1024) button.scrollIntoView({ block: "start" });
    }, 80);
  }, [tab]);
}

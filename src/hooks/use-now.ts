import { useSyncExternalStore } from "react";

/**
 * One shared clock for the whole app: a single timer that fires on each second while anything
 * is subscribed, so several clocks on a page tick together.
 */
let current: Date | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function tick() {
  current = new Date();
  for (const l of listeners) l();
  timer = setTimeout(tick, 1000 - (current.getTime() % 1000) + 5);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) tick();
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

const getSnapshot = () => current;
const getServerSnapshot = () => null;

/** The current time, updated every second on the second (null on the server, to keep SSR stable). */
export function useNow(): Date | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

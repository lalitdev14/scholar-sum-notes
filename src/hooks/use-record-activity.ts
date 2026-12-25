import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isOffline } from "@/lib/offline/session";

const EVERY_MS = 5 * 60_000;
/** After a failed save, try again this soon. */
const RETRY_MS = 15_000;
let last: { userId: string; at: number } | null = null;
let missing = false;

/**
 * Tells the server this person is using the app now, at most every 5 minutes, for
 * Admin → Sign-ins. Only the time is kept. Never throws: nothing depends on it.
 */
async function recordActivity(userId: string) {
  if (missing || isOffline() || document.visibilityState !== "visible") return;
  if (last?.userId === userId && Date.now() - last.at < EVERY_MS) return;
  last = { userId, at: Date.now() };
  try {
    const { error } = await supabase.rpc("record_activity");
    if (!error) return;
    // The migration hasn't run: don't ask again until the page is reloaded.
    if (error.code === "PGRST202") missing = true;
  } catch {
    // Offline or blocked.
  }
  last = { userId, at: Date.now() - EVERY_MS + RETRY_MS };
}

/** Records activity when a page opens and while the person uses it. */
export function useRecordActivity(userId: string) {
  useEffect(() => {
    if (!userId) return;
    const record = () => void recordActivity(userId);
    record();
    const events = ["pointerdown", "keydown", "visibilitychange"] as const;
    for (const e of events) document.addEventListener(e, record);
    return () => {
      for (const e of events) document.removeEventListener(e, record);
    };
  }, [userId]);
}

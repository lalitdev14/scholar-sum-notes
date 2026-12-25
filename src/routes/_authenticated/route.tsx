import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { UpdatesPopup } from "@/components/UpdatesPopup";
import { useRecordActivity } from "@/hooks/use-record-activity";
import { removeDeviceBeforeSignOut } from "@/lib/push-client";
import { clearOfflineData, startOffline } from "@/lib/offline/engine";
import { isNetworkError } from "@/lib/offline/outbox";
import { isOffline, readLocalSession } from "@/lib/offline/session";
import type { User } from "@supabase/supabase-js";

// Sign out after 30 days without using the app (audit L5). Supabase's own session
// timeout needs a paid plan, so the app enforces it on this device.
const LAST_ACTIVE_KEY = "lectureloop:last-active";
const INACTIVITY_LIMIT_MS = 30 * 24 * 60 * 60 * 1000;

function readLastActive(): number | null {
  try {
    const v = Number(localStorage.getItem(LAST_ACTIVE_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function markActive() {
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
  } catch {
    /* storage unavailable */
  }
}

// The session was checked with the auth server this recently, for this access token: moving
// between pages reuses that check instead of waiting for a network round trip on every
// click (opening a class must respond at once). Signing out clears the saved session, so
// the local check below still sends a signed-out visitor to sign in straight away.
const VERIFIED_FOR_MS = 60_000;
let verified: { token: string; at: number } | null = null;

export const Route = createFileRoute("/_authenticated")({
  staticData: { sitemap: "exclude-subtree" },
  ssr: false,
  beforeLoad: async ({ context }) => {
    const last = readLastActive();
    if (last && Date.now() - last > INACTIVITY_LIMIT_MS) {
      await removeDeviceBeforeSignOut();
      await clearOfflineData();
      await supabase.auth.signOut(isOffline() ? { scope: "local" } : undefined);
      try {
        localStorage.removeItem(LAST_ACTIVE_KEY);
      } catch {
        /* ignore */
      }
      throw redirect({ to: "/auth" });
    }
    // Offline: stay signed in with the session saved on this device (the auth server can't be
    // asked, and supabase-js could spend ~30 s trying to refresh an expired token first).
    if (isOffline()) {
      const saved = readLocalSession();
      if (!saved) throw redirect({ to: "/auth" });
      markActive();
      await startOffline(context.queryClient);
      return { user: saved.user as unknown as User };
    }
    const { data: local } = await supabase.auth.getSession();
    const session = local.session;
    if (!session) throw redirect({ to: "/auth" });
    // Cached classes and notes (and the queue of offline changes) for this student.
    const offlineReady = startOffline(context.queryClient);
    if (verified?.token === session.access_token && Date.now() - verified.at < VERIFIED_FOR_MS) {
      markActive();
      await offlineReady;
      return { user: session.user };
    }
    const { data, error } = await supabase.auth.getUser();
    if (error && isNetworkError(error)) {
      // Connected to a network without internet: trust the saved session, as offline.
      markActive();
      await offlineReady;
      return { user: session.user };
    }
    if (error || !data.user) {
      verified = null;
      throw redirect({ to: "/auth" });
    }
    verified = { token: session.access_token, at: Date.now() };
    markActive();
    await offlineReady;
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const navigate = useNavigate();
  useRecordActivity(Route.useRouteContext().user.id);
  // Refresh the activity stamp while the app is in use (at most once a minute). A tab
  // left open for longer than the limit is signed out when the student comes back to it.
  useEffect(() => {
    let last = 0;
    const onActivity = () => {
      if (document.visibilityState !== "visible") return; // leaving the page isn't activity
      const stamp = readLastActive();
      if (stamp && Date.now() - stamp > INACTIVITY_LIMIT_MS) {
        void removeDeviceBeforeSignOut()
          .then(() => clearOfflineData())
          .then(() => supabase.auth.signOut(isOffline() ? { scope: "local" } : undefined))
          .then(() => navigate({ to: "/auth" }));
        return;
      }
      if (Date.now() - last < 60_000) return;
      last = Date.now();
      markActive();
    };
    window.addEventListener("pointerdown", onActivity);
    window.addEventListener("keydown", onActivity);
    document.addEventListener("visibilitychange", onActivity);
    return () => {
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      document.removeEventListener("visibilitychange", onActivity);
    };
  }, [navigate]);

  return (
    <>
      <Outlet />
      <UpdatesPopup />
    </>
  );
}

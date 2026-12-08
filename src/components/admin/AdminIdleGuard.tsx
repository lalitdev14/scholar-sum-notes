import { useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { msUntilIdleSignOut, sessionPhase, type SessionPhase } from "@/lib/admin-security";

/** Shared by every portal tab in this browser, so one idle tab doesn't sign out a busy one. */
const ACTIVITY_KEY = "lectureloop.admin.lastActivity";
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "mousemove", "scroll"];

function readShared(): number {
  try {
    return Number(window.localStorage.getItem(ACTIVITY_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeShared(at: number) {
  try {
    window.localStorage.setItem(ACTIVITY_KEY, String(at));
  } catch {
    // Private mode etc.: this tab's own timer still works.
  }
}

/**
 * Short admin sessions: a warning after 25 minutes without activity, sign-out from the portal
 * at 30, and an absolute limit 12 hours after the admin signed in (the server refuses admin
 * requests after 12 hours too). The student app's 30-day rule is untouched.
 */
export function AdminIdleGuard({
  signedInAt,
  onExpire,
}: {
  signedInAt: number | null;
  onExpire: (reason: "idle" | "absolute") => void;
}) {
  const lastActivity = useRef(Date.now());
  const [phase, setPhase] = useState<SessionPhase>("active");
  const [now, setNow] = useState(() => Date.now());
  const phaseRef = useRef<SessionPhase>("active");
  const expired = useRef(false);

  useEffect(() => {
    lastActivity.current = Date.now();
    writeShared(lastActivity.current);

    const onActivity = () => {
      // Once the warning shows, only "Stay signed in" keeps the session.
      if (phaseRef.current !== "active") return;
      const t = Date.now();
      if (t - lastActivity.current < 1000) return;
      lastActivity.current = t;
      writeShared(t);
    };
    for (const e of ACTIVITY_EVENTS)
      window.addEventListener(e, onActivity, { passive: true, capture: true });

    const tick = () => {
      const t = Date.now();
      const latest = Math.max(lastActivity.current, readShared());
      lastActivity.current = latest;
      const next = sessionPhase({ now: t, lastActivity: latest, signedInAt });
      phaseRef.current = next;
      setPhase(next);
      setNow(t);
      if ((next === "idle-expired" || next === "absolute-expired") && !expired.current) {
        expired.current = true;
        onExpire(next === "idle-expired" ? "idle" : "absolute");
      }
    };
    const timer = window.setInterval(tick, 1000);
    tick();
    return () => {
      window.clearInterval(timer);
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, onActivity, { capture: true });
    };
  }, [signedInAt, onExpire]);

  function staySignedIn() {
    const t = Date.now();
    lastActivity.current = t;
    writeShared(t);
    phaseRef.current = "active";
    setPhase("active");
  }

  const left = msUntilIdleSignOut(now, lastActivity.current);
  const mins = Math.floor(left / 60000);
  const secs = Math.floor((left % 60000) / 1000);

  return (
    <AlertDialog open={phase === "warning"}>
      <AlertDialogContent
        className="rounded-[1.25rem] sm:max-w-sm"
        data-testid="admin-idle-warning"
      >
        <AlertDialogHeader>
          <span className="grid h-10 w-10 place-items-center rounded-full bg-bold-violet/10 text-bold-violet-text">
            <Clock className="h-5 w-5" aria-hidden="true" />
          </span>
          <AlertDialogTitle className="text-xl">Still there?</AlertDialogTitle>
          <AlertDialogDescription>
            For security, you'll be signed out of the admin portal in{" "}
            <strong className="tabular-nums" data-testid="admin-idle-countdown">
              {mins}:{String(secs).padStart(2, "0")}
            </strong>{" "}
            because there's been no activity for 25 minutes.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction
            className="rounded-full font-semibold"
            onClick={staySignedIn}
            data-testid="admin-idle-stay"
          >
            Stay signed in
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

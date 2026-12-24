import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bell, BellOff, Loader2, Send, Share, SquarePlus } from "lucide-react";
import {
  currentSubscription,
  isIos,
  permissionState,
  pushSupport,
  subscribeThisDevice,
  unsubscribeThisDevice,
  vapidPublicKey,
  type PushSupport,
} from "@/lib/push-client";
import {
  getReminderStatus,
  saveReminderSettings,
  sendTestNotification,
} from "@/lib/reminders.functions";
import { useOnline } from "@/lib/offline/engine";
import { friendlyError } from "@/lib/utils";

export const REMINDERS_KEY = ["reminders-status"] as const;

type DeviceInfo = {
  support: PushSupport;
  permission: NotificationPermission | "unsupported";
  endpoint: string | null;
};

/** Browser-only facts about this device (null until mounted, to keep SSR stable). */
function useDevice() {
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const refresh = useCallback(async () => {
    const support = pushSupport();
    let endpoint: string | null = null;
    try {
      endpoint = (await currentSubscription())?.endpoint ?? null;
    } catch {
      endpoint = null;
    }
    setDevice({ support, permission: permissionState(), endpoint });
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { device, refresh };
}

/** How to allow notifications again after "Block", per browser. */
function deniedHelp(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (isIos()) {
    return "Open the iPhone Settings app → Notifications → LectureLoop, and turn on Allow Notifications.";
  }
  if (/Firefox\//.test(ua)) {
    return "Click the icon left of the address bar → Permissions → Send notifications → Allow, then reload this page.";
  }
  if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua)) {
    return "Safari → Settings → Websites → Notifications → set LectureLoop to Allow, then reload this page.";
  }
  return "Click the icon left of the address bar → Site settings → Notifications → Allow, then reload this page.";
}

/**
 * Home page "Reminders" card (REQ-2026-11-30-class-and-meeting-push-reminders; classes only
 * since REQ-2026-12-01-remove-google-calendar-sync): turn push reminders on/off for this device,
 * send a test, or turn them off on every device of the account. On an iPhone or iPad that hasn't added
 * LectureLoop to the Home Screen it explains how.
 */
export function RemindersCard() {
  const offline = !useOnline();
  const queryClient = useQueryClient();
  const { device, refresh } = useDevice();
  const [busy, setBusy] = useState<null | "on" | "off" | "test" | "everywhere">(null);

  const { data: status, isPending } = useQuery({
    queryKey: [...REMINDERS_KEY, device?.endpoint ?? null],
    queryFn: () => getReminderStatus({ data: { endpoint: device?.endpoint ?? null } }),
    enabled: !!device,
    staleTime: 60_000,
    retry: 1,
  });

  useEffect(() => {
    if (window.location.hash === "#reminders") {
      setTimeout(
        () => document.getElementById("reminders")?.scrollIntoView({ block: "start" }),
        300,
      );
    }
  }, []);

  const configured = !!status?.configured && !!vapidPublicKey();
  const on = !!device?.endpoint && !!status?.thisDevice && device.permission === "granted";
  const state = !device
    ? "loading"
    : device.support === "ios-needs-install"
      ? "ios-install"
      : device.support === "unsupported"
        ? "unsupported"
        : isPending
          ? "loading"
          : !configured
            ? "unavailable"
            : device.permission === "denied"
              ? "denied"
              : on
                ? "on"
                : "off";

  async function reload() {
    await refresh();
    await queryClient.invalidateQueries({ queryKey: REMINDERS_KEY });
  }

  async function turnOn() {
    setBusy("on");
    try {
      const outcome = await subscribeThisDevice();
      // Turned off everywhere before: this turns them back on.
      if (outcome === "subscribed" && status?.settings.classes === false)
        await saveReminderSettings({ data: { classes: true } });
      if (outcome === "subscribed") toast.success("Reminders on for this device");
      else if (outcome === "denied") toast.error("Notifications are blocked for LectureLoop.");
      await reload();
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't turn on reminders"));
      await reload();
    } finally {
      setBusy(null);
    }
  }

  async function turnOff() {
    setBusy("off");
    try {
      await unsubscribeThisDevice();
      toast.success("Reminders off for this device");
      await reload();
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't turn off reminders"));
    } finally {
      setBusy(null);
    }
  }

  async function sendTest() {
    if (!device?.endpoint) return;
    setBusy("test");
    try {
      const { result } = await sendTestNotification({ data: { endpoint: device.endpoint } });
      if (result === "sent") toast.success("Test notification sent");
      else if (result === "failed")
        toast.error("Couldn't deliver the test notification. Try again.");
      else {
        toast.error("This device isn't registered any more. Turn reminders on again.");
        await reload();
      }
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't send a test notification"));
    } finally {
      setBusy(null);
    }
  }

  /** The setting is for the account, so it also covers a device the student no longer has. */
  async function setEverywhere(classes: boolean) {
    setBusy("everywhere");
    try {
      await saveReminderSettings({ data: { classes } });
      toast.success(classes ? "Reminders on" : "Reminders off on all your devices");
      await reload();
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't save the reminder setting"));
    } finally {
      setBusy(null);
    }
  }

  const accent = "var(--home-accent)";
  const fill = "var(--uni-primary, #57068c)";
  const primaryBtn =
    "inline-flex shrink-0 items-center justify-center gap-2 h-10 rounded-xl px-4 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70";
  const linkBtn =
    "inline-flex items-center gap-1.5 min-h-10 rounded-lg px-2 text-xs font-medium text-home-label underline-offset-4 transition hover:text-home-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60";
  const allOff = status?.settings.classes === false;
  const otherDevices = (status?.devices ?? 0) - (on ? 1 : 0);
  const line = {
    loading: "Checking reminders…",
    on: allOff
      ? "Turned off on all your devices"
      : "On for this device, 15 and 5 minutes before each class",
    off: "Get a notification 15 and 5 minutes before each class",
    denied: "Notifications are blocked on this device",
    "ios-install": "Add LectureLoop to your Home Screen to get them",
    unsupported:
      "This browser can't show reminders. Try Chrome, Edge, Firefox or Safari on a computer or Android phone.",
    unavailable: "Reminders aren't available yet.",
  }[state];
  const spin = <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />;

  return (
    <section
      id="reminders"
      data-tour="reminders"
      className="mt-4 scroll-mt-6 rounded-2xl border border-home-line bg-home-block p-4 sm:px-6"
      aria-labelledby="reminders-title"
      data-testid="reminders-card"
      data-reminders-state={state}
      // Changing reminders needs internet: the controls are inactive offline.
      inert={offline}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-home-icon-bg"
          style={{ color: accent }}
          aria-hidden="true"
        >
          <Bell className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <h2 id="reminders-title" className="font-sans font-semibold text-home-ink">
            Class reminders
            {offline && (
              <span
                className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
                data-testid="reminders-needs-internet"
              >
                Needs internet
              </span>
            )}
          </h2>
          <p
            className="text-sm text-home-muted"
            data-testid="reminders-status"
            aria-busy={state === "loading"}
          >
            {line}
          </p>
        </div>
        {(state === "on" || state === "off") && (
          <div className="flex flex-wrap items-center gap-1 max-sm:w-full">
            {!allOff && otherDevices > 0 && (
              <button
                type="button"
                onClick={() => void setEverywhere(false)}
                disabled={busy !== null}
                className={`${linkBtn} max-sm:order-last`}
                style={{ outlineColor: accent }}
                title={`Reminders are on for ${otherDevices} other device${otherDevices === 1 ? "" : "s"}`}
                data-testid="reminders-everywhere-off"
              >
                {busy === "everywhere" && spin}
                Turn off on all devices
              </button>
            )}
            {state === "on" && !allOff && (
              <>
                <button
                  type="button"
                  onClick={() => void sendTest()}
                  disabled={busy !== null}
                  className={linkBtn}
                  style={{ outlineColor: accent }}
                  data-testid="reminders-test"
                >
                  {busy === "test" ? spin : <Send className="h-3.5 w-3.5" aria-hidden="true" />}
                  Send a test
                </button>
                <button
                  type="button"
                  onClick={() => void turnOff()}
                  disabled={busy !== null}
                  className={linkBtn}
                  style={{ outlineColor: accent }}
                  data-testid="reminders-disable"
                >
                  {busy === "off" ? spin : <BellOff className="h-3.5 w-3.5" aria-hidden="true" />}
                  Turn off
                </button>
              </>
            )}
            {(state === "off" || allOff) && (
              <button
                type="button"
                onClick={() => void (state === "off" ? turnOn() : setEverywhere(true))}
                disabled={busy !== null}
                className={`${primaryBtn} max-sm:w-full`}
                style={{ backgroundColor: fill, outlineColor: accent }}
                data-testid="reminders-enable"
              >
                {(busy === "on" || (busy === "everywhere" && allOff)) && spin}
                Turn on
              </button>
            )}
          </div>
        )}
      </div>

      {state === "denied" && (
        <div
          className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-home-ink"
          role="status"
          data-testid="reminders-denied"
        >
          <p className="text-home-body">{deniedHelp()}</p>
          <button
            type="button"
            onClick={() => void reload()}
            className={`${linkBtn} mt-2 px-0`}
            style={{ outlineColor: accent }}
          >
            I've allowed it — check again
          </button>
        </div>
      )}

      {state === "ios-install" && (
        <div
          className="mt-3 rounded-xl bg-home-icon-bg/60 p-4 text-sm text-home-body"
          data-testid="reminders-ios-guide"
        >
          <p className="font-medium text-home-ink">
            On iPhone and iPad, reminders work once LectureLoop is on your Home Screen (iOS 16.4 or
            later):
          </p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>
              Tap the Share button{" "}
              <Share className="inline h-4 w-4 align-text-bottom" aria-label="Share" /> in Safari.
            </li>
            <li>
              Choose <strong>Add to Home Screen</strong>{" "}
              <SquarePlus className="inline h-4 w-4 align-text-bottom" aria-hidden="true" />, then
              Add.
            </li>
            <li>Open LectureLoop from the Home Screen and turn on reminders here.</li>
          </ol>
        </div>
      )}
    </section>
  );
}

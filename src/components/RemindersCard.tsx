import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bell, BellOff, Loader2, Send, Share, SquarePlus } from "lucide-react";
import { Switch } from "@/components/ui/switch";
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
  type ReminderStatus,
} from "@/lib/reminders.functions";
import type { ReminderSettings } from "@/lib/reminders";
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
 * send a test, and turn class reminders on/off. On an iPhone or iPad that hasn't added
 * LectureLoop to the Home Screen it explains how.
 */
export function RemindersCard() {
  const offline = !useOnline();
  const queryClient = useQueryClient();
  const { device, refresh } = useDevice();
  const [busy, setBusy] = useState<null | "on" | "off" | "test">(null);
  const [savingSetting, setSavingSetting] = useState<keyof ReminderSettings | null>(null);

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

  async function toggle(key: keyof ReminderSettings, value: boolean) {
    const k = [...REMINDERS_KEY, device?.endpoint ?? null];
    const prev = queryClient.getQueryData<ReminderStatus>(k);
    if (prev)
      queryClient.setQueryData(k, { ...prev, settings: { ...prev.settings, [key]: value } });
    setSavingSetting(key);
    try {
      const settings = await saveReminderSettings({ data: { [key]: value } });
      const cur = queryClient.getQueryData<ReminderStatus>(k);
      if (cur) queryClient.setQueryData(k, { ...cur, settings });
    } catch (err) {
      if (prev) queryClient.setQueryData(k, prev);
      toast.error(friendlyError(err, "Couldn't save the reminder setting"));
    } finally {
      setSavingSetting(null);
    }
  }

  const accent = "var(--home-accent)";
  const fill = "var(--uni-primary, #57068c)";
  const primaryBtn =
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70";
  const linkBtn =
    "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-home-label underline-offset-4 transition hover:text-home-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60";
  const settings = status?.settings ?? { classes: true };
  const showToggles =
    state === "on" || (state !== "loading" && (status?.devices ?? 0) > 0 && configured);

  return (
    <section
      id="reminders"
      data-tour="reminders"
      className="mt-10 scroll-mt-6 rounded-2xl border border-home-line bg-home-block p-5 sm:p-6"
      aria-labelledby="reminders-title"
      data-testid="reminders-card"
      data-reminders-state={state}
      // Changing reminders needs internet: the controls are inactive offline.
      inert={offline}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2
          id="reminders-title"
          className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-home-label"
        >
          <Bell className="h-4 w-4" style={{ color: accent }} aria-hidden="true" />
          Reminders
          {offline && (
            <span
              className="rounded-full bg-muted px-2 py-0.5 text-[0.65rem] normal-case tracking-normal text-muted-foreground"
              data-testid="reminders-needs-internet"
            >
              Needs internet
            </span>
          )}
        </h2>
        {state === "on" && (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => void sendTest()}
              disabled={busy !== null}
              className={linkBtn}
              style={{ outlineColor: accent }}
              data-testid="reminders-test"
            >
              {busy === "test" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Send test notification
            </button>
            <button
              type="button"
              onClick={() => void turnOff()}
              disabled={busy !== null}
              className={linkBtn}
              style={{ outlineColor: accent }}
              data-testid="reminders-disable"
            >
              {busy === "off" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Turn off
            </button>
          </div>
        )}
      </div>

      {state === "loading" && (
        <p className="mt-3 text-sm text-home-muted" aria-busy="true">
          Checking reminders…
        </p>
      )}

      {state === "on" && (
        <p className="mt-2 text-sm text-home-muted" data-testid="reminders-status">
          <span className="font-medium text-home-text">Reminders on for this device</span> · 15 and
          5 minutes before each class.
        </p>
      )}

      {state === "off" && (
        <div className="mt-3 flex flex-col gap-3 rounded-xl bg-home-icon-bg/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-home-body">
            Get a notification on this device 15 and 5 minutes before each class, even when
            LectureLoop isn't open.
          </p>
          <button
            type="button"
            onClick={() => void turnOn()}
            disabled={busy !== null}
            className={primaryBtn}
            style={{ backgroundColor: fill, outlineColor: accent }}
            data-testid="reminders-enable"
          >
            {busy === "on" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Turn on reminders
          </button>
        </div>
      )}

      {state === "denied" && (
        <div
          className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-home-ink"
          role="status"
          data-testid="reminders-denied"
        >
          <p className="font-medium">Notifications are blocked for LectureLoop on this device.</p>
          <p className="mt-1 text-home-body">{deniedHelp()}</p>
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

      {state === "unsupported" && (
        <p className="mt-3 text-sm text-home-body" data-testid="reminders-unsupported">
          This browser can't show reminders. Try Chrome, Edge, Firefox or Safari on a computer or
          Android phone, or add LectureLoop to the Home Screen on iPhone.
        </p>
      )}

      {state === "unavailable" && (
        <p className="mt-3 text-sm text-home-muted" data-testid="reminders-unavailable">
          Reminders aren't available yet.
        </p>
      )}

      {showToggles && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2" data-testid="reminders-settings">
          {([["classes", "Classes", "Before each class with saved times"]] as const).map(
            ([key, label, hint]) => (
              <label
                key={key}
                className="flex items-center justify-between gap-3 rounded-xl border border-home-line px-4 py-3"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-home-ink">{label}</span>
                  <span className="block text-xs text-home-muted">{hint}</span>
                </span>
                <Switch
                  checked={settings[key]}
                  disabled={savingSetting === key}
                  onCheckedChange={(v) => void toggle(key, v)}
                  aria-label={`${label} reminders`}
                  data-testid={`reminders-toggle-${key}`}
                />
              </label>
            ),
          )}
        </div>
      )}
    </section>
  );
}

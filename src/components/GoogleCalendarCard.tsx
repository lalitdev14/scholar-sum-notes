import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarDays, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { GOOGLE_CALENDAR_KEY, useMySections } from "@/lib/class-sections";
import {
  disconnectGoogleCalendar,
  getGoogleCalendar,
  startGoogleCalendarConnect,
  type GoogleCalendarOverview,
} from "@/lib/google-calendar.functions";
import {
  EVENTS_WINDOW_DAYS,
  LC_CALENDAR_NAME,
  classOccurrences,
  dayHeading,
  googleItems,
  itemTimeLabel,
  mergeComingUp,
  type ComingUpItem,
} from "@/lib/google-calendar";
import type { ScheduledClass } from "@/lib/next-lecture";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { friendlyError } from "@/lib/utils";

/** Messages for `?gcal=<outcome>` set by /api/google/calendar/callback. */
const OUTCOME: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Google Calendar connected" },
  denied: {
    ok: false,
    text: "Google Calendar wasn't connected: access was cancelled or denied. Nothing was saved.",
  },
  scopes: {
    ok: false,
    text: "Google Calendar wasn't connected: please allow both calendar permissions on Google's screen. Nothing was saved.",
  },
  expired: {
    ok: false,
    text: "That Google sign-in link expired or was already used. Please try connecting again.",
  },
  error: { ok: false, text: "Couldn't connect Google Calendar. Please try again." },
  unavailable: { ok: false, text: "Google Calendar isn't set up on this server yet." },
};

/** The current time, updated every 30 seconds (null until mounted, to keep SSR stable). */
function useMinuteNow(): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const INITIAL_ITEMS = 8;

/**
 * Home page "Coming up": the student's class meetings and Google Calendar events for the next
 * 14 days in time order, plus Connect / Refresh / Disconnect / Reconnect for Google Calendar
 * (REQ-2026-11-30-google-calendar-two-way-sync).
 */
export function GoogleCalendarCard({
  classes,
}: {
  classes: { id: string; subject: string; code: string }[];
}) {
  const queryClient = useQueryClient();
  const now = useMinuteNow();
  const { data: saved } = useMySections();
  const [connecting, setConnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [deleteCalendar, setDeleteCalendar] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const { data, isPending } = useQuery({
    queryKey: GOOGLE_CALENDAR_KEY,
    // "auto": the server refreshes Google events when they're older than ~5 minutes.
    queryFn: () => getGoogleCalendar({ data: { refresh: "auto" } }),
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
    retry: 1,
  });

  // Coming back from Google's consent screen: say how it went, then tidy the address bar.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get("gcal");
    if (outcome) {
      const o = OUTCOME[outcome] ?? OUTCOME["error"]!;
      if (o.ok) toast.success(o.text);
      else toast.error(o.text, { duration: 8000 });
      params.delete("gcal");
      const qs = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`,
      );
      void queryClient.invalidateQueries({ queryKey: GOOGLE_CALENDAR_KEY });
    }
    if (window.location.hash === "#coming-up") {
      setTimeout(
        () => document.getElementById("coming-up")?.scrollIntoView({ block: "start" }),
        300,
      );
    }
  }, [queryClient]);

  const scheduled = useMemo<ScheduledClass[]>(() => {
    if (!saved) return [];
    return classes.flatMap((c) => {
      const s = saved.get(c.id);
      return s
        ? [
            {
              classId: c.id,
              name: c.subject,
              code: c.code,
              meetings: s.meetings,
              startDate: s.startDate,
              endDate: s.endDate,
            },
          ]
        : [];
    });
  }, [saved, classes]);

  const items = useMemo<ComingUpItem[]>(() => {
    if (!now) return [];
    return mergeComingUp(classOccurrences(scheduled, now), googleItems(data?.events ?? [], now));
  }, [scheduled, data?.events, now]);

  const status = data?.status;
  const configured = status?.configured ?? false;
  const connected = !!status?.connected;
  const needsReconnect = connected && status?.status !== "connected";

  async function connect() {
    setConnecting(true);
    try {
      const { url } = await startGoogleCalendarConnect();
      window.location.assign(url);
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't start connecting Google Calendar"));
      setConnecting(false);
    }
  }

  async function refresh() {
    setRefreshing(true);
    try {
      const r: GoogleCalendarOverview = await getGoogleCalendar({ data: { refresh: "force" } });
      queryClient.setQueryData(GOOGLE_CALENDAR_KEY, r);
      if (r.refreshError) toast.error(r.refreshError);
      else toast.success("Google Calendar refreshed");
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't refresh Google Calendar"));
    } finally {
      setRefreshing(false);
    }
  }

  async function disconnect() {
    setDisconnecting(true);
    try {
      const r = await disconnectGoogleCalendar({ data: { deleteCalendar } });
      toast.success(
        deleteCalendar && r.calendarDeleted
          ? `Google Calendar disconnected and "${LC_CALENDAR_NAME}" deleted`
          : "Google Calendar disconnected",
      );
      setDisconnectOpen(false);
      setDeleteCalendar(false);
      await queryClient.invalidateQueries({ queryKey: GOOGLE_CALENDAR_KEY });
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't disconnect Google Calendar"));
    } finally {
      setDisconnecting(false);
    }
  }

  const accent = "var(--home-accent)";
  const fill = "var(--uni-primary, #57068c)";
  const shown = showAll ? items : items.slice(0, INITIAL_ITEMS);
  // Day headings between groups.
  const rows: ({ heading: string } | { item: ComingUpItem })[] = [];
  let lastHeading = "";
  for (const item of shown) {
    const h = now ? dayHeading(item.start, now) : "";
    if (h !== lastHeading) {
      rows.push({ heading: h });
      lastHeading = h;
    }
    rows.push({ item });
  }

  const linkBtn =
    "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-home-label underline-offset-4 transition hover:text-home-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60";

  return (
    <section
      id="coming-up"
      className="mt-10 scroll-mt-6 rounded-2xl border border-home-line bg-home-block p-5 sm:p-6"
      aria-labelledby="coming-up-title"
      data-testid="coming-up-card"
      data-gcal-state={
        !configured
          ? "unavailable"
          : !connected
            ? "disconnected"
            : needsReconnect
              ? "reconnect"
              : "connected"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2
          id="coming-up-title"
          className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-home-label"
        >
          <CalendarDays className="h-4 w-4" style={{ color: accent }} aria-hidden="true" />
          Coming up
        </h2>
        {connected && (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={refreshing}
              className={linkBtn}
              style={{ outlineColor: accent }}
              data-testid="gcal-refresh"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <button
              type="button"
              onClick={() => setDisconnectOpen(true)}
              className={linkBtn}
              style={{ outlineColor: accent }}
              data-testid="gcal-disconnect"
            >
              Disconnect
            </button>
          </div>
        )}
      </div>

      {/* Google Calendar connection */}
      {configured && !connected && (
        <div
          className="mt-3 flex flex-col gap-3 rounded-xl bg-home-icon-bg/60 p-4 sm:flex-row sm:items-center sm:justify-between"
          data-testid="gcal-invite"
        >
          <p className="text-sm text-home-body">
            Connect Google Calendar to see your meetings here and add your classes to a "
            {LC_CALENDAR_NAME}" calendar in Google.
          </p>
          <button
            type="button"
            onClick={() => void connect()}
            disabled={connecting}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70"
            style={{ backgroundColor: fill, outlineColor: accent }}
            data-testid="gcal-connect"
          >
            {connecting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Connect Google Calendar
          </button>
        </div>
      )}

      {connected && !needsReconnect && (
        <p className="mt-2 text-sm text-home-muted" data-testid="gcal-connected">
          Google Calendar connected
          {status?.email ? (
            <>
              {" · "}
              <span className="break-all font-medium text-home-text" data-testid="gcal-email">
                {status.email}
              </span>
            </>
          ) : null}
        </p>
      )}

      {connected && !needsReconnect && (status?.pendingClassSyncs ?? 0) > 0 && (
        <p
          className="mt-2 flex flex-wrap items-center gap-x-1.5 text-sm text-home-ink"
          role="status"
          data-testid="gcal-pending-note"
          data-pending={status?.pendingClassSyncs}
        >
          <AlertTriangle
            className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          />
          <span>Some classes couldn't sync to Google</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={refreshing}
            className="font-semibold underline underline-offset-4 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
            style={{ color: accent, outlineColor: accent }}
            data-testid="gcal-pending-retry"
          >
            {refreshing ? "Retrying…" : "Retry"}
          </button>
        </p>
      )}

      {needsReconnect && (
        <div
          className="mt-3 flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
          role="alert"
          data-testid="gcal-reconnect-banner"
        >
          <p
            className="flex items-start gap-2 text-sm text-home-ink"
            data-testid="gcal-reconnect-message"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <span>
              {status?.message ??
                "Google Calendar needs to be reconnected. Your classes and notes still work."}
            </span>
          </p>
          <button
            type="button"
            onClick={() => void connect()}
            disabled={connecting}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70"
            style={{ backgroundColor: fill, outlineColor: accent }}
            data-testid="gcal-reconnect"
          >
            {connecting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Reconnect Google Calendar
          </button>
        </div>
      )}

      {/* The merged list */}
      {!now || (isPending && !data && !scheduled.length) ? (
        <p className="mt-4 text-sm text-home-muted" aria-busy="true">
          Loading what's coming up…
        </p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-home-body" data-testid="coming-up-empty">
          Nothing coming up in the next {EVENTS_WINDOW_DAYS} days.
          {!scheduled.length && " Set your class times to see your lectures here."}
        </p>
      ) : (
        <ul className="mt-4 space-y-1" data-testid="coming-up-list">
          {rows.map((r, i) =>
            "heading" in r ? (
              <li
                key={`h-${r.heading}-${i}`}
                className={`text-xs font-semibold text-home-label ${i > 0 ? "pt-3" : ""}`}
                data-testid="coming-up-day"
              >
                {r.heading}
              </li>
            ) : (
              <ComingUpRow key={r.item.key} item={r.item} accent={accent} />
            ),
          )}
        </ul>
      )}
      {items.length > INITIAL_ITEMS && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className={`${linkBtn} mt-3 px-0`}
          style={{ outlineColor: accent }}
          data-testid="coming-up-show-all"
        >
          {showAll ? "Show less" : `Show all ${items.length}`}
        </button>
      )}

      <AlertDialog
        open={disconnectOpen}
        onOpenChange={(o) => !disconnecting && setDisconnectOpen(o)}
      >
        <AlertDialogContent data-testid="gcal-disconnect-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Google Calendar?</AlertDialogTitle>
            <AlertDialogDescription>
              LectureLoop will stop syncing, remove its access to your Google account and delete the
              Google events it copied. Your classes and notes stay as they are.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
            <Checkbox
              checked={deleteCalendar}
              onCheckedChange={(v) => setDeleteCalendar(v === true)}
              data-testid="gcal-delete-calendar"
              className="mt-0.5"
            />
            <span>Also delete the "{LC_CALENDAR_NAME}" calendar from my Google account</span>
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={disconnecting} data-testid="gcal-disconnect-cancel">
              Cancel
            </AlertDialogCancel>
            <button
              type="button"
              onClick={() => void disconnect()}
              disabled={disconnecting}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-destructive px-4 text-sm font-medium text-destructive-foreground transition hover:bg-destructive/90 disabled:opacity-70"
              data-testid="gcal-disconnect-confirm"
            >
              {disconnecting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Disconnect
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function ComingUpRow({ item, accent }: { item: ComingUpItem; accent: string }) {
  const time = itemTimeLabel(item);
  const body = (
    <>
      <span
        className="w-[6.75rem] shrink-0 pt-px text-xs font-medium tabular-nums text-home-muted sm:w-32 sm:text-sm"
        data-testid="coming-up-time"
      >
        {time}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className="block break-words text-sm font-semibold text-home-ink"
          data-testid="coming-up-title"
        >
          {item.title}
        </span>
        {(item.code || item.location) && (
          <span className="block truncate text-xs text-home-muted">
            {item.kind === "class" ? item.code : item.location}
          </span>
        )}
      </span>
      {item.kind === "google" ? (
        <span
          className="shrink-0 rounded-full border border-home-chip-line px-2 py-0.5 text-[0.7rem] font-semibold text-home-text"
          data-testid="coming-up-google-badge"
        >
          Google
        </span>
      ) : (
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-[0.7rem] font-semibold"
          style={{ color: accent, backgroundColor: "var(--color-home-icon-bg)" }}
        >
          Class
        </span>
      )}
    </>
  );
  const row =
    "flex items-start gap-3 rounded-lg px-2 py-2 -mx-2 transition hover:bg-home-icon-bg/60 focus-visible:outline-2 focus-visible:outline-offset-2";
  return (
    <li
      data-testid="coming-up-item"
      data-kind={item.kind}
      data-all-day={item.allDay ? "true" : "false"}
    >
      {item.kind === "class" && item.classId ? (
        <Link
          to="/class/$classId"
          params={{ classId: item.classId }}
          className={row}
          style={{ outlineColor: accent }}
          aria-label={`${item.title}, ${time}. Open class`}
        >
          {body}
        </Link>
      ) : item.htmlLink ? (
        <a
          href={item.htmlLink}
          target="_blank"
          rel="noopener noreferrer"
          className={row}
          style={{ outlineColor: accent }}
          aria-label={`${item.title}, ${time}. Open in Google Calendar (new tab)`}
        >
          {body}
          <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 text-home-muted" aria-hidden="true" />
        </a>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  );
}

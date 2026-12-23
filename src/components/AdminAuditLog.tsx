import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { History, KeyRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRoles } from "@/hooks/useRoles";
import { getAuditLog, getSignInAttempts } from "@/lib/admin.functions";

const ACTION_LABELS: Record<string, string> = {
  "account.password_reset": "Reset password",
  "account.delete": "Deleted account",
  "role.grant": "Granted role",
  "role.revoke": "Removed role",
  "role.change": "Changed role",
  "class.update": "Edited class",
  "class.delete": "Deleted class",
  "classes.delete": "Deleted classes",
  "classes.import": "Imported classes",
  "classes.trash": "Deleted class (restorable)",
  "classes.restore": "Restored class",
  "classes.purge": "Permanently deleted class",
  "registration.domain.add": "Allowed domain",
  "registration.domain.remove": "Removed domain",
  "registration.email.add": "Allowed email",
  "registration.email.remove": "Removed allowed email",
  "calendar.event.create": "Added calendar event",
  "calendar.event.update": "Edited calendar event",
  "calendar.event.delete": "Deleted calendar event",
  "plan.set_pro": "Set plan to Pro",
  "plan.set_pro_plus": "Set plan to Pro Plus",
  "plan.set_free": "Set plan to Free",
  "plan.pro_approve": "Approved Pro request",
  "plan.pro_decline": "Declined Pro request",
  "plan.pro_plus_approve": "Approved Pro Plus request",
  "plan.pro_plus_decline": "Declined Pro Plus request",
  "announcements.insert": "Published update",
  "announcements.update": "Changed update",
  "announcements.delete": "Deleted update",
  "contact_messages.update": "Updated message",
  "contact_messages.delete": "Deleted message",
  "audit.purge": "Purged old log entries",
};

const SENSITIVE = new Set([
  "account.password_reset",
  "account.delete",
  "role.grant",
  "role.revoke",
  "role.change",
  "classes.purge",
]);

const REASON_LABELS: Record<string, string> = {
  password_ok: "Password correct",
  totp_ok: "Code correct (signed in)",
  bad_password: "Wrong password",
  bad_code: "Wrong code",
  locked: "Refused: locked out",
};

type Filters = { actor: string; action: string; from: string; to: string };
const EMPTY: Filters = { actor: "", action: "", from: "", to: "" };

/** "3f9a2c…" with the full hash on hover. */
function Hash({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return (
    <code className="font-mono text-xs" title={value}>
      {value.slice(0, 10)}…
    </code>
  );
}

function compact(f: Filters) {
  return Object.fromEntries(
    Object.entries(f).filter(([, v]) => v.trim() !== ""),
  ) as Partial<Filters>;
}

/** Read-only record of admin actions (written by the server and database triggers). */
export function AdminAuditLog() {
  const { isSuperAdmin } = useRoles();
  const fetchLog = useServerFn(getAuditLog);
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [openId, setOpenId] = useState<string | null>(null);

  const { data: entries, isPending } = useQuery({
    queryKey: ["admin-audit-log", filters],
    queryFn: () => fetchLog({ data: compact(filters) }),
  });

  return (
    <>
      <section className="surface-paper rounded-[1.25rem] p-6" aria-labelledby="audit-heading">
        <h2 id="audit-heading" className="flex items-center gap-2 text-2xl">
          <History className="h-5 w-5 text-primary" aria-hidden="true" /> Admin activity
        </h2>
        <p className="text-sm text-muted-foreground">
          Every admin action and every role change, including ones made directly in the database, is
          recorded here. Entries can't be edited or deleted.
        </p>

        <form
          className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1.4fr_1fr_1fr_auto]"
          data-testid="audit-filters"
          onSubmit={(e) => {
            e.preventDefault();
            setFilters(draft);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="audit-actor">Actor</Label>
            <Input
              id="audit-actor"
              placeholder="Email contains…"
              value={draft.actor}
              onChange={(e) => setDraft({ ...draft, actor: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="audit-action">Action</Label>
            <select
              id="audit-action"
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              value={draft.action}
              onChange={(e) => setDraft({ ...draft, action: e.target.value })}
            >
              <option value="">All actions</option>
              {Object.entries(ACTION_LABELS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="audit-from">From</Label>
            <Input
              id="audit-from"
              type="date"
              value={draft.from}
              onChange={(e) => setDraft({ ...draft, from: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="audit-to">To</Label>
            <Input
              id="audit-to"
              type="date"
              value={draft.to}
              onChange={(e) => setDraft({ ...draft, to: e.target.value })}
            />
          </div>
          <div className="flex items-end gap-2">
            <Button type="submit" className="rounded-full font-semibold" data-testid="audit-apply">
              Apply
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="rounded-full"
              onClick={() => {
                setDraft(EMPTY);
                setFilters(EMPTY);
              }}
            >
              Clear
            </Button>
          </div>
        </form>

        <div className="mt-5 overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[860px] text-left text-sm" data-testid="audit-log">
            <thead className="bg-muted/60 text-xs uppercase tracking-widest text-muted-foreground">
              <tr>
                <th className="p-3">Time</th>
                <th className="p-3">Actor</th>
                <th className="p-3">Action</th>
                <th className="p-3">Target</th>
                <th className="p-3">AAL</th>
                <th className="p-3">IP hash</th>
              </tr>
            </thead>
            <tbody>
              {isPending && (
                <tr>
                  <td colSpan={6} className="p-4 text-muted-foreground">
                    Loading…
                  </td>
                </tr>
              )}
              {!isPending && !entries?.length && (
                <tr>
                  <td colSpan={6} className="p-4 text-muted-foreground" data-testid="audit-empty">
                    No admin actions match these filters.
                  </td>
                </tr>
              )}
              {entries?.map((e) => {
                const open = openId === e.id;
                const hasDetails = e.details && Object.keys(e.details as object).length > 0;
                return (
                  <tr
                    key={e.id}
                    className="border-t border-border align-top"
                    data-testid="audit-row"
                    data-action={e.action}
                  >
                    <td className="whitespace-nowrap p-3 text-xs text-muted-foreground">
                      {new Date(e.created_at).toLocaleString()}
                    </td>
                    <td className="p-3">{e.actor_email ?? "unknown"}</td>
                    <td className="p-3">
                      <Badge
                        variant={SENSITIVE.has(e.action) ? "default" : "secondary"}
                        className="rounded-full"
                      >
                        {ACTION_LABELS[e.action] ?? e.action}
                      </Badge>
                    </td>
                    <td className="max-w-[18rem] p-3">
                      <button
                        type="button"
                        className="block max-w-full truncate text-left font-medium disabled:cursor-default"
                        disabled={!hasDetails}
                        onClick={() => setOpenId(open ? null : e.id)}
                        aria-expanded={hasDetails ? open : undefined}
                      >
                        {e.target ?? "—"}
                      </button>
                      {open && (
                        <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">
                          {JSON.stringify(e.details, null, 2)}
                        </pre>
                      )}
                    </td>
                    <td className="p-3">
                      {e.aal ? (
                        <Badge variant="outline" className="rounded-full uppercase">
                          {e.aal}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="p-3">
                      <Hash value={e.ip_hash} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {isSuperAdmin && <SignInAttempts />}
    </>
  );
}

type Outcome = "all" | "success" | "failure" | "locked";

/** Super admins only: every admin sign-in and code attempt (the server refuses others too). */
function SignInAttempts() {
  const fetchAttempts = useServerFn(getSignInAttempts);
  const [outcome, setOutcome] = useState<Outcome>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data: rows, isPending } = useQuery({
    queryKey: ["admin-sign-in-attempts", outcome, from, to],
    queryFn: () =>
      fetchAttempts({ data: { outcome, ...(from ? { from } : {}), ...(to ? { to } : {}) } }),
  });

  return (
    <section
      className="surface-paper mt-8 rounded-[1.25rem] p-6"
      aria-labelledby="attempts-heading"
      data-testid="sign-in-attempts"
    >
      <h2 id="attempts-heading" className="flex items-center gap-2 text-2xl">
        <KeyRound className="h-5 w-5 text-primary" aria-hidden="true" /> Admin sign-in attempts
      </h2>
      <p className="text-sm text-muted-foreground">
        Every password and code attempt on the admin sign-in. Emails and IP addresses are stored as
        hashes; current admins' emails are shown when they match. Super admins only.
      </p>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="attempts-outcome">Outcome</Label>
          <select
            id="attempts-outcome"
            className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as Outcome)}
          >
            <option value="all">All</option>
            <option value="success">Successful</option>
            <option value="failure">Failed</option>
            <option value="locked">Refused (locked out)</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="attempts-from">From</Label>
          <Input
            id="attempts-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="attempts-to">To</Label>
          <Input id="attempts-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      <div className="mt-5 overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-muted/60 text-xs uppercase tracking-widest text-muted-foreground">
            <tr>
              <th className="p-3">Time</th>
              <th className="p-3">Account</th>
              <th className="p-3">Result</th>
              <th className="p-3">IP hash</th>
              <th className="p-3">Browser</th>
            </tr>
          </thead>
          <tbody>
            {isPending && (
              <tr>
                <td colSpan={5} className="p-4 text-muted-foreground">
                  Loading…
                </td>
              </tr>
            )}
            {!isPending && !rows?.length && (
              <tr>
                <td colSpan={5} className="p-4 text-muted-foreground">
                  No sign-in attempts match.
                </td>
              </tr>
            )}
            {rows?.map((r) => (
              <tr key={r.id} className="border-t border-border" data-testid="attempt-row">
                <td className="whitespace-nowrap p-3 text-xs text-muted-foreground">
                  {new Date(r.created_at).toLocaleString()}
                </td>
                <td className="p-3">{r.admin_email ?? <Hash value={r.email_hash} />}</td>
                <td className="p-3">
                  <Badge variant={r.success ? "secondary" : "destructive"} className="rounded-full">
                    {REASON_LABELS[r.reason] ?? r.reason}
                  </Badge>
                </td>
                <td className="p-3">
                  <Hash value={r.ip_hash} />
                </td>
                <td
                  className="max-w-[16rem] truncate p-3 text-xs text-muted-foreground"
                  title={r.user_agent ?? ""}
                >
                  {r.user_agent ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

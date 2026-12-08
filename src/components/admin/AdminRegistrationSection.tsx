import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { getRegistrationSettings, updateRegistrationSettings } from "@/lib/admin.functions";
import { useRoles } from "@/hooks/useRoles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Trash2 } from "lucide-react";
import { adminErrorToast, useStepUp } from "@/components/admin/AdminStepUp";

/** Admin portal: allowed email domains and individual emails for sign-up. */
export function AdminRegistrationSection() {
  const { isSuperAdmin } = useRoles();
  const [newAllowedEmail, setNewAllowedEmail] = useState("");
  const [newDomain, setNewDomain] = useState("");
  const queryClient = useQueryClient();
  const fetchRegistration = useServerFn(getRegistrationSettings);
  const changeRegistration = useServerFn(updateRegistrationSettings);
  const stepUp = useStepUp();

  const { data: registration } = useQuery({
    queryKey: ["admin-registration"],
    queryFn: () => fetchRegistration({ data: undefined as never }),
  });

  const registrationMutation = useMutation({
    mutationFn: (
      vars:
        | { kind: "domain"; action: "add" | "remove"; value: string }
        | { kind: "email"; action: "add" | "remove"; value: string; note?: string },
    ) => stepUp(() => changeRegistration({ data: vars })),
    onSuccess: (_r, vars) => {
      toast.success(vars.action === "add" ? "Added" : "Removed");
      if (vars.kind === "email") setNewAllowedEmail("");
      else setNewDomain("");
      queryClient.invalidateQueries({ queryKey: ["admin-registration"] });
    },
    onError: (e: Error) => adminErrorToast(e, "That didn't work. Please try again."),
  });

  return (
    <section className="surface-paper rounded-xl p-6" aria-labelledby="signup-heading">
      <h2 id="signup-heading" className="text-2xl">
        Who can sign up
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        LectureLoop is NYU-only. New accounts must use one of these email domains, or be on the
        allowlist (for example admins with a non-NYU address). Existing accounts are not affected.
        {!isSuperAdmin && " Only the super admin can change these settings."}
      </p>
      <div className="mt-5 grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="text-lg">Allowed email domains</h3>
          <ul className="mt-2 space-y-1.5">
            {registration?.domains.map((d) => (
              <li
                key={d.domain}
                className="flex items-center justify-between rounded-md border border-border px-3 py-1.5 text-sm"
              >
                <span>@{d.domain}</span>
                {isSuperAdmin && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-destructive hover:text-destructive"
                    aria-label={`Remove @${d.domain}`}
                    onClick={() =>
                      registrationMutation.mutate({
                        kind: "domain",
                        action: "remove",
                        value: d.domain,
                      })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {isSuperAdmin && (
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (newDomain.trim())
                  registrationMutation.mutate({
                    kind: "domain",
                    action: "add",
                    value: newDomain.trim().replace(/^@/, ""),
                  });
              }}
            >
              <Input
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                placeholder="e.g. law.nyu.edu"
                aria-label="New allowed domain"
                className="h-9"
              />
              <Button type="submit" size="sm" disabled={registrationMutation.isPending}>
                Add
              </Button>
            </form>
          )}
        </div>
        <div>
          <h3 className="text-lg">Allowed individual emails</h3>
          <ul className="mt-2 space-y-1.5">
            {registration?.emails.length === 0 && (
              <li className="text-sm text-muted-foreground">None.</li>
            )}
            {registration?.emails.map((a) => (
              <li
                key={a.email}
                className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-1.5 text-sm"
              >
                <span className="min-w-0 truncate">
                  {a.email}
                  {a.note && <span className="text-muted-foreground"> · {a.note}</span>}
                </span>
                {isSuperAdmin && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-destructive hover:text-destructive"
                    aria-label={`Remove ${a.email}`}
                    onClick={() =>
                      registrationMutation.mutate({
                        kind: "email",
                        action: "remove",
                        value: a.email,
                      })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {isSuperAdmin && (
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (newAllowedEmail.trim())
                  registrationMutation.mutate({
                    kind: "email",
                    action: "add",
                    value: newAllowedEmail.trim(),
                  });
              }}
            >
              <Input
                type="email"
                value={newAllowedEmail}
                onChange={(e) => setNewAllowedEmail(e.target.value)}
                placeholder="name@example.com"
                aria-label="New allowed email"
                className="h-9"
              />
              <Button type="submit" size="sm" disabled={registrationMutation.isPending}>
                Add
              </Button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

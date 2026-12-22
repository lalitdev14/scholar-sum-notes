import { createContext, useCallback, useContext, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TotpCodeField, useVerifyTotp } from "@/components/admin/AdminMfa";
import { adminConfirmPassword } from "@/lib/admin-auth.functions";
import {
  decodeJwtClaims,
  isStepUpError,
  isStepUpFreshFor,
  type StepUpMethod,
} from "@/lib/admin-security";
import { friendlyError } from "@/lib/utils";

/** Thrown when the admin closes the code prompt; callers skip their error toast for it. */
export class StepUpCancelled extends Error {
  constructor() {
    super("Cancelled");
    this.name = "StepUpCancelled";
  }
}

type StepUp = <T>(action: () => Promise<T>) => Promise<T>;

const StepUpContext = createContext<StepUp | null>(null);

/**
 * Runs a sensitive admin action, first asking the admin to confirm it if the last
 * confirmation is more than 10 minutes old: a fresh 6-digit code with two-factor on, the
 * password with it off. The server enforces the same rule; if it still refuses (clock skew,
 * or the confirmation aged while the dialog was open) the prompt opens and the action retries.
 */
export function useStepUp(): StepUp {
  const ctx = useContext(StepUpContext);
  if (!ctx) throw new Error("useStepUp must be used inside AdminStepUpProvider");
  return ctx;
}

async function confirmationIsFresh(method: StepUpMethod): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return isStepUpFreshFor(decodeJwtClaims(data.session?.access_token), Date.now(), method);
}

/** Checks the password on the server (counted by the sign-in throttle) and stores the new session. */
function useConfirmPassword() {
  const confirm = useServerFn(adminConfirmPassword);
  return async (password: string): Promise<string | null> => {
    if (!password) return "Enter your password.";
    const res = await confirm({ data: { password } });
    if (!res.ok) return res.message;
    const { error } = await supabase.auth.setSession(res.session);
    return error ? error.message : null;
  };
}

/**
 * `method` comes from the server (getAdminPortalAccess): "totp" with two-factor on,
 * "password" with it off.
 */
export function AdminStepUpProvider({
  children,
  method = "totp",
}: {
  children: React.ReactNode;
  method?: StepUpMethod;
}) {
  const verify = useVerifyTotp();
  const confirmPassword = useConfirmPassword();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<{ resolve: () => void; reject: (e: Error) => void } | null>(null);

  const ask = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        pending.current = { resolve, reject };
        setCode("");
        setPassword("");
        setError(null);
        setOpen(true);
      }),
    [],
  );

  const stepUp = useCallback<StepUp>(
    async (action) => {
      if (!(await confirmationIsFresh(method))) await ask();
      try {
        return await action();
      } catch (e) {
        if (!isStepUpError(e)) throw e;
        await ask();
        return action();
      }
    },
    [ask, method],
  );

  function close() {
    setOpen(false);
    pending.current?.reject(new StepUpCancelled());
    pending.current = null;
  }

  async function submit(value = code) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const message = await (method === "password" ? confirmPassword(password) : verify(value)).catch(
      (e: Error) => e.message,
    );
    setBusy(false);
    if (message) {
      setError(message);
      setCode("");
      setPassword("");
      return;
    }
    setOpen(false);
    pending.current?.resolve();
    pending.current = null;
  }

  return (
    <StepUpContext.Provider value={stepUp}>
      {children}
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="rounded-[1.25rem] sm:max-w-sm" data-testid="admin-stepup">
          <DialogHeader>
            <span className="grid h-10 w-10 place-items-center rounded-full bg-bold-violet/10 text-bold-violet-text">
              {method === "password" ? (
                <KeyRound className="h-5 w-5" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <DialogTitle className="text-xl">
              {method === "password" ? "Confirm your password" : "Confirm it's you"}
            </DialogTitle>
            <DialogDescription>
              {method === "password"
                ? "This change needs your password again. Enter the password for your admin account."
                : "This change needs a fresh code. Enter the 6-digit code from your authenticator app."}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="space-y-3"
          >
            {method === "password" ? (
              <div className="space-y-2">
                <Label htmlFor="admin-stepup-password">Password</Label>
                <Input
                  id="admin-stepup-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  disabled={busy}
                  autoFocus
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? "admin-stepup-error" : undefined}
                  className="h-11 rounded-xl bg-bold-input"
                  data-testid="admin-stepup-password"
                />
              </div>
            ) : (
              <TotpCodeField
                id="admin-stepup-code"
                value={code}
                onChange={(v) => {
                  setCode(v);
                  setError(null);
                }}
                onComplete={(v) => void submit(v)}
                disabled={busy}
                invalid={Boolean(error)}
                describedBy={error ? "admin-stepup-error" : undefined}
              />
            )}
            {error && (
              <p
                id="admin-stepup-error"
                role="alert"
                className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                data-testid="admin-stepup-error"
              >
                {error}
              </p>
            )}
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" className="rounded-full" onClick={close}>
                Cancel
              </Button>
              <Button
                type="submit"
                className="rounded-full font-semibold"
                disabled={busy || (method === "password" ? !password : code.length < 6)}
                data-testid="admin-stepup-submit"
              >
                {busy ? "Checking…" : "Confirm"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </StepUpContext.Provider>
  );
}

/** Error toast for admin actions; stays quiet when the admin closed the confirmation prompt. */
export function adminErrorToast(err: unknown, fallback: string) {
  if (err instanceof StepUpCancelled) return;
  toast.error(friendlyError(err, fallback));
}

import { useState } from "react";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmailSentNotice } from "@/components/EmailSentNotice";
import { ThemeToggle } from "@/components/ThemeToggle";
import { friendlyAuthError, isWrongCredentials } from "@/lib/auth-errors";

/** Admin portal frame for screens without the admin shell (sign-in, no access). */
export function AdminBareFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-muted/40 text-foreground">
      <header className="border-b border-border bg-background pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex w-full max-w-[100rem] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-10 xl:px-16">
          <AdminWordmark />
          <ThemeToggle className="text-muted-foreground hover:bg-muted hover:text-foreground" />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}

/** "LectureLoop Admin" mark used in every admin header. */
export function AdminWordmark() {
  return (
    <span className="flex min-w-0 items-center gap-2" data-testid="admin-wordmark">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="truncate font-display text-lg font-bold tracking-tight">
        LectureLoop <span className="text-primary">Admin</span>
      </span>
    </span>
  );
}

/**
 * Sign-in for the admin portal: email + password and "Forgot password?" only (no sign-up,
 * no Google). Uses the same Supabase sign-in and error messages as the student /auth page;
 * the portal checks the role once the session exists.
 */
export function AdminSignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
    } catch (err) {
      const message = friendlyAuthError(
        err instanceof Error ? err.message : "Something went wrong",
      );
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function sendReset() {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin + "/reset-password",
    });
    if (error) throw error;
  }

  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await sendReset();
      // Same answer whether or not the account exists, so emails can't be probed.
      setResetSent(true);
    } catch (err) {
      toast.error(friendlyAuthError(err instanceof Error ? err.message : "Something went wrong"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AdminBareFrame>
      <div
        className="rounded-2xl border border-border bg-card p-7 text-card-foreground shadow-sm sm:p-9"
        data-testid="admin-signin"
      >
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
          LectureLoop Admin
        </h1>
        {resetting ? (
          resetSent ? (
            <div className="mt-4">
              <EmailSentNotice
                email={email}
                what="a link to reset your password"
                onResend={sendReset}
              />
              <Button
                type="button"
                variant="link"
                className="mt-2 h-auto w-full p-0 text-sm"
                onClick={() => {
                  setResetting(false);
                  setResetSent(false);
                }}
              >
                Back to admin sign in
              </Button>
            </div>
          ) : (
            <form onSubmit={handleReset} className="mt-6 space-y-4">
              <p className="text-sm text-muted-foreground">
                Enter your admin email and we'll send you a link to choose a new password.
              </p>
              <div className="space-y-2">
                <Label htmlFor="admin-reset-email">Email</Label>
                <Input
                  id="admin-reset-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11"
                  required
                />
              </div>
              <Button type="submit" className="h-11 w-full" disabled={loading}>
                {loading ? "Sending…" : "Send reset link"}
              </Button>
              <Button
                type="button"
                variant="link"
                className="h-auto w-full p-0 text-sm"
                onClick={() => setResetting(false)}
              >
                Back to admin sign in
              </Button>
            </form>
          )
        ) : (
          <>
            <p className="mt-1 text-sm text-muted-foreground">
              Sign in with your administrator account.
            </p>
            <form
              onSubmit={handleSubmit}
              className="mt-6 space-y-4"
              data-testid="admin-signin-form"
            >
              <div className="space-y-2">
                <Label htmlFor="admin-email">Email</Label>
                <Input
                  id="admin-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(null);
                  }}
                  className="h-11"
                  required
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="admin-password">Password</Label>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline max-sm:-my-3 max-sm:inline-flex max-sm:min-h-10 max-sm:items-center max-sm:text-sm"
                    onClick={() => setResetting(true)}
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Input
                    id="admin-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    aria-invalid={error && isWrongCredentials(error) ? true : undefined}
                    aria-describedby={error ? "admin-signin-error" : undefined}
                    className="h-11 pr-12"
                    required
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-0 top-1/2 min-h-10 min-w-10 -translate-y-1/2"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
              {error && (
                <p
                  id="admin-signin-error"
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                  data-testid="admin-signin-error"
                >
                  {error}
                </p>
              )}
              <Button type="submit" className="h-11 w-full" disabled={loading}>
                {loading ? "Signing in…" : "Sign in"}
              </Button>
            </form>
          </>
        )}
      </div>
    </AdminBareFrame>
  );
}

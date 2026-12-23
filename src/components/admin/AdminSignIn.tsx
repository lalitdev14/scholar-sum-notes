import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff, Info } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmailSentNotice } from "@/components/EmailSentNotice";
import { AdminBareFrame, AdminCard } from "@/components/admin/AdminBrand";
import { adminPasswordSignIn } from "@/lib/admin-auth.functions";
import { friendlyAuthError, isWrongCredentials } from "@/lib/auth-errors";

/**
 * Sign-in for the admin portal: email + password and "Forgot password?" only (no sign-up,
 * no Google). The password is checked on the server (adminPasswordSignIn), which counts and
 * records attempts and refuses a locked-out email. The two-factor step follows only when the
 * server says it is required (admin_security_settings.require_mfa).
 */
export function AdminSignIn({ notice }: { notice?: string | null }) {
  const signIn = useServerFn(adminPasswordSignIn);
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
      const res = await signIn({ data: { email: email.trim(), password } });
      if (!res.ok) throw new Error(res.message);
      const { error } = await supabase.auth.setSession(res.session);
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
      <AdminCard data-testid="admin-signin">
        <h1 className="text-3xl">Admin sign in</h1>
        {notice && (
          <p
            role="status"
            className="mt-4 flex items-start gap-2 rounded-xl bg-bold-hover px-3 py-2.5 text-sm text-bold-body"
            data-testid="admin-signin-notice"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-bold-violet-text" aria-hidden="true" />
            {notice}
          </p>
        )}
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
                  className="h-11 rounded-xl bg-bold-input"
                  required
                />
              </div>
              <Button
                type="submit"
                className="h-11 w-full rounded-full font-semibold"
                disabled={loading}
              >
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
                  className="h-11 rounded-xl bg-bold-input"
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
                    className="h-11 rounded-xl bg-bold-input pr-12"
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
                  className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                  data-testid="admin-signin-error"
                >
                  {error}
                </p>
              )}
              <Button
                type="submit"
                className="h-11 w-full rounded-full font-semibold"
                disabled={loading}
              >
                {loading ? "Signing in…" : "Sign in"}
              </Button>
            </form>
          </>
        )}
      </AdminCard>
    </AdminBareFrame>
  );
}

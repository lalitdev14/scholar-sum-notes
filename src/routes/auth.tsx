import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { BetaTag, BETA_LOGO_LABEL } from "@/components/BetaTag";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { ArrowLeft, Eye, EyeOff, GraduationCap } from "lucide-react";
import { EmailSentNotice } from "@/components/EmailSentNotice";
import { SiteFooter } from "@/components/SiteFooter";
import {
  INK,
  INK_PANEL,
  SOFT_GREY,
  VIOLET,
  VIOLET_TEXT,
  boldOutline,
  boldPrimary,
  grotesk,
} from "@/lib/bold-theme";
import { ThemeToggle } from "@/components/ThemeToggle";
import { replayAnimation } from "@/lib/motion";

type Field = "name" | "email" | "password";

/** A field's error: slides open under the field (the message stays while it closes). */
function FieldError({ id, error, field }: { id: string; error: FieldErr; field: Field }) {
  const open = error.open && error.field === field;
  return (
    <div className="motion-collapse !mt-0" data-open={open} data-testid={`${field}-error`}>
      <div>
        <p id={id} role={open ? "alert" : undefined} className="pt-1.5 text-xs text-destructive">
          {error.field === field ? error.message : ""}
        </p>
      </div>
    </div>
  );
}
type FieldErr = { field: Field | null; message: string; open: boolean };

export const Route = createFileRoute("/auth")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Sign in — LectureLoop" },
      {
        name: "description",
        content: "Sign in to take your class notes and get AI summaries of them.",
      },
      { property: "og:title", content: "Sign in — LectureLoop" },
      { property: "og:description", content: "Student sign in for personal AI class notes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  /** "Forgot password?": asks for the email and sends a reset link. */
  const [resetting, setResetting] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  /** After sign-up: "check your inbox" with a delayed "Send again". */
  const [signupSent, setSignupSent] = useState(false);
  /** Inline error for the sign-in / sign-up form; the field also shakes once. */
  const [fieldError, setFieldError] = useState<FieldErr>({ field: null, message: "", open: false });
  const shownInvalid = useRef(false);
  const fieldRefs = {
    name: useRef<HTMLDivElement>(null),
    email: useRef<HTMLDivElement>(null),
    password: useRef<HTMLDivElement>(null),
  };
  function showFieldError(field: Field, message: string) {
    setFieldError({ field, message, open: true });
    replayAnimation(fieldRefs[field].current, "motion-shake");
  }
  function clearFieldError(field: Field) {
    if (fieldError.open && fieldError.field === field)
      setFieldError((e) => ({ ...e, open: false }));
  }
  // A new form (sign in ↔ create account) starts without an error.
  useEffect(() => setFieldError((e) => ({ ...e, open: false })), [mode]);
  /** The browser found an invalid value on submit: show it inline instead of its bubble. */
  function handleInvalid(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (shownInvalid.current) return; // only the first invalid field of this submit
    shownInvalid.current = true;
    setTimeout(() => (shownInvalid.current = false), 0);
    const el = e.target as HTMLInputElement;
    const field = (["name", "email", "password"] as const).find((f) => f === el.id);
    if (!field) return;
    showFieldError(field, el.validationMessage || "Check this field.");
    el.focus();
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
    const oauthError = params.get("error_description");
    if (oauthError) {
      toast.error(friendlyAuthError(oauthError));
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // Signed in: start at the home page (welcome note), then on to the dashboard.
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/" });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session) navigate({ to: "/" });
    });
    return () => sub.subscription.unsubscribe();
  }, [navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "signup") {
        const { data: allowed, error: checkError } = await supabase.rpc("can_register", {
          _email: email.trim(),
        });
        if (checkError) throw checkError;
        if (!allowed) throw new Error(NYU_ONLY_MESSAGE);
        if (password.length < 8) throw new Error("Use a password with at least 8 characters.");

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: {
              full_name: fullName,
              requested_role: "student",
            },
          },
        });
        if (error) throw error;
        // Supabase answers "success" with no identities when the email already has an
        // account (and sends nothing). Say so, instead of waiting for an email that won't come.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setMode("signin");
          setPassword("");
          toast.error(
            'This email already has a LectureLoop account. Sign in, or use "Forgot password?" if you don\'t remember the password.',
            { duration: 8000 },
          );
          return;
        }
        if (!data.session) {
          setSignupSent(true);
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (err) {
      const message = friendlyAuthError(
        err instanceof Error ? err.message : "Something went wrong",
      );
      if (/invalid login credentials/i.test(message))
        showFieldError("password", "That email and password don't match.");
      else if (/password with at least 8/i.test(message)) showFieldError("password", message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin + "/reset-password",
      });
      if (error) throw error;
      // Same answer whether or not the account exists, so emails can't be probed.
      setResetSent(true);
    } catch (err) {
      toast.error(friendlyAuthError(err instanceof Error ? err.message : "Something went wrong"));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    // Uses the Supabase project's Google provider (Supabase > Authentication > Providers).
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      // Return to /auth so a refused (non-NYU) Google account sees the reason.
      options: { redirectTo: window.location.origin + "/auth" },
    });
    if (error) {
      toast.error("Google sign-in failed. Try again.");
    }
  }

  return (
    <div className="flex min-h-screen flex-col" style={{ backgroundColor: SOFT_GREY, color: INK }}>
      <header
        className="pt-[env(safe-area-inset-top)] text-white"
        style={{ backgroundColor: INK_PANEL }}
      >
        <div className="mx-auto flex w-full max-w-[100rem] items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-10 xl:px-16">
          <Link
            to="/"
            className="flex items-center gap-2.5 max-sm:min-h-10"
            aria-label={BETA_LOGO_LABEL}
          >
            <GraduationCap
              className="h-5 w-5 shrink-0"
              style={{ color: "#fff" }}
              aria-hidden="true"
            />
            <span className="text-xl font-bold tracking-tight" style={grotesk}>
              LectureLoop
            </span>
            <BetaTag tone="onDark" />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle className="text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-white" />
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full max-sm:min-h-10 px-3 py-2 text-sm font-semibold text-white/80 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" /> Home
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto grid w-full max-w-[100rem] flex-1 items-center gap-12 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:px-10 xl:px-16">
        <div className="hidden min-w-0 lg:block">
          <p
            className="text-6xl font-bold leading-[0.98] tracking-[-0.035em] text-balance xl:text-7xl"
            style={grotesk}
          >
            {mode === "signup" && !resetting ? (
              <>
                Start your <span style={{ color: VIOLET_TEXT }}>notebook</span> for every class.
              </>
            ) : (
              <>
                Pick up right where you <span style={{ color: VIOLET_TEXT }}>left off</span>.
              </>
            )}
          </p>
          <ul className="mt-8 grid max-w-md gap-3 text-[0.95rem] text-bold-text">
            {[
              "Typed or handwritten notes next to the lecture slides",
              "Lecture transcripts, corrected from the audio",
              "A clear AI summary of what you wrote",
            ].map((t) => (
              <li key={t} className="flex items-start gap-3">
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: VIOLET }}
                />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="mx-auto w-full max-w-md lg:mx-0 lg:max-w-none [&_h1]:text-[2rem] [&_h1]:font-bold [&_h1]:tracking-[-0.03em] [&_h1]:text-bold-ink [&_h1]:[font-family:'Space_Grotesk',Inter,sans-serif] [&_input]:h-11 [&_input]:rounded-xl [&_input]:border-bold-input-line [&_input]:bg-bold-input [&_input:focus-visible]:border-[#6d4aff] [&_input:focus-visible]:ring-[#6d4aff]/30">
          {resetting ? (
            <div className="rounded-[1.5rem] bg-bold-block p-7 shadow-[0_30px_80px_-45px_rgba(13,13,18,0.45)] sm:p-9">
              <h1 className="text-3xl">Reset your password</h1>
              {resetSent ? (
                <div>
                  <EmailSentNotice
                    email={email}
                    what="a link to reset your password"
                    onResend={async () => {
                      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
                        redirectTo: window.location.origin + "/reset-password",
                      });
                      if (error) throw error;
                    }}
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
                    Back to sign in
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleReset} className="mt-6 space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Enter the email you signed up with and we'll send you a link to choose a new
                    password.
                  </p>
                  <div className="space-y-2">
                    <Label htmlFor="reset-email">Email</Label>
                    <Input
                      id="reset-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="netid@nyu.edu"
                      required
                    />
                  </div>
                  <Button type="submit" className={`h-11 w-full ${boldPrimary}`} disabled={loading}>
                    {loading ? "Sending…" : "Send reset link"}
                  </Button>
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto w-full p-0 text-sm"
                    onClick={() => setResetting(false)}
                  >
                    Back to sign in
                  </Button>
                </form>
              )}
            </div>
          ) : signupSent ? (
            <div className="rounded-[1.5rem] bg-bold-block p-7 shadow-[0_30px_80px_-45px_rgba(13,13,18,0.45)] sm:p-9">
              <h1 className="text-3xl">Confirm your email</h1>
              <EmailSentNotice
                email={email}
                what="a link to confirm your account"
                onResend={async () => {
                  const { error } = await supabase.auth.resend({
                    type: "signup",
                    email: email.trim(),
                  });
                  if (error) throw error;
                }}
              />
            </div>
          ) : (
            <div className="rounded-[1.5rem] bg-bold-block p-7 shadow-[0_30px_80px_-45px_rgba(13,13,18,0.45)] sm:p-9">
              <h1 className="text-3xl">{mode === "signin" ? "Welcome back" : "Join your class"}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {mode === "signin"
                  ? "Sign in to keep taking notes."
                  : "LectureLoop is for NYU students. Sign up with your NYU email."}
              </p>

              <form
                onSubmit={handleSubmit}
                onInvalidCapture={handleInvalid}
                className="mt-6 space-y-4"
                data-testid="auth-form"
              >
                {mode === "signup" && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="name">Full name</Label>
                      <div ref={fieldRefs.name}>
                        <Input
                          id="name"
                          value={fullName}
                          onChange={(e) => {
                            setFullName(e.target.value);
                            clearFieldError("name");
                          }}
                          placeholder="Ada Lovelace"
                          aria-invalid={
                            (fieldError.open && fieldError.field === "name") || undefined
                          }
                          aria-describedby="name-error"
                          required
                        />
                      </div>
                      <FieldError id="name-error" error={fieldError} field="name" />
                    </div>
                  </>
                )}

                <div className="space-y-2">
                  <Label htmlFor="email">{mode === "signup" ? "NYU email" : "Email"}</Label>
                  <div ref={fieldRefs.email}>
                    <Input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError("email");
                      }}
                      placeholder="netid@nyu.edu"
                      aria-invalid={(fieldError.open && fieldError.field === "email") || undefined}
                      aria-describedby="email-error"
                      required
                    />
                  </div>
                  <FieldError id="email-error" error={fieldError} field="email" />
                  {mode === "signup" && (
                    <p className="text-xs text-muted-foreground">
                      Use your @nyu.edu or @stern.nyu.edu address. We'll send a confirmation link.
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    {mode === "signin" && (
                      <button
                        type="button"
                        className="text-xs text-muted-foreground max-sm:-my-3 max-sm:inline-flex max-sm:min-h-10 max-sm:items-center max-sm:text-sm underline-offset-4 hover:text-foreground hover:underline"
                        onClick={() => setResetting(true)}
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative" ref={fieldRefs.password}>
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearFieldError("password");
                      }}
                      aria-invalid={
                        (fieldError.open && fieldError.field === "password") || undefined
                      }
                      aria-describedby="password-error"
                      minLength={mode === "signup" ? 8 : undefined}
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      className="pr-12"
                      required
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-0 top-1/2 min-h-10 min-w-10 -translate-y-1/2"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((visible) => !visible)}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </div>
                  <FieldError id="password-error" error={fieldError} field="password" />
                  {mode === "signup" && (
                    <p className="text-xs text-muted-foreground">
                      At least 8 characters. Avoid passwords you use on other sites.
                    </p>
                  )}
                </div>
                <Button type="submit" className={`h-11 w-full ${boldPrimary}`} disabled={loading}>
                  {loading ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
                </Button>
                {mode === "signup" && (
                  <p className="text-center text-xs text-muted-foreground">
                    By creating an account you agree to the{" "}
                    <Link to="/terms" className="underline">
                      Terms of Use
                    </Link>{" "}
                    and{" "}
                    <Link to="/privacy" className="underline">
                      Privacy Policy
                    </Link>
                    .
                  </p>
                )}
              </form>

              <div className="my-6 flex items-center gap-3 text-xs uppercase tracking-widest text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                or
                <span className="h-px flex-1 bg-border" />
              </div>

              <Button
                variant="outline"
                className={`h-11 w-full ${boldOutline}`}
                onClick={handleGoogle}
              >
                <svg aria-hidden="true" viewBox="0 0 48 48" className="mr-2 h-4 w-4">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.25 5.48-4.76 7.18l7.73 6C44.42 38.03 46.98 31.89 46.98 24.55Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59A14.5 14.5 0 0 1 9.75 24c0-1.6.28-3.14.78-4.59l-7.98-6.2A23.8 23.8 0 0 0 0 24c0 3.87.93 7.52 2.56 10.78l7.97-6.19Z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.92-2.13 15.9-5.8l-7.73-6C30.02 37.65 27.27 38.5 24 38.5c-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"
                  />
                </svg>
                Continue with Google
              </Button>

              <p className="mt-6 text-center text-sm text-muted-foreground">
                {mode === "signin" ? "New here?" : "Already have an account?"}{" "}
                <Button
                  type="button"
                  variant="link"
                  className="h-auto p-0 font-semibold text-bold-violet-text underline underline-offset-4"
                  onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
                >
                  {mode === "signin" ? "Create an account" : "Sign in"}
                </Button>
              </p>
            </div>
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

const NYU_ONLY_MESSAGE =
  "LectureLoop is only open to NYU students. Please use your @nyu.edu or @stern.nyu.edu email.";

/** Supabase reports the database's NYU-only check as a generic error; explain it instead. */
function friendlyAuthError(message: string): string {
  if (/database error saving new user|only open to NYU|check_violation/i.test(message))
    return NYU_ONLY_MESSAGE;
  // Supabase's email sending limit (many sign-ups or resets at once).
  if (/rate limit|over_email_send_rate_limit|too many requests/i.test(message))
    return "We're sending a lot of emails right now. Please wait a few minutes and try again.";
  if (/for security purposes, you can only request this after/i.test(message))
    return "Please wait a minute before asking for another email.";
  if (/email not confirmed/i.test(message))
    return "Please confirm your email first: open the link we sent to your NYU inbox.";
  if (/invalid login credentials/i.test(message))
    return 'That email and password don\'t match. Try again, or use "Forgot password?".';
  return message;
}

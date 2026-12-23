import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, KeyRound, LogOut, ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { AdminBareFrame, AdminCard } from "@/components/admin/AdminBrand";
import { adminVerifyTotp } from "@/lib/admin-auth.functions";
import { normalizeTotpCode } from "@/lib/admin-security";

/** Six-box code field (paste or type; digits only). */
export function TotpCodeField({
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
  id,
  describedBy,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete: (v: string) => void;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
  id: string;
  describedBy?: string | undefined;
}) {
  return (
    <InputOTP
      id={id}
      maxLength={6}
      inputMode="numeric"
      pattern="^[0-9]*$"
      autoComplete="one-time-code"
      value={value}
      onChange={onChange}
      onComplete={onComplete}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      aria-label="6-digit code"
      data-testid="totp-code"
      containerClassName="justify-center"
    >
      <InputOTPGroup className="gap-1.5 sm:gap-2">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <InputOTPSlot
            key={i}
            index={i}
            className="h-12 w-11 rounded-xl border bg-bold-input text-lg font-semibold first:rounded-xl last:rounded-xl sm:w-12"
          />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}

/** Verifies a code on the server (counted by the sign-in throttle) and stores the aal2 session. */
export function useVerifyTotp() {
  const verify = useServerFn(adminVerifyTotp);
  return async (code: string, factorId?: string): Promise<string | null> => {
    const clean = normalizeTotpCode(code);
    if (!clean) return "Enter the 6-digit code from your authenticator app.";
    const res = await verify({ data: factorId ? { code: clean, factorId } : { code: clean } });
    if (!res.ok) return res.message;
    const { error } = await supabase.auth.setSession(res.session);
    return error ? error.message : null;
  };
}

function CodeForm({
  submitLabel,
  onSubmit,
  testId,
}: {
  submitLabel: string;
  onSubmit: (code: string) => Promise<string | null>;
  testId: string;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(value = code) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const message = await onSubmit(value);
      if (message) {
        setError(message);
        setCode("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="mt-6 space-y-4"
      data-testid={testId}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label htmlFor={`${testId}-code`} className="block text-sm font-medium">
        6-digit code
      </label>
      <TotpCodeField
        id={`${testId}-code`}
        value={code}
        onChange={(v) => {
          setCode(v);
          setError(null);
        }}
        onComplete={(v) => void submit(v)}
        disabled={busy}
        invalid={Boolean(error)}
        describedBy={error ? `${testId}-error` : undefined}
      />
      {error && (
        <p
          id={`${testId}-error`}
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          data-testid="totp-error"
        >
          {error}
        </p>
      )}
      <Button
        type="submit"
        className="h-11 w-full rounded-full font-semibold"
        disabled={busy || code.length < 6}
      >
        {busy ? "Checking…" : submitLabel}
      </Button>
    </form>
  );
}

function SignOutLink({ onSignOut }: { onSignOut: () => void }) {
  return (
    <Button
      type="button"
      variant="link"
      className="mt-3 h-auto w-full p-0 text-sm text-muted-foreground"
      onClick={onSignOut}
    >
      <LogOut className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Use a different account
    </Button>
  );
}

/** Each later sign-in: enter the current code from the authenticator app. */
export function AdminTotpChallenge({
  onVerified,
  onSignOut,
}: {
  onVerified: () => void;
  onSignOut: () => void;
}) {
  const verify = useVerifyTotp();
  return (
    <AdminBareFrame>
      <AdminCard data-testid="admin-totp-challenge">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-bold-violet/10 text-bold-violet-text">
          <Smartphone className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-3xl">Enter your code</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Open your authenticator app and enter the 6-digit code for LectureLoop Admin.
        </p>
        <CodeForm
          testId="admin-totp-form"
          submitLabel="Verify and continue"
          onSubmit={async (code) => {
            const error = await verify(code);
            if (!error) onVerified();
            return error;
          }}
        />
        <SignOutLink onSignOut={onSignOut} />
      </AdminCard>
    </AdminBareFrame>
  );
}

type Enrolment = { factorId: string; qr: string; secret: string };

/**
 * Supabase returns the QR code as an SVG, prefixed by supabase-js with
 * "data:image/svg+xml;utf-8,". A raw "#" in it (fill colours) would end the data URL early, so
 * the SVG part is percent-encoded.
 */
function qrImageSrc(qr: string): string {
  const prefix = "data:image/svg+xml;utf-8,";
  const svg = qr.startsWith(prefix) ? qr.slice(prefix.length) : qr.startsWith("<svg") ? qr : null;
  return svg === null ? qr : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** First portal sign-in without a factor: scan the QR code (or type the secret), then verify. */
export function AdminTotpEnrol({
  onVerified,
  onSignOut,
}: {
  onVerified: () => void;
  onSignOut: () => void;
}) {
  const verify = useVerifyTotp();
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        // A setup that was started but never verified can't be reused (its QR code is gone).
        const { data: list } = await supabase.auth.mfa.listFactors();
        for (const f of list?.all ?? []) {
          if (f.factor_type === "totp" && f.status !== "verified")
            await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
        const { data, error: enrolError } = await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: `LectureLoop Admin ${new Date().toISOString().slice(0, 10)}`,
          issuer: "LectureLoop Admin",
        });
        if (enrolError) throw enrolError;
        setEnrolment({
          factorId: data.id,
          qr: qrImageSrc(data.totp.qr_code),
          secret: data.totp.secret,
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setError(
          /disabled|not enabled/i.test(msg)
            ? "Two-factor sign-in isn't switched on for this site yet. Ask the site owner to enable TOTP MFA in Supabase."
            : "Couldn't start two-factor setup. Refresh the page to try again.",
        );
      }
    })();
  }, []);

  return (
    <AdminBareFrame>
      <AdminCard data-testid="admin-totp-enrol">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-bold-violet/10 text-bold-violet-text">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-3xl">Set up two-factor sign-in</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Admin accounts need a second step. Scan this QR code with an authenticator app (Google
          Authenticator, 1Password, Authy…), then enter the 6-digit code it shows.
        </p>
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            data-testid="admin-enrol-error"
          >
            {error}
          </p>
        )}
        {!enrolment && !error && (
          <p className="mt-6 text-center text-sm text-muted-foreground">Preparing your QR code…</p>
        )}
        {enrolment && (
          <>
            <div className="mt-6 flex justify-center">
              <img
                src={enrolment.qr}
                alt="QR code for your authenticator app"
                width={176}
                height={176}
                className="h-44 w-44 rounded-xl bg-white p-2"
                data-testid="admin-enrol-qr"
              />
            </div>
            <div className="mt-4 rounded-xl bg-bold-hover px-3 py-2.5 text-sm">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> Can't scan? Type this key
              </p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <code
                  className="min-w-0 break-all font-mono text-sm tracking-wider"
                  data-testid="admin-enrol-secret"
                >
                  {enrolment.secret}
                </code>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label="Copy key"
                  onClick={() => {
                    void navigator.clipboard?.writeText(enrolment.secret).then(
                      () => toast.success("Key copied"),
                      () => toast.error("Couldn't copy. Select the key and copy it."),
                    );
                  }}
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <CodeForm
              testId="admin-enrol-form"
              submitLabel="Verify and finish setup"
              onSubmit={async (code) => {
                const err = await verify(code, enrolment.factorId);
                if (!err) {
                  toast.success("Two-factor sign-in is set up");
                  onVerified();
                }
                return err;
              }}
            />
          </>
        )}
        <SignOutLink onSignOut={onSignOut} />
      </AdminCard>
    </AdminBareFrame>
  );
}

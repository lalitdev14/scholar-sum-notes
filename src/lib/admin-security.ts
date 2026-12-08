/**
 * Admin portal security rules shared by the browser and the server (no server-only imports):
 * session timers, two-factor assurance level (aal) and step-up freshness read from the
 * Supabase access token, and the sign-in throttle decision.
 *
 * Two modes, chosen by the database setting admin_security_settings.require_mfa (read on the
 * server, see admin-settings.server.ts):
 *   - require_mfa = true: TOTP two-factor. Admin sessions must be aal2 and sensitive actions
 *     need a TOTP code from the last 10 minutes.
 *   - require_mfa = false (default): password only. aal1 sessions are accepted and sensitive
 *     actions need the password re-entered within the last 10 minutes.
 */

/** Warn after 25 minutes without activity in the portal. */
export const ADMIN_IDLE_WARNING_MS = 25 * 60 * 1000;
/** Sign out of the portal after 30 minutes without activity. */
export const ADMIN_IDLE_LIMIT_MS = 30 * 60 * 1000;
/** Absolute limit: 12 hours after the admin signed in, whatever the activity. */
export const ADMIN_ABSOLUTE_LIMIT_MS = 12 * 60 * 60 * 1000;
/** Sensitive actions need a TOTP code (or, with two-factor off, the password) from the last 10 minutes. */
export const STEP_UP_MAX_AGE_MS = 10 * 60 * 1000;

/** 5 failed password or code attempts for one email within 15 minutes lock it for 15 minutes. */
export const THROTTLE_MAX_FAILURES = 5;
export const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
export const THROTTLE_LOCKOUT_MS = 15 * 60 * 1000;
/** How far back the server reads attempts to decide (window + lockout). */
export const THROTTLE_LOOKBACK_MS = THROTTLE_WINDOW_MS + THROTTLE_LOCKOUT_MS;

export const MFA_REQUIRED_MESSAGE = "Two-factor verification required";
export const STEP_UP_REQUIRED_MESSAGE = "Enter a fresh 6-digit code to confirm this action.";
/** Two-factor off: the step-up refusal (same text as admin_set_role raises). */
export const PASSWORD_STEP_UP_REQUIRED_MESSAGE = "Confirm your password to continue.";
/** The two-factor setting couldn't be read: admin access is refused (fails closed). */
export const SETTINGS_UNAVAILABLE_MESSAGE =
  "Admin access is paused: the admin security settings couldn't be checked. Try again in a minute.";
export const SESSION_EXPIRED_MESSAGE = "Your admin session has expired. Sign in again.";
export const NOT_ADMIN_MESSAGE = "Forbidden: admin access required.";
/** Generic: says nothing about whether the account exists or which step failed. */
export const LOCKOUT_MESSAGE = "Too many sign-in attempts. Please wait 15 minutes and try again.";
export const WRONG_CODE_MESSAGE =
  "That code isn't right. Check your authenticator app and try again.";
export const WRONG_PASSWORD_MESSAGE = "That password isn't right. Try again.";

export type Aal = "aal1" | "aal2";

/** How sensitive actions are confirmed: a TOTP code (two-factor on) or the password (off). */
export type StepUpMethod = "totp" | "password";

/** Options for the server's admin gate. */
export type GateOptions = {
  /** Sensitive action: also needs a fresh confirmation (TOTP code or password, by mode). */
  stepUp?: boolean;
};
export type AmrEntry = { method: string; timestamp: number };
export type TokenClaims = Record<string, unknown>;

/** The session's assurance level from the verified token: "aal2" only after a TOTP code. */
export function parseAal(claims: TokenClaims | null | undefined): Aal | null {
  const aal = claims?.["aal"];
  return aal === "aal1" || aal === "aal2" ? aal : null;
}

/** The token's authentication methods (`amr`), e.g. password and totp, with Unix-second timestamps. */
export function amrEntries(claims: TokenClaims | null | undefined): AmrEntry[] {
  const amr = claims?.["amr"];
  if (!Array.isArray(amr)) return [];
  return amr.flatMap((e): AmrEntry[] => {
    if (!e || typeof e !== "object") return [];
    const { method, timestamp } = e as { method?: unknown; timestamp?: unknown };
    const ts = typeof timestamp === "string" ? Number(timestamp) : timestamp;
    return typeof method === "string" && typeof ts === "number" && Number.isFinite(ts)
      ? [{ method, timestamp: ts }]
      : [];
  });
}

/** When a TOTP code was last verified in this session (ms), or null. */
export function totpVerifiedAt(claims: TokenClaims | null | undefined): number | null {
  const ts = amrEntries(claims)
    .filter((e) => e.method === "totp")
    .map((e) => e.timestamp);
  return ts.length ? Math.max(...ts) * 1000 : null;
}

/** When the password was last entered for this session (ms), or null. */
export function passwordVerifiedAt(claims: TokenClaims | null | undefined): number | null {
  const ts = amrEntries(claims)
    .filter((e) => e.method === "password")
    .map((e) => e.timestamp);
  return ts.length ? Math.max(...ts) * 1000 : null;
}

/**
 * When the admin signed in (ms): the first factor (password, or another sign-in method).
 * Step-up codes don't move it, so the 12-hour limit runs from the sign-in itself.
 */
export function signedInAt(claims: TokenClaims | null | undefined): number | null {
  const entries = amrEntries(claims);
  const first = entries.filter((e) => e.method !== "totp" && e.method !== "mfa/totp");
  const pool = first.length ? first : entries;
  return pool.length ? Math.min(...pool.map((e) => e.timestamp)) * 1000 : null;
}

function isRecent(at: number | null, now: number): boolean {
  return at !== null && now - at <= STEP_UP_MAX_AGE_MS && at - now <= 60_000;
}

/** True when a TOTP code was entered within the last 10 minutes (small allowance for clock skew). */
export function isStepUpFresh(claims: TokenClaims | null | undefined, now: number): boolean {
  return isRecent(totpVerifiedAt(claims), now);
}

/** True when the password was entered within the last 10 minutes (small allowance for clock skew). */
export function isPasswordStepUpFresh(
  claims: TokenClaims | null | undefined,
  now: number,
): boolean {
  return isRecent(passwordVerifiedAt(claims), now);
}

/** The step-up method for a mode. */
export function stepUpMethod(requireMfa: boolean): StepUpMethod {
  return requireMfa ? "totp" : "password";
}

/** Step-up freshness for the current mode: a TOTP code (two-factor on) or the password (off). */
export function isStepUpFreshFor(
  claims: TokenClaims | null | undefined,
  now: number,
  method: StepUpMethod,
): boolean {
  return method === "totp" ? isStepUpFresh(claims, now) : isPasswordStepUpFresh(claims, now);
}

/** The server's refusal when a sensitive action needs a fresh confirmation. */
export function stepUpRequiredMessage(method: StepUpMethod): string {
  return method === "totp" ? STEP_UP_REQUIRED_MESSAGE : PASSWORD_STEP_UP_REQUIRED_MESSAGE;
}

/**
 * Whether a session's assurance level is enough for the admin portal: aal2 with two-factor
 * on; aal1 or aal2 with it off (an admin who has a factor still signs in at aal1).
 */
export function isAalAccepted(aal: Aal | null, requireMfa: boolean): boolean {
  return requireMfa ? aal === "aal2" : aal === "aal1" || aal === "aal2";
}

/** True when the admin signed in more than 12 hours ago (or the token says nothing about it). */
export function isAbsoluteExpired(claims: TokenClaims | null | undefined, now: number): boolean {
  const at = signedInAt(claims);
  return at === null || now - at > ADMIN_ABSOLUTE_LIMIT_MS;
}

export type SessionPhase = "active" | "warning" | "idle-expired" | "absolute-expired";

/** Where the portal session stands, from the last activity and the sign-in time. */
export function sessionPhase(input: {
  now: number;
  lastActivity: number;
  signedInAt: number | null;
}): SessionPhase {
  const { now, lastActivity } = input;
  if (input.signedInAt !== null && now - input.signedInAt >= ADMIN_ABSOLUTE_LIMIT_MS)
    return "absolute-expired";
  const idle = now - lastActivity;
  if (idle >= ADMIN_IDLE_LIMIT_MS) return "idle-expired";
  if (idle >= ADMIN_IDLE_WARNING_MS) return "warning";
  return "active";
}

/** Milliseconds until the idle sign-out (never negative). */
export function msUntilIdleSignOut(now: number, lastActivity: number): number {
  return Math.max(0, lastActivity + ADMIN_IDLE_LIMIT_MS - now);
}

/** Decodes a JWT's payload without verifying it (browser display/timing only; the server verifies). */
export function decodeJwtClaims(token: string | null | undefined): TokenClaims | null {
  if (!token) return null;
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const json = decodeURIComponent(
      Array.from(atob(padded), (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")).join(""),
    );
    const claims = JSON.parse(json) as unknown;
    return claims && typeof claims === "object" ? (claims as TokenClaims) : null;
  } catch {
    return null;
  }
}

export type SignInAttempt = {
  /** Time of the attempt (ms). */
  at: number;
  success: boolean;
  /** "password_ok", "totp_ok", "bad_password", "bad_code", "locked", ... */
  reason: string;
};

export type ThrottleDecision = {
  locked: boolean;
  /** When the lockout ends (ms), if locked. */
  lockedUntil: number | null;
  /** Failures counted in the current 15-minute window. */
  recentFailures: number;
};

/**
 * Decides whether an email is locked out of the admin sign-in. Failed passwords and failed
 * codes count; refused ("locked") attempts don't extend the lockout. Only a completed
 * sign-in clears earlier failures. With two-factor on that is a correct code: a correct
 * password alone doesn't, so a leaked password can't be used to reset the code counter. With
 * two-factor off (`requireMfa: false`) the password is the whole sign-in, so a correct
 * password (sign-in or step-up confirmation) completes it.
 */
export function throttleDecision(
  attempts: readonly SignInAttempt[],
  now: number,
  options: { requireMfa?: boolean } = {},
): ThrottleDecision {
  const requireMfa = options.requireMfa ?? true;
  const completes = (reason: string) =>
    reason === "totp_ok" || (!requireMfa && (reason === "password_ok" || reason === "step_up_ok"));
  const sorted = [...attempts].sort((a, b) => a.at - b.at);
  let resetAt = -Infinity;
  for (const a of sorted) if (a.success && completes(a.reason)) resetAt = a.at;
  const failures = sorted
    .filter((a) => !a.success && a.reason !== "locked" && a.at > resetAt && a.at <= now)
    .map((a) => a.at);

  let lockedUntil: number | null = null;
  for (let i = THROTTLE_MAX_FAILURES - 1; i < failures.length; i++) {
    const first = failures[i - (THROTTLE_MAX_FAILURES - 1)]!;
    const last = failures[i]!;
    if (last - first <= THROTTLE_WINDOW_MS) {
      const until = last + THROTTLE_LOCKOUT_MS;
      if (lockedUntil === null || until > lockedUntil) lockedUntil = until;
    }
  }
  const locked = lockedUntil !== null && now < lockedUntil;
  return {
    locked,
    lockedUntil: locked ? lockedUntil : null,
    recentFailures: failures.filter((t) => now - t <= THROTTLE_WINDOW_MS).length,
  };
}

/**
 * True for the server's "confirm this action" refusal, a fresh code or the password (the UI
 * then asks and retries).
 */
export function isStepUpError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return msg.includes(STEP_UP_REQUIRED_MESSAGE) || msg.includes(PASSWORD_STEP_UP_REQUIRED_MESSAGE);
}

/** True for refusals that mean the portal session must be re-checked (code or sign-in needed). */
export function isAdminSessionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return (
    msg.includes(MFA_REQUIRED_MESSAGE) ||
    msg.includes(SESSION_EXPIRED_MESSAGE) ||
    msg.includes(SETTINGS_UNAVAILABLE_MESSAGE)
  );
}

/** A 6-digit TOTP code (spaces allowed while typing). */
export function normalizeTotpCode(raw: string): string | null {
  const code = raw.replace(/\s+/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

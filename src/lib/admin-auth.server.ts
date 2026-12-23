// Server only: admin sign-in throttle, attempt records, hashing and Supabase Auth calls.
import { createHash } from "node:crypto";
import { getRequest, getRequestIP } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  THROTTLE_LOOKBACK_MS,
  throttleDecision,
  type ThrottleDecision,
} from "@/lib/admin-security";

let warnedNoPepper = false;

/** SHA-256 of a value with the server-side pepper (ADMIN_AUDIT_PEPPER), hex. */
export function pepperedHash(value: string): string {
  const pepper = process.env["ADMIN_AUDIT_PEPPER"] ?? "";
  if (!pepper && !warnedNoPepper) {
    warnedNoPepper = true;
    console.warn("[admin-auth] ADMIN_AUDIT_PEPPER is not set; IP and email hashes are unpeppered.");
  }
  return createHash("sha256").update(`${pepper}:${value}`).digest("hex");
}

export function emailHash(email: string): string {
  return pepperedHash(`email:${email.trim().toLowerCase()}`);
}

/** The caller's hashed IP and user agent, for audit rows and sign-in attempts. */
export function requestFingerprint(): { ipHash: string | null; userAgent: string | null } {
  let headers: Headers | undefined;
  let socketIp: string | undefined;
  try {
    headers = getRequest()?.headers;
    socketIp = getRequestIP();
  } catch {
    headers = undefined;
  }
  if (!headers) return { ipHash: null, userAgent: null };
  // Vercel sets (and overwrites) these headers at its edge; locally the socket address is used.
  const ip =
    headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip")?.trim() ||
    socketIp ||
    "";
  const ua = headers.get("user-agent");
  return {
    ipHash: ip ? pepperedHash(`ip:${ip}`) : null,
    userAgent: ua ? ua.slice(0, 400) : null,
  };
}

/**
 * Throttle state for an email, from its recent attempts. `requireMfa` is the two-factor switch:
 * it decides which successful attempt counts as a completed sign-in (see throttleDecision).
 */
export async function checkThrottle(
  hash: string,
  options: { requireMfa: boolean },
  now = Date.now(),
): Promise<ThrottleDecision> {
  const since = new Date(now - THROTTLE_LOOKBACK_MS).toISOString();
  const { data, error } = await supabaseAdmin
    .from("admin_sign_in_attempts")
    .select("created_at, success, reason")
    .eq("email_hash", hash)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`Sign-in check failed: ${error.message}`);
  return throttleDecision(
    (data ?? []).map((a) => ({
      at: Date.parse(a.created_at),
      success: a.success,
      reason: a.reason,
    })),
    now,
    { requireMfa: options.requireMfa },
  );
}

/** Records an admin sign-in or code attempt. */
export async function recordAttempt(hash: string, success: boolean, reason: string) {
  const { ipHash, userAgent } = requestFingerprint();
  const { error } = await supabaseAdmin.from("admin_sign_in_attempts").insert({
    email_hash: hash,
    success,
    reason,
    ip_hash: ipHash,
    user_agent: userAgent,
  });
  if (error) console.error("[admin-auth] could not record attempt:", error.message);
}

export type AuthSession = {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  expires_at?: number;
  token_type?: string;
};

type AuthResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

/** Calls the Supabase Auth (GoTrue) REST API with the publishable key and optional user token. */
async function authApi<T>(
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<AuthResult<T>> {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY.");
  const headers: Record<string, string> = { apikey: key, "content-type": "application/json" };
  if (init.token) headers["authorization"] = `Bearer ${init.token}`;
  const res = await fetch(`${url.replace(/\/$/, "")}/auth/v1${path}`, {
    method: init.method ?? "POST",
    headers,
    body: init.body === undefined ? null : JSON.stringify(init.body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message = String(
      json["msg"] ??
        json["message"] ??
        json["error_description"] ??
        json["error"] ??
        res.statusText,
    );
    return { ok: false, status: res.status, message };
  }
  return { ok: true, data: json as T };
}

export function passwordSignIn(email: string, password: string) {
  return authApi<AuthSession>("/token?grant_type=password", { body: { email, password } });
}

type AuthUser = {
  id: string;
  email?: string;
  factors?: { id: string; factor_type: string; status: string }[];
};

/** The caller's verified TOTP factor id, read with their own token. */
export async function verifiedTotpFactor(token: string): Promise<string | null> {
  const res = await authApi<AuthUser>("/user", { method: "GET", token });
  if (!res.ok) return null;
  return (
    (res.data.factors ?? []).find((f) => f.factor_type === "totp" && f.status === "verified")?.id ??
    null
  );
}

/** Challenge + verify a TOTP code; on success Supabase returns an aal2 session. */
export async function verifyTotp(token: string, factorId: string, code: string) {
  const challenge = await authApi<{ id: string }>(
    `/factors/${encodeURIComponent(factorId)}/challenge`,
    { token, body: {} },
  );
  if (!challenge.ok) return challenge;
  return authApi<AuthSession>(`/factors/${encodeURIComponent(factorId)}/verify`, {
    token,
    body: { challenge_id: challenge.data.id, code },
  });
}

/**
 * Ends one session (the one this access token belongs to); used after a password step-up has
 * replaced it with a fresh one. Best effort: a failure is logged, never thrown.
 */
export async function revokeSession(token: string) {
  if (!token) return;
  try {
    const { error } = await supabaseAdmin.auth.admin.signOut(token, "local");
    if (error) console.error("[admin-auth] could not end the previous session:", error.message);
  } catch (e) {
    console.error("[admin-auth] could not end the previous session:", e);
  }
}

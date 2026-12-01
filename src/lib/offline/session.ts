/**
 * The saved Supabase session, read straight from local storage. Offline, supabase-js may spend
 * up to ~30 s trying to refresh an expired access token before answering `getSession()`; the
 * offline app only needs to know who is signed in on this device, which this answers at once.
 */

export type LocalSession = {
  userId: string;
  email: string | null;
  user: { id: string; email?: string; [k: string]: unknown };
  accessToken: string;
  expiresAt: number | null;
};

const SESSION_KEY = /^sb-.+-auth-token$/;

export function parseStoredSession(raw: string | null): LocalSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      access_token?: string;
      expires_at?: number;
      user?: { id?: string; email?: string };
      currentSession?: { access_token?: string; expires_at?: number; user?: { id?: string } };
    };
    const s = parsed.currentSession ?? parsed;
    const user = s.user as LocalSession["user"] | undefined;
    if (!user?.id || !s.access_token) return null;
    return {
      userId: user.id,
      email: (user.email as string | undefined) ?? null,
      user,
      accessToken: s.access_token,
      expiresAt: typeof s.expires_at === "number" ? s.expires_at : null,
    };
  } catch {
    return null;
  }
}

/** The session saved on this device, or null (signed out / storage unavailable / server). */
export function readLocalSession(): LocalSession | null {
  if (typeof window === "undefined") return null;
  try {
    const key = Object.keys(window.localStorage).find((k) => SESSION_KEY.test(k));
    return key ? parseStoredSession(window.localStorage.getItem(key)) : null;
  } catch {
    return null;
  }
}

/** True when the browser reports no connection. */
export function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

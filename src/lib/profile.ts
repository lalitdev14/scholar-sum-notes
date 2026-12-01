/**
 * Pure helpers for the profile page (REQ-2026-12-01-user-profile-page): name validation,
 * sign-in method, member-since label, initials, saved NYU school/program and this device's
 * reminder state. No browser or Supabase access here, so they are unit-tested directly.
 */
import { programsFor, schoolById, type NyuSchool } from "@/lib/nyu-schools";

export const FULL_NAME_MAX = 100;

export type NameCheck = { ok: true; value: string } | { ok: false; value: string; error: string };

/** Trims and collapses spaces; valid when 1–100 characters remain. */
export function validateFullName(raw: string): NameCheck {
  const value = raw.trim().replace(/\s+/g, " ");
  if (!value) return { ok: false, value, error: "Enter your name." };
  if (value.length > FULL_NAME_MAX)
    return { ok: false, value, error: `Use at most ${FULL_NAME_MAX} characters.` };
  return { ok: true, value };
}

/** Save is allowed only when the name is valid and differs from the saved one. */
export function canSaveName(draft: string, saved: string): boolean {
  const check = validateFullName(draft);
  return check.ok && check.value !== saved.trim().replace(/\s+/g, " ");
}

export type SignInMethod = "google" | "email" | "both";

type AuthUserLike = {
  app_metadata?: { provider?: unknown; providers?: unknown } | null;
  identities?: { provider?: string | null }[] | null;
};

/** How the student signs in, from the auth user's providers and identities. */
export function signInMethod(user: AuthUserLike | null | undefined): SignInMethod {
  const found = new Set<string>();
  const meta = user?.app_metadata ?? {};
  if (typeof meta.provider === "string") found.add(meta.provider);
  if (Array.isArray(meta.providers))
    for (const p of meta.providers) if (typeof p === "string") found.add(p);
  for (const id of user?.identities ?? []) if (id?.provider) found.add(id.provider);
  const google = found.has("google");
  const email = found.has("email") || !google;
  return google && email ? "both" : google ? "google" : "email";
}

export const SIGN_IN_LABEL: Record<SignInMethod, string> = {
  google: "Google",
  email: "Email and password",
  both: "Google, or email and password",
};

/** "Change password" only makes sense for accounts with a password. */
export function hasPassword(method: SignInMethod): boolean {
  return method !== "google";
}

/** "Member since Nov 2026", or "" for a missing/invalid date. */
export function memberSinceLabel(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const month = d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone });
  return `Member since ${month}`;
}

/** Up to two initials for the avatar ("Lalit Dev Jakher" → "LJ"), "?" when empty. */
export function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const first = words[0]!.charAt(0);
  const last = words.length > 1 ? words[words.length - 1]!.charAt(0) : "";
  return (first + last).toUpperCase();
}

/** The NYU school and program saved in auth user metadata (as the subjects dialog does). */
export function savedSchoolProgram(meta: Record<string, unknown> | null | undefined): {
  school: NyuSchool | null;
  program: string;
} {
  const school = schoolById(typeof meta?.["nyu_school"] === "string" ? meta["nyu_school"] : null);
  const p = typeof meta?.["nyu_program"] === "string" ? meta["nyu_program"] : "";
  return { school, program: school && programsFor(school.id).includes(p) ? p : "" };
}

export type DeviceReminderState =
  "loading" | "on" | "off" | "denied" | "ios-install" | "unsupported" | "unavailable";

/** Same rules as the Reminders card on the home page. */
export function deviceReminderState(input: {
  support: "supported" | "ios-needs-install" | "unsupported" | null;
  permission: string | null;
  endpoint: string | null;
  configured: boolean | null;
  thisDevice: boolean;
}): DeviceReminderState {
  if (!input.support) return "loading";
  if (input.support === "ios-needs-install") return "ios-install";
  if (input.support === "unsupported") return "unsupported";
  if (input.configured === null) return "loading";
  if (!input.configured) return "unavailable";
  if (input.permission === "denied") return "denied";
  return input.endpoint && input.thisDevice && input.permission === "granted" ? "on" : "off";
}

export const REMINDER_LABEL: Record<DeviceReminderState, string> = {
  loading: "Checking…",
  on: "On for this device",
  off: "Off for this device",
  denied: "Blocked in this browser",
  "ios-install": "Add LectureLoop to your Home Screen first",
  unsupported: "Not supported in this browser",
  unavailable: "Not available yet",
};

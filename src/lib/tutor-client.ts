/**
 * Browser side of the Concept tutor: calls `/api/tutor/chat` with the student's access token,
 * reads the streamed answer, and keeps each subject's chat on this device (per user).
 */
import { supabase } from "@/integrations/supabase/client";
import {
  parseTutorHistory,
  trimHistory,
  tutorHistoryKey,
  TUTOR_HISTORY_KEEP,
  type TutorErrorCode,
  type TutorLevel,
  type TutorMessage,
} from "@/lib/tutor";

export const TUTOR_ENDPOINT = "/api/tutor/chat";

export class TutorRequestError extends Error {
  constructor(
    public code: TutorErrorCode | "network",
    message: string,
  ) {
    super(message);
    this.name = "TutorRequestError";
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export type TutorStatus = {
  configured: boolean;
  plan?: "free" | "pro";
  limit?: number;
  remaining?: number;
};

export async function fetchTutorStatus(): Promise<TutorStatus> {
  const res = await fetch(TUTOR_ENDPOINT, { headers: await authHeaders() });
  if (!res.ok) throw new TutorRequestError("failed", "Could not reach the tutor.");
  return (await res.json()) as TutorStatus;
}

export type TutorAsk = {
  classId: string | null;
  level: TutorLevel;
  useNotes: boolean;
  history: TutorMessage[];
  signal: AbortSignal;
  onText: (chunk: string) => void;
};

/** Sends the recent conversation and streams the answer into `onText`. */
export async function askTutor({ classId, level, useNotes, history, signal, onText }: TutorAsk) {
  let res: Response;
  try {
    res = await fetch(TUTOR_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({
        classId,
        level,
        useNotes: Boolean(classId) && useNotes,
        messages: trimHistory(history),
      }),
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new TutorRequestError("network", "Couldn't reach the tutor. Check your connection.");
  }
  if (!res.ok || !res.body) {
    let body: { code?: TutorErrorCode; error?: string } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      /* not JSON */
    }
    throw new TutorRequestError(
      body.code ?? "failed",
      body.error ?? "The tutor couldn't answer. Please try again.",
    );
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      if (text) onText(text);
    }
    const rest = decoder.decode();
    if (rest) onText(rest);
  } catch (err) {
    if (signal.aborted) throw err;
    throw new TutorRequestError("failed", "The answer was cut off. Please try again.");
  }
}

/* ---------- on-device history ---------- */

export function loadTutorHistory(userId: string, subjectKey: string): TutorMessage[] {
  try {
    return parseTutorHistory(localStorage.getItem(tutorHistoryKey(userId, subjectKey)));
  } catch {
    return [];
  }
}

export function saveTutorHistory(userId: string, subjectKey: string, messages: TutorMessage[]) {
  try {
    const key = tutorHistoryKey(userId, subjectKey);
    const keep = messages.filter((m) => m.content.trim()).slice(-TUTOR_HISTORY_KEEP);
    if (keep.length) localStorage.setItem(key, JSON.stringify(keep));
    else localStorage.removeItem(key);
  } catch {
    /* storage full or unavailable: the chat still works for this visit */
  }
}

const LEVEL_KEY = "lectureloop:tutor:level";

export function loadTutorLevel(): TutorLevel | null {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    return v === "simple" || v === "standard" || v === "deep" ? v : null;
  } catch {
    return null;
  }
}

export function saveTutorLevel(level: TutorLevel) {
  try {
    localStorage.setItem(LEVEL_KEY, level);
  } catch {
    /* ignore */
  }
}

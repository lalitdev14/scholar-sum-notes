/**
 * Browser side of the Concept tutor: calls `/api/tutor/chat` with the student's access token,
 * reads the streamed answer, and keeps each subject's chat on this device (per user).
 */
import { supabase } from "@/integrations/supabase/client";
import {
  type TutorPlan,
  parseTutorHistory,
  trimHistory,
  tutorHistoryKey,
  TUTOR_HISTORY_KEEP,
  type TutorErrorCode,
  type TutorLevel,
  type TutorMessage,
} from "@/lib/tutor";
import { TUTOR_TRAILER_MARK, parseTutorTrailer, type TutorTrailer } from "@/lib/tutor-cost";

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
  /** False when the site owner turned the tutor off (`TUTOR_ENABLED=false`). */
  enabled?: boolean;
  plan?: TutorPlan;
  /** Messages per day and messages left. */
  limit?: number;
  remaining?: number;
  /** Tokens per day and tokens left (not shown to students). */
  tokenLimit?: number;
  tokensRemaining?: number;
  /** The tighter of the message and token limits, as answers. */
  answersLeft?: number;
  /** The site-wide daily budget is used up. */
  resting?: boolean;
  /** An admin turned the tutor off for the class asked about. */
  classDisabled?: boolean;
};

export async function fetchTutorStatus(classId?: string | null): Promise<TutorStatus> {
  const url = classId ? `${TUTOR_ENDPOINT}?classId=${encodeURIComponent(classId)}` : TUTOR_ENDPOINT;
  const res = await fetch(url, { headers: await authHeaders() });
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

/**
 * Sends the recent conversation and streams the answer into `onText`. Resolves with the
 * answer's trailer (`capped` when it hit the output token cap).
 */
export async function askTutor({
  classId,
  level,
  useNotes,
  history,
  signal,
  onText,
}: TutorAsk): Promise<TutorTrailer> {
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
  return readTutorResponse(res, signal, onText);
}

/** Reads a tutor reply: a `{ code, error }` refusal, or the streamed answer and its trailer. */
async function readTutorResponse(
  res: Response,
  signal: AbortSignal,
  onText: (chunk: string) => void,
): Promise<TutorTrailer> {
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
  // Text after the trailer mark is the answer's trailer, not answer text.
  let trailer: string | null = null;
  const take = (text: string) => {
    if (!text) return;
    if (trailer !== null) {
      trailer += text;
      return;
    }
    const at = text.indexOf(TUTOR_TRAILER_MARK);
    if (at < 0) return onText(text);
    if (at > 0) onText(text.slice(0, at));
    trailer = text.slice(at + 1);
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      take(decoder.decode(value, { stream: true }));
    }
    take(decoder.decode());
    return trailer === null ? {} : parseTutorTrailer(trailer);
  } catch (err) {
    if (signal.aborted) throw err;
    throw new TutorRequestError("failed", "The answer was cut off. Please try again.");
  }
}

/** Admin preview: runs one test question with the current settings (admin gate on the server). */
export async function askTutorPreview(input: {
  classId: string | null;
  level: TutorLevel;
  question: string;
  signal: AbortSignal;
  onText: (chunk: string) => void;
}): Promise<TutorTrailer> {
  let res: Response;
  try {
    res = await fetch("/api/admin/tutor-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({
        classId: input.classId,
        level: input.level,
        question: input.question,
      }),
      signal: input.signal,
    });
  } catch (err) {
    if (input.signal.aborted) throw err;
    throw new TutorRequestError("network", "Couldn't reach the tutor. Check your connection.");
  }
  return readTutorResponse(res, input.signal, input.onText);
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

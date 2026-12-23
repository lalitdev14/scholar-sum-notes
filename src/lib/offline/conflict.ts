/**
 * Note conflict resolution (pure). When a note typed on this device reaches the server, the
 * server copy may have changed meanwhile (edited on another device). Then the latest version
 * stays the note and the other is kept below it as a clearly named "Conflict copy", so no text
 * is ever lost. Unit-tested in conflict.test.ts.
 */

export type DeviceNote = {
  content: string;
  baseUpdatedAt: string | null;
  baseContent: string | null;
  /** When the device copy was last edited (ms). */
  editedAt: number;
  /** Earlier texts from this device that may have reached the server without an answer. */
  sent?: string[] | undefined;
};

export type ServerNote = { content: string; updated_at: string };

export type NoteResolution =
  | { action: "insert"; content: string; conflict: null }
  | { action: "update"; content: string; conflict: null | "device-wins" | "server-wins" }
  | { action: "none"; content: string; conflict: null };

export function formatConflictTime(ms: number): string {
  try {
    return new Date(ms).toLocaleString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return new Date(ms).toISOString();
  }
}

export function conflictLabel(source: "device" | "server", ms: number, fmt = formatConflictTime) {
  return `Conflict copy (${source}, ${fmt(ms)})`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const LABEL_START = "<hr><p><strong>Conflict copy (";
const LABEL_END = "</strong></p>";

/**
 * `merged` was made from this device's text `sent` and another copy (see `withConflictCopy`).
 * Returns the same merge with the newer text `now` in place of `sent`, or null if it isn't one.
 */
export function carryEdits(merged: string, sent: string, now: string): string | null {
  if (!sent.trim()) return null;
  if (merged.startsWith(sent + LABEL_START)) return now + merged.slice(sent.length);
  const head = merged.slice(0, -sent.length);
  if (merged.endsWith(sent) && head.endsWith(LABEL_END) && head.includes(LABEL_START))
    return head + now;
  return null;
}

/** The kept version followed by the other one under a conflict heading. */
export function withConflictCopy(kept: string, other: string, label: string): string {
  return `${kept}<hr><p><strong>${escapeHtml(label)}</strong></p>${other}`;
}

const sameText = (a: string, b: string) => a.trim() === b.trim();

/**
 * Decides how a device copy is written to the server. Safe to run again after a write whose
 * answer was lost: the second run finds the text already there and changes nothing.
 */
export function resolveNoteSync(
  device: DeviceNote,
  server: ServerNote | null,
  fmt: (ms: number) => string = formatConflictTime,
): NoteResolution {
  if (!server) return { action: "insert", content: device.content, conflict: null };
  if (sameText(server.content, device.content))
    return { action: "none", content: server.content, conflict: null };

  // The server copy is still the one the device started from: a plain update.
  const unchangedOnServer =
    (device.baseUpdatedAt !== null && server.updated_at === device.baseUpdatedAt) ||
    (device.baseContent !== null && sameText(server.content, device.baseContent));
  // Or an earlier save from this device that got through although its answer didn't.
  const sent = device.sent ?? [];
  if (unchangedOnServer || sent.some((s) => sameText(server.content, s)))
    return { action: "update", content: device.content, conflict: null };
  for (const s of sent) {
    const merged = carryEdits(server.content, s, device.content);
    if (merged !== null) return { action: "update", content: merged, conflict: null };
  }

  // One already contains the other: nothing would be lost by keeping the longer one.
  if (device.content.trim() && server.content.includes(device.content.trim()))
    return { action: "none", content: server.content, conflict: null };
  if (!server.content.trim() || device.content.includes(server.content.trim()))
    return { action: "update", content: device.content, conflict: null };

  // A real conflict: the latest version stays the note, the other becomes a conflict copy.
  const serverAt = Date.parse(server.updated_at);
  const serverMs = Number.isFinite(serverAt) ? serverAt : 0;
  if (device.editedAt >= serverMs) {
    return {
      action: "update",
      content: withConflictCopy(
        device.content,
        server.content,
        conflictLabel("server", serverMs, fmt),
      ),
      conflict: "device-wins",
    };
  }
  return {
    action: "update",
    content: withConflictCopy(
      server.content,
      device.content,
      conflictLabel("device", device.editedAt, fmt),
    ),
    conflict: "server-wins",
  };
}

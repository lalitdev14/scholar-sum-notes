/**
 * Decides how a note typed on this device is written to the server (pure). When the server copy
 * changed meanwhile (edited on another device or tab), the two are merged; see note-merge.ts.
 * Unit-tested in conflict.test.ts.
 */
import { mergeWithServer, sameNote } from "@/lib/note-merge";

export type DeviceNote = {
  content: string;
  baseUpdatedAt: string | null;
  baseContent: string | null;
  /** Earlier texts from this device that may have reached the server without an answer. */
  sent?: string[] | undefined;
};

export type ServerNote = { content: string; updated_at: string };

export type NoteResolution = { action: "insert" | "update" | "none"; content: string };

/**
 * Safe to run again after a write whose answer was lost: the second run finds the text already
 * there and changes nothing.
 */
export function resolveNoteSync(device: DeviceNote, server: ServerNote | null): NoteResolution {
  if (!server) return { action: "insert", content: device.content };
  // Still the copy the device started from (its text may be missing, see drafts.ts).
  const unchanged = device.baseUpdatedAt !== null && server.updated_at === device.baseUpdatedAt;
  const content = unchanged
    ? device.content
    : mergeWithServer(device.baseContent, device.sent ?? [], device.content, server.content);
  return sameNote(content, server.content)
    ? { action: "none", content: server.content }
    : { action: "update", content };
}

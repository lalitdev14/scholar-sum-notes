/** Which notes tab is open on a class page. */
export type NotesTab = "type" | "write" | "record";

export const NOTHING_TO_SAVE = "Nothing to save yet — type or write something first.";
export const RECORDINGS_SAVE_FROM_RECORDER = "Recordings save from the recorder";
export const ALL_SAVED = "All changes saved";

export type SaveState = {
  tab: NotesTab;
  /** Typed notes have text that differs from the saved copy. */
  typedUnsaved: boolean;
  /** Typed notes have any text at all. */
  typedHasText: boolean;
  /** The open notebook has pages (incl. slide pages) with unsaved ink. */
  inkUnsaved: boolean;
  /** The open notebook has any ink or slide pages at all. */
  inkHasContent: boolean;
};

export type SavePlan = {
  /** Save the typed notes. */
  typed: boolean;
  /** Save every unsaved notebook page. */
  ink: boolean;
  /** Nothing to do: the Save button is disabled. */
  disabled: boolean;
  /** Why the button is disabled (tooltip / shortcut message), or null when enabled. */
  reason: string | null;
};

/** What the class page's top Save button does on the current tab. */
export function planSave(s: SaveState): SavePlan {
  const typed = s.typedUnsaved;
  const ink = s.tab === "write" && s.inkUnsaved;
  const disabled = !typed && !ink;
  let reason: string | null = null;
  if (disabled) {
    if (s.tab === "record") reason = RECORDINGS_SAVE_FROM_RECORDER;
    else if (!s.typedHasText && !s.inkHasContent) reason = NOTHING_TO_SAVE;
    else reason = ALL_SAVED;
  }
  return { typed, ink, disabled, reason };
}

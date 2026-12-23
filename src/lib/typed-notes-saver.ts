/**
 * Holds one class's typed notes and saves them: one save at a time, by itself shortly after
 * typing stops, on the device when the server can't be reached. It lives outside the page, so
 * leaving the page or opening another class can't stop a save or mix up two classes. Browser-free
 * (everything it touches is passed in); `typed-notes-client.ts` wires it to the app.
 */
import { noteToPlainText } from "@/lib/note-format";
import { autosaveDelay, decideServerCopy, isOlder, type ServerCopy } from "@/lib/typed-notes";

/** `changed`: the server has another copy than the one we started from; nothing was written. */
export type SaveReply =
  | { status: "saved"; id: string; updatedAt: string }
  | { status: "changed"; note: ServerCopy | null };

export type DeviceCopy = {
  classId: string;
  noteId: string | null;
  content: string;
  baseUpdatedAt: string | null;
  baseContent: string | null;
  sent: string[];
  editedAt: number;
};

export type SaverDeps = {
  /** Writes the text only if the server still has the copy it is based on. */
  save: (input: {
    classId: string;
    noteId: string | null;
    baseUpdatedAt: string | null;
    content: string;
  }) => Promise<SaveReply>;
  /** Keeps the text on this device and sends it later (the offline queue). */
  queue: (copy: DeviceCopy) => Promise<void>;
  /** The text waiting in that queue, or null. */
  queuedText: (classId: string) => string | null;
  offline: () => boolean;
  /** The student these notes belong to is still the one signed in. */
  allowed: () => boolean;
  onSaved: (classId: string, note: ServerCopy) => void;
  /** Asks the server: "same" if it still has the copy saved at `updatedAt`, null if none. */
  look: (classId: string, updatedAt: string | null) => Promise<ServerCopy | "same" | null>;
  /** The notes turned out to be deleted, on another device or tab. */
  onGone: (classId: string) => void;
  /** The student deleted the notes here. */
  onDeleted: (classId: string) => void;
  /** Remembers unsaved text in case the tab closes (`closing`: it is); null forgets it. */
  keepDraft: (classId: string, draft: DeviceCopy | null, closing: boolean) => void;
  isNetworkError: (err: unknown) => boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
};

export type SaveOutcome =
  { status: "saved" | "queued" | "clean" | "empty" } | { status: "failed"; error: unknown };

/** What the page shows next to the notes. */
export type SaveStatus = "idle" | "saving" | "saved" | "unsaved" | "failed" | "cleared";

export type SaverSnapshot = {
  text: string;
  hasText: boolean;
  noteId: string | null;
  /** There is text that is neither on the server nor queued on the device. */
  unsaved: boolean;
  status: SaveStatus;
};

export type EditorHandle = {
  /** Puts text in the open editor at once. `undoable`: Ctrl+Z may take it back. */
  apply: (html: string, undoable: boolean) => void;
  /** A word is being composed (Chinese, Japanese, a phone keyboard…): resolves when it is done. */
  composing: () => Promise<void> | null;
};

const MAX_SENT = 6;
const MAX_ROUNDS = 6;
const DRAFT_EVERY_MS = 400;

export class NoteSaver {
  /** Filled by the open editor. */
  readonly editor: { current: EditorHandle | null } = { current: null };

  private text = "";
  private base: ServerCopy | null = null;
  private sent: string[] = [];
  /** Arrived during a save or while a word was being composed: looked at right after. */
  private waiting: ServerCopy | null = null;
  private checking = false;
  /** Text handed to the offline queue, until the server's copy has been seen again. */
  private deviceText: string | null = null;
  private lastEditAt = 0;
  private firstUnsavedAt: number | null = null;
  private failures = 0;
  private savedHere = false;
  private started = false;
  /** Nothing is saved while the notes are being deleted. */
  private held = false;
  /** Signed out: forget the text unless the student types again. */
  private abandoned = false;
  private running: Promise<SaveOutcome> | null = null;
  private timer: unknown = null;
  private draftTimer: unknown = null;
  private listeners = new Set<() => void>();
  private snapshot: SaverSnapshot;
  private plain: { text: string; has: boolean } = { text: "", has: false };

  private now: () => number;
  private setTimer: (fn: () => void, ms: number) => unknown;
  private clearTimer: (id: unknown) => void;

  constructor(
    readonly classId: string,
    private deps: SaverDeps,
  ) {
    this.now = deps.now ?? Date.now;
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as number));
    this.snapshot = this.view();
  }

  /* ---------------------------------------------------------------- reading */

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };
  getSnapshot = () => this.snapshot;

  private hasText(): boolean {
    if (this.plain.text !== this.text)
      this.plain = { text: this.text, has: Boolean(noteToPlainText(this.text)) };
    return this.plain.has;
  }
  private get dirty(): boolean {
    return this.text !== (this.base?.content ?? "");
  }
  /** Text that would be lost if this page disappeared now. */
  private get unsaved(): boolean {
    return this.dirty && this.hasText() && this.deviceText !== this.text && !this.abandoned;
  }

  private view(): SaverSnapshot {
    const hasText = this.hasText();
    const unsaved = this.unsaved;
    let status: SaveStatus = "idle";
    if (this.running && unsaved) status = "saving";
    else if (unsaved) status = this.failures ? "failed" : "unsaved";
    else if (!hasText && this.dirty && noteToPlainText(this.base?.content ?? ""))
      status = "cleared";
    else if (hasText && this.savedHere) status = "saved";
    return {
      text: this.text,
      hasText,
      noteId: this.base?.id ?? null,
      unsaved,
      status,
    };
  }
  private emit() {
    this.snapshot = this.view();
    for (const cb of this.listeners) cb();
  }

  /* ---------------------------------------------------------------- the student's edits */

  /** The student typed. */
  edit = (text: string) => {
    if (text === this.text) return;
    this.text = text;
    this.edited();
  };

  /** Changes the text from outside the editor (adds a transcript, restores a version…). */
  update(change: (text: string) => string) {
    const next = change(this.text);
    if (next === this.text) return;
    this.replace(next, true);
    this.edited();
  }

  private edited() {
    this.started = true;
    this.abandoned = false;
    this.lastEditAt = this.now();
    this.firstUnsavedAt ??= this.lastEditAt;
    this.schedule();
    this.emit();
  }

  private replace(text: string, undoable: boolean) {
    this.text = text;
    this.editor.current?.apply(text, undoable);
    // At once: an editor opening now (another tab of the page) must start from this text.
    this.emit();
  }

  /* ---------------------------------------------------------------- the server's copy */

  /** The page loaded the note (again). */
  receive(note: ServerCopy) {
    // The queue compares with the server itself; its result arrives here once it is done.
    if (this.abandoned || this.held || this.deps.queuedText(this.classId) !== null) return;
    this.started = true;
    if (this.running) {
      this.waiting = note;
      return;
    }
    const composing = this.editor.current?.composing();
    if (composing) {
      this.waiting = note;
      void composing.then(this.receiveWaiting);
      return;
    }
    this.deviceText = null;
    this.take(note);
    this.schedule();
    this.emit();
  }

  private receiveWaiting = () => {
    if (this.running || !this.waiting) return;
    const note = this.waiting;
    this.waiting = null;
    this.receive(note);
  };

  /** Asks the server whether another device or tab changed or deleted the notes. */
  async check(): Promise<void> {
    const quiet = () => !this.abandoned && !this.held && !this.running && !this.toDevice();
    if (this.checking || !this.deps.allowed()) return;
    this.checking = true;
    try {
      while (this.running) await this.running;
      const seen = this.base;
      if (!quiet()) return;
      const found = await this.deps.look(this.classId, seen?.updatedAt ?? null);
      // Saved, deleted or loaded here meanwhile: that is newer than this answer.
      if (found === "same" || this.base !== seen || !quiet() || !this.deps.allowed()) return;
      if (found) this.receive(found);
      else if (seen) this.gone();
    } catch {
      // No connection: the next look, or the next save, finds out.
    } finally {
      this.checking = false;
    }
  }

  /** Deleted elsewhere: gone here too, unless something typed here isn't saved yet. */
  private gone() {
    const keep = this.unsaved;
    this.base = null;
    this.sent = [];
    this.waiting = null;
    this.deviceText = null;
    if (!keep) {
      this.savedHere = false;
      this.replace("", false);
    }
    this.deps.onGone(this.classId);
    this.schedule();
    this.writeDraft();
    this.emit();
  }

  /** Shows the server's copy, merged with what was typed here since. */
  private take(note: ServerCopy) {
    const d = decideServerCopy({ text: this.text, base: this.base, sent: this.sent }, note);
    if (d.action === "ignore") return;
    // A save based on an older copy can't arrive any more.
    if (this.base?.id !== note.id || this.base.updatedAt !== note.updatedAt) this.sent = [];
    this.base = note;
    if (d.action === "show" && d.text !== this.text) {
      this.replace(d.text, false);
      if (this.dirty) this.firstUnsavedAt ??= this.now();
    }
  }

  /** The page opened with notes from an earlier visit still waiting to sync. */
  adoptQueued(text: string) {
    if (this.started) return;
    this.started = true;
    this.deviceText = text;
    this.sent = [text];
    this.replace(text, false);
    this.emit();
  }

  /* ---------------------------------------------------------------- saving */

  /**
   * Saves what isn't saved yet, after any save already on its way. `manual`: the student asked,
   * so a server error is reported instead of falling back to the device.
   */
  async save({ manual = false } = {}): Promise<SaveOutcome> {
    while (this.running) await this.running;
    if (!this.hasText()) return { status: "empty" };
    if (!this.unsaved || this.held) return { status: "clean" };
    if (!this.deps.allowed())
      return { status: "failed", error: new Error("Sign in again to save your notes.") };
    this.stopTimer();
    const p = this.run(manual).then((outcome) => {
      this.running = null;
      this.receiveWaiting();
      this.schedule();
      this.writeDraft();
      this.emit();
      return outcome;
    });
    this.running = p;
    this.emit();
    return p;
  }

  private async run(manual: boolean): Promise<SaveOutcome> {
    const since = this.firstUnsavedAt;
    // Edits from here on belong to the next save.
    this.firstUnsavedAt = null;
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        if (!this.dirty || !this.hasText()) return { status: "clean" };
        if (this.toDevice()) {
          await this.saveOnDevice();
          return { status: "queued" };
        }
        const text = this.text;
        const sentBefore = this.sent;
        this.noteSent(text);
        const reply = await this.deps.save({
          classId: this.classId,
          noteId: this.base?.id ?? null,
          baseUpdatedAt: this.base?.updatedAt ?? null,
          content: text,
        });
        if (this.abandoned || !this.deps.allowed()) return { status: "clean" };
        if (reply.status === "saved") {
          this.saved({ id: reply.id, content: text, updatedAt: reply.updatedAt });
          return { status: "saved" };
        }
        if (!reply.note) {
          // Deleted on another device: the text here is saved as a new note.
          this.base = null;
          this.sent = [];
          this.waiting = null;
          continue;
        }
        // This text was refused, so what the server has came from somewhere else.
        this.sent = sentBefore;
        for (let word; (word = this.editor.current?.composing());) await word;
        if (this.abandoned || !this.deps.allowed()) return { status: "clean" };
        this.take(reply.note);
        // Nothing left to save: an earlier attempt got through although its answer didn't.
        if (!this.dirty) {
          this.saved(reply.note);
          return { status: "saved" };
        }
      }
      throw new Error("Could not save your notes. Please try again.");
    } catch (error) {
      if (this.abandoned) return { status: "clean" };
      this.firstUnsavedAt = since ?? this.firstUnsavedAt;
      if (this.hasText() && (!manual || this.deps.isNetworkError(error))) {
        try {
          await this.saveOnDevice();
          return { status: "queued" };
        } catch (err) {
          console.warn("[typed-notes] could not save on this device", err);
        }
      }
      this.failures++;
      return { status: "failed", error };
    }
  }

  private saved(note: ServerCopy) {
    this.failures = 0;
    this.savedHere = true;
    this.deviceText = null;
    this.sent = [];
    // A refresh may already have brought something newer than this answer.
    if (!this.base || this.base.id !== note.id || !isOlder(note.updatedAt, this.base.updatedAt))
      this.base = note;
    this.deps.onSaved(this.classId, this.base);
  }

  private noteSent(text: string) {
    if (!this.sent.includes(text)) this.sent = [...this.sent, text].slice(-MAX_SENT);
  }

  private toDevice(): boolean {
    return this.deps.offline() || this.deps.queuedText(this.classId) !== null;
  }

  private copy(): DeviceCopy {
    return {
      classId: this.classId,
      noteId: this.base?.id ?? null,
      content: this.text,
      baseUpdatedAt: this.base?.updatedAt ?? null,
      baseContent: this.base?.content ?? null,
      sent: this.sent,
      editedAt: this.lastEditAt || this.now(),
    };
  }

  private async saveOnDevice() {
    // Someone else may have signed in on this browser meanwhile.
    if (!this.deps.allowed()) throw new Error("Sign in again to save your notes.");
    const copy = this.copy();
    this.noteSent(copy.content);
    await this.deps.queue(copy);
    this.deviceText = copy.content;
    this.failures = 0;
    this.savedHere = true;
  }

  /** Queues the text for the server even when it could be sent now (a summary runs behind it). */
  async queueNow(): Promise<void> {
    while (this.running) await this.running;
    if (!this.hasText() || !this.dirty) return;
    await this.saveOnDevice();
    this.schedule();
    this.writeDraft();
    this.emit();
  }

  /* ---------------------------------------------------------------- when to save */

  /** The connection or the queue changed: look again at when to save. */
  poke = () => {
    this.schedule();
    this.emit();
  };

  private stopTimer() {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }

  private schedule() {
    this.stopTimer();
    if (!this.dirty) this.firstUnsavedAt = null;
    this.draftTimer ??= this.setTimer(() => this.writeDraft(), DRAFT_EVERY_MS);
    // A running save schedules the next one when it ends.
    if (this.running || this.held || !this.unsaved || !this.deps.allowed()) return;
    const now = this.now();
    const delay = autosaveDelay({
      now,
      lastEditAt: this.lastEditAt,
      firstUnsavedAt: this.firstUnsavedAt ?? now,
      toDevice: this.toDevice(),
      failures: this.failures,
    });
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.save();
    }, delay);
  }

  /** Keeps unsaved text where a closed or crashed tab leaves it for the next visit. */
  writeDraft({ closing = false } = {}) {
    if (this.draftTimer !== null) this.clearTimer(this.draftTimer);
    this.draftTimer = null;
    const draft = this.unsaved && !this.held ? this.copy() : null;
    // From here another tab may send it: should this page come back, it's our own text.
    if (draft && closing) this.noteSent(draft.content);
    this.deps.keepDraft(this.classId, draft, closing);
  }

  hasUnsaved(): boolean {
    return this.unsaved;
  }

  /** The student left the page (or signs out): save now instead of waiting. */
  async leave(): Promise<void> {
    if (!this.hasText() && this.dirty) {
      // Cleared notes are never saved by themselves: show the saved ones next time.
      this.replace(this.base?.content ?? "", false);
      this.schedule();
      this.emit();
      return;
    }
    this.writeDraft();
    await this.save();
  }

  /** Deletes the notes with `del`, with no save running or starting meanwhile. */
  async remove(del: () => Promise<void>): Promise<void> {
    this.held = true;
    this.stopTimer();
    try {
      while (this.running) await this.running;
      await del();
      this.base = null;
      this.waiting = null;
      this.sent = [];
      this.deviceText = null;
      this.firstUnsavedAt = null;
      this.savedHere = false;
      this.replace("", false);
      this.deps.onDeleted(this.classId);
    } catch (err) {
      // Not deleted. The queued copy may be gone though, so save the text again if it differs.
      this.deviceText = null;
      throw err;
    } finally {
      this.held = false;
      this.schedule();
      this.writeDraft();
      this.emit();
    }
  }

  /** Signed out: nothing here is saved any more. */
  abandon() {
    this.abandoned = true;
    this.stopTimer();
    this.writeDraft();
  }
}

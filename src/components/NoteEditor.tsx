import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import {
  createDocument,
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Color, FontSize, TextStyle } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import { FloatingNoteTools, InlineNoteToolbar } from "@/components/class/NoteToolbar";
import { cn } from "@/lib/utils";
import { changeTo } from "@/lib/editor-sync";
import { toEditorHtml } from "@/lib/note-format";
import type { EditorHandle } from "@/lib/typed-notes-saver";

/** The document schema used by the editor (also used to export notes to Word/PDF). */
export function noteContentExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
    }),
    TextStyle,
    Color,
    FontSize,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    TaskList,
    TaskItem.configure({ nested: true }),
  ];
}

/** The editor's text as it is saved: empty when there is nothing in it. */
const htmlOf = (editor: Editor) => (editor.isEmpty ? "" : editor.getHTML());
/** The editor adds an empty line after a closing list or heading by itself. */
const withoutBlankEnd = (html: string) => html.replace(/(<p><\/p>)+$/, "");

/**
 * Replaces the document, changing only what differs. `undoable`: Ctrl+Z may take it back (not a
 * loaded note, nor what another device typed). Text from outside moves neither the cursor nor
 * what is on screen.
 */
function applyHtml(editor: Editor, html: string, undoable: boolean) {
  const content = toEditorHtml(html);
  try {
    const next = createDocument(content, editor.schema);
    if (editor.state.doc.eq(next)) return;
    const tr = changeTo(editor.state, next);
    if (tr) {
      const keepScroll = scrollKeeper(editor);
      editor.view.dispatch(tr.setMeta("preventUpdate", true).setMeta("addToHistory", undoable));
      keepScroll();
      return;
    }
  } catch (err) {
    console.warn("[note-editor] replacing the whole text", err);
  }
  editor.commands.setContent(content, { emitUpdate: false });
}

/** Remembers where the cursor, or the text at the top, is on screen; the result puts it back. */
function scrollKeeper(editor: Editor): () => void {
  const { dom } = editor.view;
  const box = dom.closest<HTMLElement>("[data-testid=note-scroll]");
  if (!box) return () => {};
  const view = box.getBoundingClientRect();
  const cursor = () => {
    try {
      return editor.view.coordsAtPos(editor.state.selection.head).top;
    } catch {
      return -1;
    }
  };
  const before = cursor();
  if (editor.isFocused && before >= view.top && before < view.bottom)
    return () => {
      box.scrollTop += cursor() - before;
    };
  if (box.scrollTop === 0) return () => {};
  const shown = [...dom.children]
    .map((el) => ({ el, rect: el.getBoundingClientRect() }))
    .filter(({ rect }) => rect.bottom > view.top && rect.top < view.bottom);
  return () => {
    const same = shown.find(({ el }) => el.isConnected);
    if (same) box.scrollTop += same.el.getBoundingClientRect().top - same.rect.top;
  };
}

/** Longer than this without a key, and the word counts as finished (phones keep it "open"). */
const COMPOSING_IDLE_MS = 2_000;

const lastComposed = new WeakMap<Editor, number>();
const composed = (editor: Editor) => void lastComposed.set(editor, Date.now());

/** Resolves when the word being composed may be finished; null when there is none. */
function compositionEnd(editor: Editor): Promise<void> | null {
  const idleAt = (lastComposed.get(editor) ?? 0) + COMPOSING_IDLE_MS;
  if (!editor.view.composing || Date.now() >= idleAt) return null;
  const { dom } = editor.view;
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      dom.removeEventListener("compositionend", ended);
      resolve();
    };
    // The editor reads the finished word just after the event.
    const ended = () => void setTimeout(done, 60);
    const timer = setTimeout(done, idleAt - Date.now());
    dom.addEventListener("compositionend", ended);
  });
}

type Props = {
  /** The text to open with. Later changes from outside go through `ref`. */
  value: string;
  onChange: (html: string) => void;
  ref?: Ref<EditorHandle>;
  placeholder?: string;
  /** On desktop, grow to fill the parent's remaining height instead of a fixed height. */
  fill?: boolean;
  /** Full screen: larger text in a comfortable line length, tools in the floating toolbar. */
  fullScreen?: boolean;
  /** Full screen: the box in the floating toolbar for the formatting tools. */
  toolbarSlot?: HTMLElement | null;
};

export function NoteEditor({
  value,
  onChange,
  placeholder,
  fill,
  fullScreen,
  toolbarSlot,
  ref,
}: Props) {
  // The text last put in from outside, and how the editor writes that same text.
  const loaded = useRef({ value, html: "" });
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      ...noteContentExtensions(),
      Placeholder.configure({ placeholder: placeholder ?? "Start typing…" }),
      CharacterCount,
    ],
    content: toEditorHtml(value),
    editorProps: {
      attributes: {
        class: "note-doc min-h-full px-5 py-4 focus:outline-none",
        spellcheck: "true",
        "aria-label": "Note editor",
      },
    },
    onCreate: ({ editor }) => {
      editor.view.dom.addEventListener("compositionstart", () => composed(editor));
      editor.view.dom.addEventListener("compositionupdate", () => composed(editor));
    },
    onUpdate: ({ editor }) => {
      const html = htmlOf(editor);
      // Only written differently (or typed and undone): the same text, nothing to save.
      const same = withoutBlankEnd(html) === withoutBlankEnd(loaded.current.html);
      onChange(same ? loaded.current.value : html);
    },
  });

  // Text from outside (note loaded, transcript added) goes in at once, not on a later render:
  // a key pressed in between can't bring back the old text, nor be lost itself.
  const apply = useRef((html: string, undoable: boolean) => {
    void html;
    void undoable;
  });
  apply.current = (html, undoable) => {
    if (!editor || editor.isDestroyed) return;
    applyHtml(editor, html, undoable);
    loaded.current = { value: html, html: htmlOf(editor) };
  };
  useImperativeHandle(
    ref,
    () => ({
      apply: (html, undoable) => apply.current(html, undoable),
      composing: () => composing.current(),
    }),
    [],
  );
  const composing = useRef<() => Promise<void> | null>(() => null);
  composing.current = () => (editor && !editor.isDestroyed ? compositionEnd(editor) : null);

  // The editor was created after the first render: it may have missed text that came since.
  useEffect(() => {
    apply.current(value, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  // Full screen: when the room changes (on-screen keyboard, turning the tablet), keep the line
  // that is being written in sight.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroller.current;
    if (!fullScreen || !editor || !box) return;
    const watch = new ResizeObserver(() => {
      if (editor.isDestroyed || !editor.isFocused) return;
      const caret = editor.view.coordsAtPos(editor.state.selection.head);
      const { top, bottom } = box.getBoundingClientRect();
      if (caret.bottom > bottom - 16) box.scrollTop += caret.bottom - bottom + 32;
      else if (caret.top < top + 16) box.scrollTop -= top - caret.top + 32;
    });
    watch.observe(box);
    return () => watch.disconnect();
  }, [fullScreen, editor]);

  return (
    // Fixed-height document: the toolbar and word count stay put, only the text scrolls.
    <div
      className={cn(
        "flex h-[clamp(420px,62vh,760px)] flex-col overflow-hidden bg-background",
        fill && "lg:h-auto lg:min-h-0 lg:flex-1",
        fullScreen && "h-auto min-h-0 flex-1",
      )}
    >
      <div className="shrink-0">
        {fullScreen ? (
          editor && toolbarSlot && <FloatingNoteTools editor={editor} slot={toolbarSlot} />
        ) : editor ? (
          <InlineNoteToolbar editor={editor} />
        ) : (
          <div className="h-11 border-b border-border max-sm:h-12 pointer-coarse:h-12" />
        )}
      </div>
      <div
        className={cn(
          "min-h-0 flex-1 cursor-text overflow-y-auto overscroll-contain [overflow-anchor:none]",
          fullScreen && "note-full-screen",
        )}
        ref={scroller}
        data-testid="note-scroll"
        onMouseDown={(e) => {
          // Clicking the empty area below the text puts the caret at the end.
          if (e.target === e.currentTarget && editor) {
            e.preventDefault();
            editor.commands.focus("end");
          }
        }}
      >
        <EditorContent editor={editor} />
      </div>
      {editor && !fullScreen && (
        <div className="shrink-0">
          <WordCount editor={editor} />
        </div>
      )}
    </div>
  );
}

function WordCount({ editor }: { editor: Editor }) {
  const words = useEditorState({
    editor,
    selector: ({ editor: e }) => e.storage.characterCount.words() as number,
  });
  return (
    <div className="px-4 pb-1.5 text-right text-xs leading-4 text-muted-foreground">
      {words} word{words === 1 ? "" : "s"}
    </div>
  );
}

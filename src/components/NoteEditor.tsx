import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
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
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline as UnderlineIcon,
  Undo2,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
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
};

const TEXT_COLORS = [
  "#000000",
  "#434343",
  "#666666",
  "#999999",
  "#dc2626",
  "#ea580c",
  "#d97706",
  "#16a34a",
  "#0d9488",
  "#2563eb",
  "#7c3aed",
  "#db2777",
];
const HIGHLIGHTS = ["#fef08a", "#bbf7d0", "#bfdbfe", "#fbcfe8", "#fed7aa", "#e9d5ff"];
const FONT_SIZES = ["12", "14", "16", "18", "20", "24", "30", "36"];

export function NoteEditor({ value, onChange, placeholder, fill, ref }: Props) {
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

  return (
    // Fixed-height document: the toolbar and word count stay put, only the text scrolls.
    <div
      className={cn(
        "mt-3 flex h-[clamp(420px,62vh,760px)] flex-col overflow-hidden rounded-lg border border-border bg-background",
        fill && "lg:h-auto lg:min-h-[320px] lg:flex-1",
      )}
    >
      <div className="shrink-0">
        {editor ? (
          <Toolbar editor={editor} />
        ) : (
          <div className="h-11 border-b border-border bg-muted/40" />
        )}
      </div>
      <div
        className="min-h-0 flex-1 cursor-text overflow-y-auto overscroll-contain [overflow-anchor:none]"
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
      {editor && (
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
    <div className="border-t border-border bg-muted/30 px-4 py-1.5 text-right text-xs text-muted-foreground">
      {words} word{words === 1 ? "" : "s"}
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      block: e.isActive("heading", { level: 1 })
        ? "h1"
        : e.isActive("heading", { level: 2 })
          ? "h2"
          : e.isActive("heading", { level: 3 })
            ? "h3"
            : "p",
      fontSize: ((e.getAttributes("textStyle")["fontSize"] as string | undefined) ?? "").replace(
        "px",
        "",
      ),
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      color: (e.getAttributes("textStyle")["color"] as string | undefined) ?? "",
      highlight: e.isActive("highlight"),
      link: e.isActive("link"),
      align: e.isActive({ textAlign: "center" })
        ? "center"
        : e.isActive({ textAlign: "right" })
          ? "right"
          : e.isActive({ textAlign: "justify" })
            ? "justify"
            : "left",
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      task: e.isActive("taskList"),
      quote: e.isActive("blockquote"),
      inList: e.isActive("listItem") || e.isActive("taskItem"),
    }),
  });

  const chain = () => editor.chain().focus();
  const listItemType = s.task ? "taskItem" : "listItem";

  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="flex flex-wrap items-center gap-0.5 border-b border-border bg-muted/40 px-2 py-1.5 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:overscroll-x-contain max-sm:[scrollbar-width:thin] max-sm:[&>*]:shrink-0"
    >
      <Tool label="Undo (Ctrl+Z)" onClick={() => chain().undo().run()} disabled={!s.canUndo}>
        <Undo2 />
      </Tool>
      <Tool label="Redo (Ctrl+Y)" onClick={() => chain().redo().run()} disabled={!s.canRedo}>
        <Redo2 />
      </Tool>
      <Divider />

      <select
        aria-label="Text style"
        className="h-8 rounded-md border border-transparent bg-transparent px-2 text-sm max-sm:h-10 max-sm:text-base hover:bg-accent focus:border-ring focus:outline-none"
        value={s.block}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "p") chain().setParagraph().run();
          else
            chain()
              .setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 })
              .run();
        }}
      >
        <option value="p">Normal text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>

      <select
        aria-label="Font size"
        className="h-8 w-[4.25rem] rounded-md border border-transparent bg-transparent px-1 text-sm max-sm:h-10 max-sm:w-[4.75rem] max-sm:text-base hover:bg-accent focus:border-ring focus:outline-none"
        value={s.fontSize}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) chain().unsetFontSize().run();
          else chain().setFontSize(`${v}px`).run();
        }}
      >
        <option value="">Size</option>
        {FONT_SIZES.map((size) => (
          <option key={size} value={size}>
            {size}
          </option>
        ))}
      </select>
      <Divider />

      <Tool label="Bold (Ctrl+B)" active={s.bold} onClick={() => chain().toggleBold().run()}>
        <Bold />
      </Tool>
      <Tool label="Italic (Ctrl+I)" active={s.italic} onClick={() => chain().toggleItalic().run()}>
        <Italic />
      </Tool>
      <Tool
        label="Underline (Ctrl+U)"
        active={s.underline}
        onClick={() => chain().toggleUnderline().run()}
      >
        <UnderlineIcon />
      </Tool>
      <Tool label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()}>
        <Strikethrough />
      </Tool>

      <Swatches
        editor={editor}
        label="Text color"
        icon={<Baseline style={{ color: s.color || undefined }} />}
        colors={TEXT_COLORS}
        onPick={(c) => chain().setColor(c).run()}
        onClear={() => chain().unsetColor().run()}
        clearLabel="Default color"
      />
      <Swatches
        editor={editor}
        label="Highlight color"
        icon={<Highlighter />}
        active={s.highlight}
        colors={HIGHLIGHTS}
        onPick={(c) => chain().setHighlight({ color: c }).run()}
        onClear={() => chain().unsetHighlight().run()}
        clearLabel="No highlight"
      />
      <LinkTool editor={editor} active={s.link} />
      <Divider />

      <Tool
        label="Align left"
        active={s.align === "left"}
        onClick={() => chain().setTextAlign("left").run()}
      >
        <AlignLeft />
      </Tool>
      <Tool
        label="Align center"
        active={s.align === "center"}
        onClick={() => chain().setTextAlign("center").run()}
      >
        <AlignCenter />
      </Tool>
      <Tool
        label="Align right"
        active={s.align === "right"}
        onClick={() => chain().setTextAlign("right").run()}
      >
        <AlignRight />
      </Tool>
      <Tool
        label="Justify"
        active={s.align === "justify"}
        onClick={() => chain().setTextAlign("justify").run()}
      >
        <AlignJustify />
      </Tool>
      <Divider />

      <Tool
        label="Bulleted list"
        active={s.bullet}
        onClick={() => chain().toggleBulletList().run()}
      >
        <List />
      </Tool>
      <Tool
        label="Numbered list"
        active={s.ordered}
        onClick={() => chain().toggleOrderedList().run()}
      >
        <ListOrdered />
      </Tool>
      <Tool label="Checklist" active={s.task} onClick={() => chain().toggleTaskList().run()}>
        <ListChecks />
      </Tool>
      <Tool
        label="Decrease indent"
        disabled={!s.inList}
        onClick={() => chain().liftListItem(listItemType).run()}
      >
        <IndentDecrease />
      </Tool>
      <Tool
        label="Increase indent"
        disabled={!s.inList}
        onClick={() => chain().sinkListItem(listItemType).run()}
      >
        <IndentIncrease />
      </Tool>
      <Divider />

      <Tool label="Quote" active={s.quote} onClick={() => chain().toggleBlockquote().run()}>
        <Quote />
      </Tool>
      <Tool label="Horizontal line" onClick={() => chain().setHorizontalRule().run()}>
        <Minus />
      </Tool>
      <Tool label="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().run()}>
        <RemoveFormatting />
      </Tool>
    </div>
  );
}

function Tool({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 w-8 max-sm:h-10 max-sm:w-10 items-center justify-center rounded-md text-foreground/80 transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-4",
        active && "bg-primary/10 text-primary",
      )}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />;
}

function Swatches({
  editor,
  label,
  icon,
  active,
  colors,
  onPick,
  onClear,
  clearLabel,
}: {
  editor: Editor;
  label: string;
  icon: ReactNode;
  active?: boolean;
  colors: string[];
  onPick: (color: string) => void;
  onClear: () => void;
  clearLabel: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={label}
          aria-label={label}
          onMouseDown={(e) => e.preventDefault()}
          className={cn(
            "inline-flex h-8 w-8 max-sm:h-10 max-sm:w-10 items-center justify-center rounded-md text-foreground/80 hover:bg-accent [&_svg]:size-4",
            active && "bg-primary/10 text-primary",
          )}
        >
          {icon}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-auto p-2"
        // Keep keyboard focus in the document the whole time: opening, picking and
        // closing the palette never move the caret, so no keystrokes are lost.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <div className="grid grid-cols-6 gap-1.5">
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`${label} ${c}`}
              title={c}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(c);
                setOpen(false);
              }}
              className="h-6 w-6 rounded-full border border-border transition-transform hover:scale-110"
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onClear();
            setOpen(false);
          }}
          className="mt-2 w-full rounded-md px-2 py-1 text-left text-xs text-muted-foreground hover:bg-accent"
        >
          {clearLabel}
        </button>
      </PopoverContent>
    </Popover>
  );
}

function LinkTool({ editor, active }: { editor: Editor; active: boolean }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setUrl((editor.getAttributes("link")["href"] as string | undefined) ?? "");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Insert link"
          aria-label="Insert link"
          onMouseDown={(e) => e.preventDefault()}
          className={cn(
            "inline-flex h-8 w-8 max-sm:h-10 max-sm:w-10 items-center justify-center rounded-md text-foreground/80 hover:bg-accent [&_svg]:size-4",
            active && "bg-primary/10 text-primary",
          )}
        >
          <Link2 />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-72 p-3"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          editor.commands.focus();
        }}
      >
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const href = url.trim();
            const c = editor.chain().focus().extendMarkRange("link");
            if (href) c.setLink({ href }).run();
            else c.unsetLink().run();
            setOpen(false);
          }}
        >
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste a link"
            className="h-8"
            autoFocus
          />
          <Button type="submit" size="sm">
            Apply
          </Button>
        </form>
        {active && (
          <button
            type="button"
            className="mt-2 text-xs text-destructive hover:underline"
            onClick={() => {
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
              setOpen(false);
            }}
          >
            Remove link
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

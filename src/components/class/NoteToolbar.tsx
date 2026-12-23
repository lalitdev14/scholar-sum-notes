import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  ChevronDown,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  MoreHorizontal,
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
import { Line, useToolbarMenuSide } from "@/components/class/FloatingToolbar";
import { cn } from "@/lib/utils";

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

/** One formatting button; bigger for fingers. */
const TOOL =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-foreground/80 transition-colors hover:bg-accent hover:text-foreground max-sm:h-10 max-sm:w-10 pointer-coarse:h-10 pointer-coarse:w-10 [&_svg]:size-4";
/** 16 px text on touch devices: smaller, and iPads and iPhones zoom the page in on focus. */
const SELECT =
  // No list arrow of the browser's own: Safari would draw the whole thing as a grey button.
  "h-8 appearance-none rounded-md border border-transparent bg-transparent text-sm hover:bg-accent focus:border-ring focus:outline-none max-sm:h-10 max-sm:text-base pointer-coarse:h-10 pointer-coarse:text-base";

function PlainSelect({ children }: { children: ReactNode }) {
  return (
    <span className="relative inline-flex shrink-0 items-center">
      {children}
      <ChevronDown
        className="pointer-events-none absolute right-1.5 !size-3.5 text-muted-foreground"
        aria-hidden
      />
    </span>
  );
}

/** Every formatting tool of the typed notes, by name, for the toolbars to arrange. */
function useNoteTools(editor: Editor) {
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
  return {
    undo: () => (
      <Tool label="Undo (Ctrl+Z)" onClick={() => chain().undo().run()} disabled={!s.canUndo}>
        <Undo2 />
      </Tool>
    ),
    redo: () => (
      <Tool label="Redo (Ctrl+Y)" onClick={() => chain().redo().run()} disabled={!s.canRedo}>
        <Redo2 />
      </Tool>
    ),
    bold: () => (
      <Tool label="Bold (Ctrl+B)" active={s.bold} onClick={() => chain().toggleBold().run()}>
        <Bold />
      </Tool>
    ),
    italic: () => (
      <Tool label="Italic (Ctrl+I)" active={s.italic} onClick={() => chain().toggleItalic().run()}>
        <Italic />
      </Tool>
    ),
    underline: () => (
      <Tool
        label="Underline (Ctrl+U)"
        active={s.underline}
        onClick={() => chain().toggleUnderline().run()}
      >
        <UnderlineIcon />
      </Tool>
    ),
    strike: () => (
      <Tool label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()}>
        <Strikethrough />
      </Tool>
    ),
    alignLeft: () => (
      <Tool
        label="Align left"
        active={s.align === "left"}
        onClick={() => chain().setTextAlign("left").run()}
      >
        <AlignLeft />
      </Tool>
    ),
    alignCenter: () => (
      <Tool
        label="Align center"
        active={s.align === "center"}
        onClick={() => chain().setTextAlign("center").run()}
      >
        <AlignCenter />
      </Tool>
    ),
    alignRight: () => (
      <Tool
        label="Align right"
        active={s.align === "right"}
        onClick={() => chain().setTextAlign("right").run()}
      >
        <AlignRight />
      </Tool>
    ),
    alignJustify: () => (
      <Tool
        label="Justify"
        active={s.align === "justify"}
        onClick={() => chain().setTextAlign("justify").run()}
      >
        <AlignJustify />
      </Tool>
    ),
    bullets: () => (
      <Tool
        label="Bulleted list"
        active={s.bullet}
        onClick={() => chain().toggleBulletList().run()}
      >
        <List />
      </Tool>
    ),
    numbers: () => (
      <Tool
        label="Numbered list"
        active={s.ordered}
        onClick={() => chain().toggleOrderedList().run()}
      >
        <ListOrdered />
      </Tool>
    ),
    checklist: () => (
      <Tool label="Checklist" active={s.task} onClick={() => chain().toggleTaskList().run()}>
        <ListChecks />
      </Tool>
    ),
    outdent: () => (
      <Tool
        label="Decrease indent"
        disabled={!s.inList}
        onClick={() => chain().liftListItem(listItemType).run()}
      >
        <IndentDecrease />
      </Tool>
    ),
    indent: () => (
      <Tool
        label="Increase indent"
        disabled={!s.inList}
        onClick={() => chain().sinkListItem(listItemType).run()}
      >
        <IndentIncrease />
      </Tool>
    ),
    quote: () => (
      <Tool label="Quote" active={s.quote} onClick={() => chain().toggleBlockquote().run()}>
        <Quote />
      </Tool>
    ),
    line: () => (
      <Tool label="Horizontal line" onClick={() => chain().setHorizontalRule().run()}>
        <Minus />
      </Tool>
    ),
    clear: () => (
      <Tool label="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().run()}>
        <RemoveFormatting />
      </Tool>
    ),
    style: () => (
      <PlainSelect>
        <select
          aria-label="Text style"
          className={cn(SELECT, "w-[7.75rem] pl-2 pr-6 max-sm:pl-1")}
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
      </PlainSelect>
    ),
    // The same as a small menu: a tablet's own list would close the on-screen keyboard.
    styleMenu: () => (
      <StyleMenu
        block={s.block}
        onPick={(level) =>
          level === 0 ? chain().setParagraph().run() : chain().setHeading({ level }).run()
        }
      />
    ),
    size: () => (
      <PlainSelect>
        <select
          aria-label="Font size"
          className={cn(
            SELECT,
            "w-[4.25rem] pl-1.5 pr-5 max-sm:w-[4.75rem] pointer-coarse:w-[4.75rem]",
          )}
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
      </PlainSelect>
    ),
    color: () => (
      <Swatches
        editor={editor}
        label="Text color"
        icon={<Baseline style={{ color: s.color || undefined }} />}
        colors={TEXT_COLORS}
        onPick={(c) => chain().setColor(c).run()}
        onClear={() => chain().unsetColor().run()}
        clearLabel="Default color"
      />
    ),
    highlight: () => (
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
    ),
    link: () => <LinkTool editor={editor} active={s.link} />,
  } satisfies Record<string, () => ReactNode>;
}

type ToolId = keyof ReturnType<typeof useNoteTools>;
type Group = readonly ToolId[];

const UNDO: Group = ["undo", "redo"];
const LISTS: Group = ["bullets", "numbers", "checklist"];
const REST: readonly Group[] = [
  ["size", "strike", "color", "link"],
  ["alignLeft", "alignCenter", "alignRight", "alignJustify"],
  ["outdent", "indent"],
  ["quote", "line", "clear"],
];

/**
 * What fits on the first row at this width; the groups left out are the first ones under "More
 * formatting". Widths are the sums of the tools' sizes above.
 */
function arrange(
  width: number,
  big: boolean,
): { first: readonly Group[]; moved: readonly Group[] } {
  const [all, noLists, noMarks] = big ? [600, 464, 336] : [520, 408, 336];
  if (width >= all)
    return {
      first: [UNDO, ["style"], ["bold", "italic", "underline", "highlight"], LISTS],
      moved: [],
    };
  if (width >= noLists)
    return {
      first: [UNDO, ["style"], ["bold", "italic", "underline", "highlight"]],
      moved: [LISTS],
    };
  if (width >= noMarks)
    return {
      first: [UNDO, ["style"], ["bold", "italic"]],
      moved: [["underline", "highlight"], LISTS],
    };
  return { first: [UNDO, ["style"]], moved: [["bold", "italic", "underline", "highlight"], LISTS] };
}

const MORE_KEY = "lectureloop:more-formatting";
const isPhone = () => window.matchMedia("(max-width: 639px)").matches;

/** Whether "More formatting" is open, remembered on this device (phones start with it closed). */
function useMoreOpen() {
  const [open, setOpen] = useState(() => {
    try {
      return !isPhone() && localStorage.getItem(MORE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setOpen(!open);
    if (isPhone()) return;
    try {
      localStorage.setItem(MORE_KEY, open ? "0" : "1");
    } catch {
      /* private mode */
    }
  };
  return [open, toggle] as const;
}

/** The formatting row above the typed notes, with a second row under "More formatting". */
export function InlineNoteToolbar({ editor }: { editor: Editor }) {
  const tools = useNoteTools(editor);
  const [open, toggle] = useMoreOpen();
  const barRef = useRef<HTMLDivElement>(null);
  const [{ width, big, phone }, setFit] = useState({ width: 600, big: false, phone: false });

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const coarse = window.matchMedia("(pointer: coarse)");
    const measure = () => {
      if (bar.clientWidth === 0) return; // another tab is open
      const phone = isPhone();
      const next = { width: bar.clientWidth, big: phone || coarse.matches, phone };
      setFit((f) => (f.width === next.width && f.big === next.big && f.phone === phone ? f : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    coarse.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      coarse.removeEventListener("change", measure);
    };
  }, []);

  const { first, moved } = arrange(width, big);
  const groups = (list: readonly Group[]) =>
    list.map((group, i) => (
      <div key={group[0]} className="flex shrink-0 items-center gap-0.5">
        {i > 0 && !phone && <Divider />}
        {group.map((id) => (
          <Fragment key={id}>{tools[id]()}</Fragment>
        ))}
      </div>
    ));

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Formatting"
      className="flex flex-wrap items-center border-b border-border px-2 py-1.5 max-sm:flex-nowrap max-sm:px-1 max-sm:py-1 pointer-coarse:py-1"
    >
      {/* Phones have one row: "More formatting" swaps what is in it. */}
      {!(phone && open) && (
        <div className="flex min-w-0 flex-1 items-center gap-0.5">{groups(first)}</div>
      )}
      {open && (
        <div
          id="more-formatting"
          role="group"
          aria-label="More formatting"
          className={cn(
            "flex min-w-0 items-center gap-0.5",
            phone
              ? "flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
              : "order-last mt-1 basis-full flex-wrap",
          )}
        >
          {groups([...moved, ...REST])}
        </div>
      )}
      <button
        type="button"
        className={cn(TOOL, open && "bg-primary/10 text-primary")}
        title={open ? "Less formatting" : "More formatting"}
        aria-label="More formatting"
        aria-expanded={open}
        aria-controls="more-formatting"
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
        data-testid="more-formatting"
      >
        <ChevronDown
          className={cn("transition-transform motion-reduce:transition-none", open && "rotate-180")}
        />
      </button>
    </div>
  );
}

const STYLES = [
  [0, "Normal text", "text-sm"],
  [1, "Heading 1", "text-xl font-semibold"],
  [2, "Heading 2", "text-lg font-semibold"],
  [3, "Heading 3", "text-base font-semibold"],
] as const;

function StyleMenu({ block, onPick }: { block: string; onPick: (level: 0 | 1 | 2 | 3) => void }) {
  const side = useToolbarMenuSide();
  const [open, setOpen] = useState(false);
  const now = STYLES.find(([level]) => (level === 0 ? "p" : `h${level}`) === block) ?? STYLES[0];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-tool
          title={`Text style: ${now[1]}`}
          aria-label={`Text style: ${now[1]}`}
          onMouseDown={(e) => e.preventDefault()}
          className={cn(TOOL, "w-auto gap-0.5 px-1.5 text-sm font-medium")}
        >
          Aa
          <ChevronDown className="!size-3 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent side={side} className="w-48 p-1" {...keepFocusInText}>
        {STYLES.map(([level, name, look]) => (
          <button
            key={level}
            type="button"
            aria-pressed={level === now[0]}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onPick(level);
              setOpen(false);
            }}
            className={cn(
              "flex min-h-11 w-full items-center rounded-md px-3 text-left hover:bg-muted",
              look,
              level === now[0] && "bg-primary/10 text-primary",
            )}
          >
            {name}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Opened with a pointer, a small panel leaves the caret (and a tablet's keyboard) alone. Opened
 * with the keyboard it takes the focus as usual, so its buttons can be reached.
 */
const keepFocusInText = {
  onOpenAutoFocus: (e: Event) => {
    if (document.activeElement?.closest(".ProseMirror")) e.preventDefault();
  },
};

/** Full screen: the same tools in the floating toolbar, the rarer ones under "More formatting". */
export function FloatingNoteTools({ editor, slot }: { editor: Editor; slot: HTMLElement }) {
  const tools = useNoteTools(editor);
  const side = useToolbarMenuSide();
  const main: readonly Group[] = [
    UNDO,
    ["styleMenu"],
    ["bold", "italic", "underline", "highlight"],
    LISTS,
  ];
  return createPortal(
    <>
      {main.map((group, i) => (
        <div key={group[0]} data-group className="flex shrink-0 items-center gap-0.5">
          {i > 0 && <Line />}
          {group.map((id) => (
            <Fragment key={id}>{tools[id]()}</Fragment>
          ))}
        </div>
      ))}
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-tool
            title="More formatting"
            aria-label="More formatting"
            onMouseDown={(e) => e.preventDefault()}
            className={TOOL}
            data-testid="more-formatting"
          >
            <MoreHorizontal />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side={side}
          className="w-auto max-w-[calc(100vw-1rem)] space-y-1 p-2 pointer-coarse:[&_button]:h-11 pointer-coarse:[&_button]:min-w-11"
          aria-label="More formatting"
          {...keepFocusInText}
        >
          {REST.map((group) => (
            <div key={group[0]} className="flex items-center gap-0.5">
              {group.map((id) => (
                <Fragment key={id}>{tools[id]()}</Fragment>
              ))}
            </div>
          ))}
        </PopoverContent>
      </Popover>
    </>,
    slot,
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
      data-tool
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        TOOL,
        "disabled:pointer-events-none disabled:opacity-35",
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
          className={cn(TOOL, active && "bg-primary/10 text-primary")}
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
          className={cn(TOOL, active && "bg-primary/10 text-primary")}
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

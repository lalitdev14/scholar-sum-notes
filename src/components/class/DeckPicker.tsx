import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MENU_ROW, useMenuAction } from "@/components/class/menu-action";
import { cn } from "@/lib/utils";

type PickerDeck = {
  id: string;
  title: string;
  file_name: string;
  shared?: { sharedBy: string; lecture_date: string | null } | undefined;
};

/** Marks a deck shared with the whole class. */
export function ClassBadge() {
  return (
    <span
      className="ml-1.5 inline-flex shrink-0 items-center rounded bg-primary/10 px-1.5 py-px align-middle text-[0.65rem] font-semibold uppercase tracking-wide text-primary"
      data-testid="class-badge"
    >
      Class
    </span>
  );
}

/** "Shared by a classmate · lecture 9/14/2026" */
export function sharedByText(shared: { sharedBy: string; lecture_date: string | null }) {
  return shared.lecture_date
    ? `${shared.sharedBy} · lecture ${new Date(`${shared.lecture_date}T12:00:00`).toLocaleDateString()}`
    : shared.sharedBy;
}

/** The open deck's name: plain text for one deck, a menu with the full names for more. */
export function DeckPicker({
  decks,
  current,
  onPick,
  className,
}: {
  decks: PickerDeck[];
  current: PickerDeck;
  onPick: (id: string) => void;
  className?: string;
}) {
  const menu = useMenuAction();
  const name = (
    <>
      <span className="truncate">{current.title || current.file_name}</span>
      {current.shared && <ClassBadge />}
    </>
  );
  if (decks.length < 2)
    return (
      <p
        className={cn("flex min-w-0 items-center px-1 text-sm text-muted-foreground", className)}
        title={current.title || current.file_name}
        data-testid="deck-name"
      >
        {name}
      </p>
    );
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-8 min-w-0 items-center rounded-md px-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted max-lg:h-10",
            className,
          )}
          title={current.title || current.file_name}
          aria-label={`Slide deck: ${current.title || current.file_name}${current.shared ? " (class)" : ""}. Choose another`}
          data-testid="deck-picker"
        >
          {name}
          <ChevronDown className="ml-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-80 max-w-[calc(100vw-1rem)]"
        {...menu.contentProps}
      >
        <DropdownMenuRadioGroup value={current.id} onValueChange={onPick} aria-label="Slide decks">
          {decks.map((deck) => (
            <DropdownMenuRadioItem key={deck.id} value={deck.id} className={MENU_ROW}>
              <span className="min-w-0">
                <span className="break-words">{deck.title || deck.file_name}</span>
                {deck.shared && <ClassBadge />}
                {deck.shared && (
                  <span className="block text-xs text-muted-foreground">
                    {sharedByText(deck.shared)}
                  </span>
                )}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BookOpen,
  FileText,
  FolderOpen,
  Loader2,
  Mic,
  PenLine,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { readDeviceCopies, useOnline } from "@/lib/offline/engine";
import { isNetworkError } from "@/lib/offline/outbox";
import { isOffline } from "@/lib/offline/session";
import {
  GROUP_CAP,
  GROUP_LABELS,
  MIN_QUERY,
  TAB_FOR_KIND,
  isSearchable,
  normalizeQuery,
  type Marked,
  type SearchGroup,
  type SearchKind,
  type SearchResult,
} from "@/lib/search";
import { searchMyNotes } from "@/lib/search.functions";
import { buildDeviceLibrary, searchDevice, type DeviceLibrary } from "@/lib/search-offline";

export type SearchDialogProps = { open: boolean; onOpenChange: (open: boolean) => void };

/** The chosen row keeps the grey excerpt readable (the usual accent colour is orange). */
const ITEM =
  "cursor-pointer gap-3 py-2.5 data-[selected=true]:bg-muted data-[selected=true]:text-foreground data-[selected=true]:ring-1 data-[selected=true]:ring-inset data-[selected=true]:ring-primary/50";

const DEBOUNCE_MS = 250;

const ICONS: Record<SearchKind, LucideIcon> = {
  class: BookOpen,
  note: FileText,
  summary: Sparkles,
  handwriting: PenLine,
  transcript: Mic,
};

const PAGES = [
  { label: "My subjects", to: "/dashboard", words: "dashboard classes" },
  { label: "My notes", to: "/notes", words: "library folders pdf studio" },
  { label: "Reminders", to: "/", hash: "reminders", words: "notifications" },
  { label: "Profile", to: "/profile", words: "account settings name photo" },
  { label: "Plans", to: "/plans", words: "pro free upgrade" },
  { label: "Feedback", to: "/feedback", words: "help contact" },
] as const;

/** Text with its matches highlighted. React escapes it, so markup in a note shows as typed. */
function MarkedText({ value }: { value: Marked }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const [s, e] of value.ranges) {
    if (s > at) out.push(value.text.slice(at, s));
    out.push(
      <mark key={s} className="rounded-sm bg-amber-200 text-black dark:bg-amber-300">
        {value.text.slice(s, e)}
      </mark>,
    );
    at = e;
  }
  out.push(value.text.slice(at));
  return <>{out}</>;
}

type Found = { groups: SearchGroup[]; from: "server" | "device" | "device-fallback" };

export function SearchDialog({ open, onOpenChange }: SearchDialogProps) {
  const navigated = useRef(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-search-dialog=""
        data-testid="search-dialog"
        className="top-[max(0.75rem,env(safe-area-inset-top))] flex max-h-[min(36rem,calc(100dvh-1.5rem))] max-w-2xl translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:top-[10vh] sm:max-h-[min(36rem,80dvh)]"
        onOpenAutoFocus={() => (navigated.current = false)}
        // After opening a result, focus belongs to the page that was opened.
        onCloseAutoFocus={(e) => navigated.current && e.preventDefault()}
      >
        <DialogTitle className="sr-only">Search my notes</DialogTitle>
        <DialogDescription className="sr-only">
          Finds a word in your own classes, notes, summaries, handwriting and transcripts. Use the
          arrow keys to choose a result and Enter to open it.
        </DialogDescription>
        <SearchPanel
          onNavigate={() => {
            navigated.current = true;
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so every search starts empty. */
function SearchPanel({ onNavigate }: { onNavigate: () => void }) {
  const navigate = useNavigate();
  const online = useOnline();
  const search = useServerFn(searchMyNotes);
  const [text, setText] = useState("");
  const [settled, setSettled] = useState("");
  const [selected, setSelected] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const device = useRef<Promise<DeviceLibrary> | null>(null);

  const query = normalizeQuery(text);
  const enough = isSearchable(query);
  useEffect(() => {
    const t = setTimeout(() => setSettled(query), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);

  async function searchThisDevice(q: string) {
    // Read once per opening: the saved copies can be large.
    device.current ??= readDeviceCopies().then((c) => buildDeviceLibrary(c.reads, c.unsyncedNotes));
    try {
      return searchDevice(await device.current, q);
    } catch (err) {
      device.current = null;
      throw err;
    }
  }

  // Results belong to the text in the key, so a slow answer to earlier text is never shown.
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["note-search", online, settled],
    enabled: isSearchable(settled),
    queryFn: async ({ signal }): Promise<Found> => {
      if (!online || isOffline())
        return { groups: await searchThisDevice(settled), from: "device" };
      try {
        return { groups: await search({ data: { query: settled }, signal }), from: "server" };
      } catch (err) {
        if (signal.aborted || !isNetworkError(err)) throw err;
        return { groups: await searchThisDevice(settled), from: "device-fallback" };
      }
    },
    networkMode: "always",
    retry: false,
    gcTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const current = enough && settled === query;
  const found = current ? data : undefined;
  const failed = current && !found && !isFetching && Boolean(error);
  const loading = enough && !found && !failed;
  const groups = found?.groups ?? [];
  const total = groups.reduce((n, g) => n + g.results.length, 0);
  const needle = query.toLowerCase();
  const pages = PAGES.filter(
    (p) => !needle || `${p.label} ${p.words}`.toLowerCase().includes(needle),
  );

  // Whenever the list changes, the first entry is the one Enter opens.
  const first = groups[0]?.results[0];
  const firstKey = first ? resultKey(first) : pages[0] ? pageKey(pages[0].label) : "";
  const listKey = `${query}|${loading}|${firstKey}`;
  useEffect(() => {
    setSelected(firstKey);
    list.current?.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);

  function openResult(r: SearchResult) {
    onNavigate();
    const tab = TAB_FOR_KIND[r.kind];
    void navigate({
      to: "/class/$classId",
      params: { classId: r.classId },
      search: tab ? { tab } : {},
    });
  }

  const status = loading
    ? "Searching…"
    : failed
      ? "Search failed."
      : found
        ? total
          ? `${total} result${total === 1 ? "" : "s"} in ${groups.map((g) => GROUP_LABELS[g.kind]).join(", ")}`
          : "No results in your notes"
        : "";
  const deviceOnly = !online || found?.from === "device" || found?.from === "device-fallback";

  return (
    <Command
      shouldFilter={false}
      loop
      value={selected}
      onValueChange={setSelected}
      label="Search my notes"
      className="min-h-0 bg-background [&_[cmdk-input-wrapper]]:shrink-0 [&_[cmdk-input-wrapper]]:pr-12"
    >
      <CommandInput
        value={text}
        onValueChange={setText}
        placeholder="Search all my notes"
        maxLength={300}
        enterKeyHint="go"
        className="h-12 text-base"
        data-testid="search-input"
      />
      <p role="status" className="sr-only" data-testid="search-status">
        {status}
      </p>
      {deviceOnly && (
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-muted px-4 py-2 text-xs text-muted-foreground"
          data-testid="search-offline"
        >
          <span>
            {found?.from === "device-fallback"
              ? "Can't reach LectureLoop. Showing only what's saved on this device."
              : "You're offline. Searching only what's saved on this device."}
          </span>
          {found?.from === "device-fallback" && (
            <Button size="sm" variant="outline" className="h-7" onClick={() => void refetch()}>
              Try again
            </Button>
          )}
        </div>
      )}
      <CommandList ref={list} className="max-h-none min-h-0 flex-1 overscroll-contain p-1">
        {!enough && (
          <p className="px-3 py-3 text-sm text-muted-foreground" data-testid="search-hint">
            {query
              ? `Type at least ${MIN_QUERY} characters.`
              : "Find any word in your notes, summaries, converted handwriting and transcripts."}
          </p>
        )}
        {loading && (
          <p
            className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground"
            data-testid="search-loading"
          >
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Searching…
          </p>
        )}
        {failed && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-3 py-4 text-sm"
            data-testid="search-error"
          >
            <span>Search isn't working right now.</span>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        )}
        {found && total === 0 && (
          <p className="break-words px-3 py-4 text-sm" data-testid="search-empty">
            Nothing in your notes matches “{query}”.
          </p>
        )}
        {groups.map((g) => {
          const Icon = ICONS[g.kind];
          return (
            <CommandGroup
              key={g.kind}
              heading={GROUP_LABELS[g.kind]}
              data-testid={`search-group-${g.kind}`}
            >
              {g.results.map((r) => (
                <CommandItem
                  key={resultKey(r)}
                  value={resultKey(r)}
                  onSelect={() => openResult(r)}
                  className={cn(ITEM, "items-start")}
                  data-testid="search-result"
                >
                  <Icon className="mt-0.5 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {r.kind === "class" && r.title ? (
                        <MarkedText value={r.title} />
                      ) : (
                        <>
                          {r.className}
                          {r.title && (
                            <span className="font-normal text-muted-foreground">
                              {" · "}
                              <MarkedText value={r.title} />
                            </span>
                          )}
                        </>
                      )}
                    </span>
                    {r.excerpt && (
                      <span className="line-clamp-2 break-words text-muted-foreground">
                        <MarkedText value={r.excerpt} />
                      </span>
                    )}
                  </span>
                </CommandItem>
              ))}
              {g.more && (
                <p className="px-2 pb-1 text-xs text-muted-foreground">
                  Showing the first {GROUP_CAP}. Type more to narrow it down.
                </p>
              )}
            </CommandGroup>
          );
        })}
        {pages.length > 0 && (
          <CommandGroup heading="Pages" data-testid="search-group-pages">
            {pages.map((p) => (
              <CommandItem
                key={p.label}
                value={pageKey(p.label)}
                onSelect={() => {
                  onNavigate();
                  void navigate({
                    to: p.to,
                    ...("hash" in p ? { hash: p.hash } : {}),
                  });
                }}
                className={ITEM}
              >
                <FolderOpen className="text-muted-foreground" aria-hidden="true" />
                {p.label}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

const resultKey = (r: SearchResult) => `${r.kind}:${r.id}`;
const pageKey = (label: string) => `page:${label}`;

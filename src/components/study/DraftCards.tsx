/** Cards the AI suggested, for the student to edit, untick and save (AC-2). */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { NeedsInternet } from "@/components/OfflineStatus";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CardFields, cardProblem } from "@/components/study/CardFields";
import { boldBlock, boldOutline, boldPrimary, headingFont } from "@/lib/bold-theme";
import { useOnline } from "@/lib/offline/engine";
import { addCards } from "@/lib/study-cards";
import type { CardText } from "@/lib/study-content";
import { cn, friendlyError } from "@/lib/utils";

export type Draft = CardText & { id: string; keep: boolean };
export type Drafts = { cards: Draft[]; cut: boolean };

export function DraftCards({
  classId,
  drafts,
  onChange,
  onDone,
}: {
  classId: string;
  drafts: Drafts;
  onChange: (next: Drafts) => void;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const offline = !useOnline();
  const [saving, setSaving] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);

  const kept = drafts.cards.filter((c) => c.keep);
  const problem = kept.map(cardProblem).find(Boolean) ?? null;
  const update = (id: string, change: Partial<Draft>) =>
    onChange({
      ...drafts,
      cards: drafts.cards.map((c) => (c.id === id ? { ...c, ...change } : c)),
    });

  async function save() {
    setSaving(true);
    try {
      await addCards(client, classId, kept, "notes");
      toast.success(`${kept.length} ${kept.length === 1 ? "card" : "cards"} saved`);
      onDone();
    } catch (err) {
      toast.error(friendlyError(err, "Could not save the cards. Please try again."));
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="drafts-title" data-testid="drafts">
      <h2
        id="drafts-title"
        ref={headingRef}
        tabIndex={-1}
        className="text-3xl font-bold tracking-[-0.015em] text-bold-ink outline-none"
        style={headingFont}
      >
        Check your new cards
      </h2>
      <p className="mt-2 max-w-2xl text-[0.95rem] text-bold-text">
        AI made these from your notes and can get things wrong. Edit them, or untick the ones you
        don't want.
        {drafts.cut && " Your notes are long, so these cover a selection from start to end."}
      </p>
      <ul className="mt-6 grid gap-4 lg:grid-cols-2">
        {drafts.cards.map((c, i) => (
          <li
            key={c.id}
            className={cn(
              boldBlock,
              "motion-rise flex gap-4 p-5 transition-opacity",
              !c.keep && "opacity-60",
            )}
            style={{ "--i": i } as React.CSSProperties}
            data-testid="draft"
          >
            <Checkbox
              checked={c.keep}
              onCheckedChange={(v) => update(c.id, { keep: v === true })}
              aria-label={`Keep card ${i + 1}`}
              className="mt-0.5 h-5 w-5"
              disabled={saving}
            />
            <div className="min-w-0 flex-1">
              <CardFields value={c} onChange={(t) => update(c.id, t)} disabled={saving} />
            </div>
          </li>
        ))}
      </ul>
      <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex flex-wrap items-center gap-2 bg-bold-page/95 px-4 py-4 sm:mx-0 sm:px-0">
        <NeedsInternet offline={offline}>
          <Button
            className={cn("h-11 px-6", boldPrimary)}
            disabled={saving || offline || !kept.length || problem !== null}
            onClick={() => void save()}
            data-testid="save-drafts"
          >
            {saving
              ? "Saving…"
              : kept.length
                ? `Save ${kept.length} ${kept.length === 1 ? "card" : "cards"}`
                : "Save cards"}
          </Button>
        </NeedsInternet>
        <Button className={cn("h-11 px-6", boldOutline)} disabled={saving} onClick={onDone}>
          Discard
        </Button>
        {problem && (
          <p role="status" className="text-sm text-bold-text">
            {problem}
          </p>
        )}
      </div>
    </section>
  );
}

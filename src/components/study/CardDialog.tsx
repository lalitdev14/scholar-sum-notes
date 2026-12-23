import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CardFields, cardProblem } from "@/components/study/CardFields";
import { boldPrimary } from "@/lib/bold-theme";
import { addCards, editCard, type StudyCard } from "@/lib/study-cards";
import { cn, friendlyError } from "@/lib/utils";

/** Add a card, or edit `card`. Mounted only while open, so it always starts fresh. */
export function CardDialog({
  classId,
  card,
  onClose,
}: {
  classId: string;
  card: StudyCard | null;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [text, setText] = useState({ front: card?.front ?? "", back: card?.back ?? "" });
  // Chosen once, so saving again after a lost answer can't add the card twice.
  const [id] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (card) await editCard(client, card.id, text);
      else await addCards(client, classId, [{ id, ...text }], "own");
      toast.success(card ? "Card updated" : "Card added");
      onClose();
    } catch (err) {
      toast.error(friendlyError(err, "Could not save the card. Please try again."));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{card ? "Edit card" : "Add a card"}</DialogTitle>
          <DialogDescription>
            One question per card works best. Write maths between $ signs, like $x^2$.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void save(e)} className="space-y-5">
          <CardFields value={text} onChange={setText} disabled={saving} />
          <DialogFooter>
            <Button
              type="submit"
              className={cn("h-11 px-6", boldPrimary)}
              disabled={saving || cardProblem(text) !== null}
            >
              {saving ? "Saving…" : card ? "Save" : "Add card"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

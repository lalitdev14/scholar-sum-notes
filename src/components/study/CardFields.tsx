import { useId } from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { boldInput } from "@/lib/bold-theme";
import { BACK_MAX, FRONT_MAX, type CardText } from "@/lib/study-content";
import { cn } from "@/lib/utils";

/** What stops this card from being saved, or null when it is fine. */
export function cardProblem(card: CardText): string | null {
  if (!card.front.trim() || !card.back.trim()) return "Fill in both the question and the answer.";
  if (card.front.trim().length > FRONT_MAX || card.back.trim().length > BACK_MAX)
    return "Some text is too long.";
  return null;
}

/** Question and answer boxes for one card. */
export function CardFields({
  value,
  onChange,
  disabled,
}: {
  value: CardText;
  onChange: (next: CardText) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-3">
      {(
        [
          ["front", "Question", FRONT_MAX, "min-h-11"],
          ["back", "Answer", BACK_MAX, "min-h-20"],
        ] as const
      ).map(([field, label, max, height]) => {
        const length = value[field].trim().length;
        const over = length > max;
        return (
          <div key={field} className="space-y-1.5">
            <Label htmlFor={`${id}-${field}`}>{label}</Label>
            <Textarea
              id={`${id}-${field}`}
              value={value[field]}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, [field]: e.target.value })}
              aria-invalid={over || undefined}
              aria-describedby={over ? `${id}-${field}-over` : undefined}
              className={cn(
                boldInput,
                "h-auto max-h-60 resize-none field-sizing-content text-base",
                height,
              )}
            />
            {over && (
              <p id={`${id}-${field}-over`} className="text-xs text-destructive">
                {length} of {max} characters
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

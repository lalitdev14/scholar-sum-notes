import { lazy, Suspense, useRef, useState, type ComponentType, type ReactNode } from "react";
import { GraduationCap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TUTOR_OFFLINE } from "@/lib/tutor";
import type { ConceptTutorPanelProps, TutorSubject } from "./ConceptTutorPanel";

const loadPanel = () => import("./ConceptTutorPanel");

/** The panel (and its Markdown/KaTeX code) only loads when the tutor is first opened. */
const ConceptTutorPanel = lazy<ComponentType<ConceptTutorPanelProps>>(() =>
  loadPanel().catch(() => ({
    // The chunk couldn't load (usually offline before it was ever cached).
    default: ({ open, onOpenChange }: ConceptTutorPanelProps) =>
      open ? <PanelLoadFailed onClose={() => onOpenChange(false)} /> : null,
  })),
);

function PanelLoadFailed({ onClose }: { onClose: () => void }) {
  return (
    <div
      role="alertdialog"
      aria-label="Concept tutor"
      className="fixed inset-x-4 bottom-4 z-50 rounded-xl border border-border bg-background p-4 text-sm shadow-lg sm:left-auto sm:w-80"
      data-testid="tutor-load-failed"
    >
      <p>{TUTOR_OFFLINE}</p>
      <Button size="sm" variant="outline" className="mt-3" onClick={onClose} autoFocus>
        Close
      </Button>
    </div>
  );
}

type Props = {
  /** Class page: the chat is set to this class. Leave out for the subject picker. */
  subject?: TutorSubject | null;
  className?: string;
  variant?: "default" | "outline" | "ghost";
  size?: "sm" | "default";
  children?: ReactNode;
  "data-testid"?: string;
};

/** "Ask the tutor" button that opens the Concept tutor side panel / full-screen sheet. */
export function AskTutorButton({
  subject,
  className,
  variant = "outline",
  size = "sm",
  children,
  "data-testid": testId = "ask-tutor",
}: Props) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant={variant}
        size={size}
        className={cn("gap-2", className)}
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
        onPointerEnter={() => void loadPanel().catch(() => {})}
        onFocus={() => void loadPanel().catch(() => {})}
        aria-haspopup="dialog"
        data-testid={testId}
      >
        {children ?? (
          <>
            <GraduationCap className="h-4 w-4" />
            Ask the tutor
          </>
        )}
      </Button>
      {mounted && (
        <Suspense fallback={null}>
          <ConceptTutorPanel
            open={open}
            onOpenChange={setOpen}
            fixedSubject={subject ?? null}
            returnFocusTo={buttonRef}
          />
        </Suspense>
      )}
    </>
  );
}

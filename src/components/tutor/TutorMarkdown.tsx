import { lazy, Suspense } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { hasMath, normalizeMath } from "@/lib/tutor";
import { tutorMarkdownComponents, tutorMarkdownSafety } from "./markdown-config";

/**
 * Safe Markdown for tutor answers: headings, lists, bold, code and GFM tables. Raw HTML in the
 * model's output is never rendered (`skipHtml`), images are dropped, and react-markdown's URL
 * filter removes `javascript:` and other unsafe links. Math is rendered by KaTeX, loaded only
 * when an answer contains `$…$` / `$$…$$`.
 */

/** Markdown without math (also the fallback while KaTeX loads). */
export function PlainTutorMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={tutorMarkdownComponents}
      {...tutorMarkdownSafety}
    >
      {text}
    </ReactMarkdown>
  );
}

const MathMarkdown = lazy(() =>
  import("./TutorMathMarkdown").catch(() => ({ default: PlainTutorMarkdown })),
);

export function TutorMarkdown({ text }: { text: string }) {
  const source = normalizeMath(text);
  if (!hasMath(source)) return <PlainTutorMarkdown text={source} />;
  return (
    <Suspense fallback={<PlainTutorMarkdown text={source} />}>
      <MathMarkdown text={source} />
    </Suspense>
  );
}

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { tutorMarkdownComponents, tutorMarkdownSafety } from "./markdown-config";

/** Tutor Markdown with `$…$` / `$$…$$` math rendered by KaTeX (lazy-loaded chunk). */
export default function TutorMathMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      // KaTeX's defaults (`trust: false`) refuse \href, \url and other HTML-producing commands.
      rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
      components={tutorMarkdownComponents}
      {...tutorMarkdownSafety}
    >
      {text}
    </ReactMarkdown>
  );
}

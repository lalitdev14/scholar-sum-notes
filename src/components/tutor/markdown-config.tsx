import type { ComponentProps } from "react";
import type { Components, default as ReactMarkdown } from "react-markdown";

/**
 * Shared settings for the tutor's Markdown renderers (with and without math): styled elements,
 * and the safety options — raw HTML is skipped, images are dropped.
 */
export const tutorMarkdownComponents: Components = {
  h1: ({ children }) => <h3 className="mt-4 mb-1.5 text-lg font-bold">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-4 mb-1.5 text-base font-bold">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-3 mb-1 text-[0.95rem] font-bold">{children}</h4>,
  h4: ({ children }) => <h4 className="mt-3 mb-1 font-semibold">{children}</h4>,
  p: ({ children }) => <p className="my-2 leading-relaxed">{children}</p>,
  ul: ({ children }) => <ul className="my-2 ml-5 list-disc space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 ml-5 list-decimal space-y-1">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="font-medium text-bold-violet-text underline underline-offset-2"
    >
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-4 border-border pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded-lg bg-muted p-3 text-[0.85em] leading-snug">
      {children}
    </pre>
  ),
  code: ({ children, className }) => (
    <code className={className ?? "rounded bg-muted px-1 py-0.5 text-[0.88em]"}>{children}</code>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border border-border bg-muted px-2 py-1 text-left font-semibold">{children}</th>
  ),
  td: ({ children }) => <td className="border border-border px-2 py-1 align-top">{children}</td>,
  hr: () => <hr className="my-3 border-border" />,
};

export const tutorMarkdownSafety = {
  skipHtml: true,
  disallowedElements: ["img"],
  unwrapDisallowed: true,
} satisfies Partial<ComponentProps<typeof ReactMarkdown>>;

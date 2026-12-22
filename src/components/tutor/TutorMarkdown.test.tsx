import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PlainTutorMarkdown } from "./TutorMarkdown";
import TutorMathMarkdown from "./TutorMathMarkdown";

const html = (text: string) => renderToStaticMarkup(<PlainTutorMarkdown text={text} />);

describe("tutor Markdown is safe", () => {
  test("renders headings, lists, bold, code and tables", () => {
    const out = html("## Idea\n\n- **Key** point\n- `x = 1`\n\n| a | b |\n| - | - |\n| 1 | 2 |");
    expect(out).toContain("<h3");
    expect(out).toContain("<ul");
    expect(out).toContain("<strong");
    expect(out).toContain("<code");
    expect(out).toContain("<table");
  });

  test("raw HTML and scripts in model output are not rendered", () => {
    const out = html(
      'Hi <script>window.__pwned = 1</script> <img src=x onerror="alert(1)"> <b onclick="x()">b</b>\n\n<iframe src="https://evil.example"></iframe>',
    );
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out).not.toContain("onerror");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("<iframe");
  });

  test("javascript: links and Markdown images are removed", () => {
    const out = html("[click](javascript:alert(1)) ![pic](https://tracker.example/p.png)");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("<img");
    expect(out).toContain("click");
  });

  test("normal links open safely in a new tab", () => {
    const out = html("[docs](https://example.com)");
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('rel="noopener noreferrer nofollow"');
  });

  test("math renders with KaTeX and stays safe", () => {
    const out = renderToStaticMarkup(
      <TutorMathMarkdown
        text={"Energy $E = mc^2$\n\n$$\\href{javascript:alert(1)}{x}$$\n\n<script>bad()</script>"}
      />,
    );
    expect(out).toContain("katex");
    // \href is refused (shown as red source text), so no clickable javascript: link exists.
    expect(out).not.toMatch(/href="javascript/);
    expect(out).not.toContain("<a ");
    expect(out).not.toContain("<script");
  });
});

/**
 * Text of a slide deck, page by page, for the content duplicate check of shared class slides.
 * PDFs are read with the pdf.js the slide viewer already uses; PowerPoint decks with JSZip and
 * the existing slide-XML text helper. Browser only. Never throws: a deck that can't be read
 * returns no text, which skips the content check (the exact-hash check still applies).
 */
import { PDF_TYPE } from "@/lib/shared-slides";

/** Most pages read (longer decks are compared on their first pages). */
export const MAX_TEXT_PAGES = 400;

export type DeckText = { pages: string[]; pageCount: number | null };

export async function extractDeckText(file: Blob, contentType: string): Promise<DeckText> {
  try {
    return contentType === PDF_TYPE ? await pdfText(file) : await pptxText(file);
  } catch (err) {
    console.warn("[shared-slides] could not read the deck's text:", err);
    return { pages: [], pageCount: null };
  }
}

async function pdfText(file: Blob): Promise<DeckText> {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_TEXT_PAGES); n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(
        (content.items as { str?: string }[])
          .map((i) => i.str ?? "")
          .join(" ")
          .trim(),
      );
    }
    return { pages, pageCount: doc.numPages };
  } finally {
    void task.destroy();
  }
}

async function pptxText(file: Blob): Promise<DeckText> {
  const [{ default: JSZip }, { textFromSlideXml }] = await Promise.all([
    import("jszip"),
    import("@/lib/pptx-deck"),
  ]);
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideNames = Object.keys(zip.files)
    .map((name) => ({ name, n: Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(name)?.[1]) }))
    .filter((s) => Number.isFinite(s.n))
    .sort((a, b) => a.n - b.n)
    .slice(0, MAX_TEXT_PAGES);
  const pages: string[] = [];
  for (const { name } of slideNames) {
    const xml = await zip.file(name)!.async("text");
    pages.push(textFromSlideXml(xml).join("\n"));
  }
  return { pages, pageCount: slideNames.length };
}

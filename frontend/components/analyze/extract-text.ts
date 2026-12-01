export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES = 20;
export const MIN_ANALYZABLE_CHARS = 200;
const LOW_TEXT_CHARS_PER_PAGE = 100;

export type SourceKind = "pdf" | "txt" | "paste";

export interface Extraction {
  text: string;
  pages?: number;
  warning?: string;
}

export function fileKind(file: File): "pdf" | "txt" | null {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf") || file.type === "application/pdf") return "pdf";
  if (name.endsWith(".txt") || file.type === "text/plain") return "txt";
  return null;
}

export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function extractPdf(file: File): Promise<Extraction> {
  // Main-thread "fake worker": importing the worker module registers globalThis.pdfjsWorker,
  // so no workerSrc URL has to be resolved by the bundler. Legacy build for wider browser support.
  await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      let out = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        out += item.str;
        if (item.hasEOL) out += "\n";
      }
      pages.push(out);
      page.cleanup();
    }
    const text = normalizeText(pages.join("\n\n"));
    let warning: string | undefined;
    if (text.length === 0) {
      warning = "No extractable text. This looks like a scanned PDF; run OCR first or paste the text.";
    } else if (text.length / Math.max(doc.numPages, 1) < LOW_TEXT_CHARS_PER_PAGE) {
      warning = "Very little text per page. Parts of this PDF may be scanned images, so results may be incomplete.";
    }
    return { text, pages: doc.numPages, warning };
  } finally {
    await task.destroy();
  }
}

export async function extractFile(file: File): Promise<Extraction> {
  const kind = fileKind(file);
  if (kind === "pdf") return extractPdf(file);
  const text = normalizeText(await file.text());
  return { text, warning: text.length === 0 ? "The file is empty." : undefined };
}

export function titleFromFilename(name: string): string {
  return name.replace(/\.(pdf|txt)$/i, "").replace(/[_]+/g, " ").trim() || name;
}

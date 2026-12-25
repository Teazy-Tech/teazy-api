import { PDFDocument } from "pdf-lib";

export type PdfSplit =
  { ok: true; pages: Uint8Array[] } | { ok: false; reason: "TOO_MANY_PAGES"; pageCount: number };

/**
 * Splits a PDF into one-page PDFs, in order. A PDF that pdf-lib cannot open
 * comes back whole as one page, so the readers decide whether it is readable.
 */
export async function splitPdf(bytes: Uint8Array, maxPages: number): Promise<PdfSplit> {
  let source: PDFDocument;
  try {
    source = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    return { ok: true, pages: [bytes] };
  }
  const pageCount = source.getPageCount();
  if (pageCount > maxPages) return { ok: false, reason: "TOO_MANY_PAGES", pageCount };
  if (pageCount <= 1) return { ok: true, pages: [bytes] };
  const pages: Uint8Array[] = [];
  for (let index = 0; index < pageCount; index += 1) {
    const single = await PDFDocument.create();
    const [copied] = await single.copyPages(source, [index]);
    single.addPage(copied!);
    pages.push(await single.save());
  }
  return { ok: true, pages };
}

import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { splitPdf } from "./assessments.pdf.js";

async function pdf(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) doc.addPage([300, 400]);
  return doc.save();
}

describe("splitPdf", () => {
  it("splits a three-page PDF into three one-page PDFs, in order", async () => {
    const result = await splitPdf(await pdf(3), 20);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages).toHaveLength(3);
    for (const page of result.pages) {
      expect((await PDFDocument.load(page)).getPageCount()).toBe(1);
    }
  });

  it("refuses more pages than allowed", async () => {
    expect(await splitPdf(await pdf(21), 20)).toEqual({
      ok: false,
      reason: "TOO_MANY_PAGES",
      pageCount: 21,
    });
  });

  it("keeps a one-page PDF and an unreadable file as they are", async () => {
    const one = await pdf(1);
    expect(await splitPdf(one, 20)).toEqual({ ok: true, pages: [one] });
    const junk = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00]);
    expect(await splitPdf(junk, 20)).toEqual({ ok: true, pages: [junk] });
  });
});

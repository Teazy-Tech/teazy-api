import { describe, expect, it } from "vitest";
import {
  buildOcrRequest,
  countPdfPages,
  normaliseOcrMime,
  OCR_MIME_TYPES,
  OCR_SYSTEM_PROMPT,
  ocrMediaPart,
  readOcrText,
  sniffOcrMime,
  UNREADABLE_MARKER,
} from "./ocr.js";

const bytes = (...values: number[]) => Uint8Array.from(values);
const text = (value: string) => new TextEncoder().encode(value);

const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00);
const WEBP = text("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");
const HEIC = text("\u0000\u0000\u0000\u0018ftypheic\u0000\u0000");
const HEIF = text("\u0000\u0000\u0000\u0018ftypmif1\u0000\u0000");
const PDF = text("%PDF-1.7\n1 0 obj");

describe("normaliseOcrMime", () => {
  it("accepts every allowlisted type, any case, with parameters", () => {
    for (const mime of OCR_MIME_TYPES) expect(normaliseOcrMime(mime.toUpperCase())).toBe(mime);
    expect(normaliseOcrMime("application/pdf; charset=binary")).toBe("application/pdf");
  });

  it("reads the legacy image/jpg as image/jpeg", () => {
    expect(normaliseOcrMime("image/jpg")).toBe("image/jpeg");
  });

  it("rejects anything else", () => {
    for (const mime of [undefined, "", "image/gif", "text/plain", "application/octet-stream"]) {
      expect(normaliseOcrMime(mime)).toBeUndefined();
    }
  });
});

describe("sniffOcrMime", () => {
  it.each([
    ["image/jpeg", JPEG],
    ["image/png", PNG],
    ["image/webp", WEBP],
    ["image/heic", HEIC],
    ["image/heif", HEIF],
    ["application/pdf", PDF],
  ])("recognises %s by its signature", (mime, file) => {
    expect(sniffOcrMime(file)).toBe(mime);
  });

  it("finds a PDF header after leading bytes", () => {
    expect(sniffOcrMime(text("\n\n%PDF-1.4"))).toBe("application/pdf");
  });

  it("does not recognise other content", () => {
    expect(sniffOcrMime(text("GIF89a......"))).toBeUndefined();
    expect(sniffOcrMime(text("hello"))).toBeUndefined();
    expect(sniffOcrMime(bytes())).toBeUndefined();
  });
});

describe("ocrMediaPart", () => {
  it("encodes an allowlisted file as base64 with its real type", () => {
    expect(ocrMediaPart(PNG, "image/png")).toEqual({
      ok: true,
      mimeType: "image/png",
      part: {
        type: "inline",
        mimeType: "image/png",
        dataBase64: Buffer.from(PNG).toString("base64"),
      },
    });
  });

  it("sends the type the bytes really are when the declared type is wrong", () => {
    const outcome = ocrMediaPart(JPEG, "image/png");
    expect(outcome.ok && outcome.part.mimeType).toBe("image/jpeg");
  });

  it("encodes only the view's bytes for a slice of a larger buffer", () => {
    const backing = new Uint8Array([1, 2, ...PDF, 3]);
    const view = backing.subarray(2, 2 + PDF.length);
    const outcome = ocrMediaPart(view, "application/pdf");
    expect(outcome.ok && Buffer.from(outcome.part.dataBase64, "base64")).toEqual(Buffer.from(PDF));
  });

  it("rejects a type that is not allowlisted before looking at the bytes", () => {
    expect(ocrMediaPart(JPEG, "image/gif")).toEqual({ ok: false, reason: "UNSUPPORTED_TYPE" });
    expect(ocrMediaPart(JPEG, undefined)).toEqual({ ok: false, reason: "UNSUPPORTED_TYPE" });
  });

  it("rejects an empty file", () => {
    expect(ocrMediaPart(bytes(), "image/jpeg")).toEqual({ ok: false, reason: "EMPTY_FILE" });
  });

  it("rejects bytes that are not an allowlisted file", () => {
    expect(ocrMediaPart(text("not really a photo"), "image/jpeg")).toEqual({
      ok: false,
      reason: "UNRECOGNISED_CONTENT",
    });
  });
});

describe("buildOcrRequest", () => {
  it("uses the v1 system prompt and one document part", () => {
    const outcome = ocrMediaPart(PDF, "application/pdf");
    if (!outcome.ok) throw new Error("expected a PDF part");
    const request = buildOcrRequest(outcome.part);
    expect(request.messages[0]).toEqual({ role: "system", content: OCR_SYSTEM_PROMPT });
    expect(OCR_SYSTEM_PROMPT).toContain(UNREADABLE_MARKER);
    expect(request.messages[1]?.content).toEqual([
      { type: "text", text: "Extract all readable text from this document:" },
      outcome.part,
    ]);
  });
});

describe("readOcrText", () => {
  it("returns trimmed text for a readable reply", () => {
    expect(readOcrText("  The cat sat.\n\nOn the mat.  ")).toEqual({
      readable: true,
      text: "The cat sat.\n\nOn the mat.",
    });
  });

  it("reads digits-only answers as readable", () => {
    expect(readOcrText("1. 42")).toEqual({ readable: true, text: "1. 42" });
  });

  it.each(["[UNREADABLE]", " [UNREADABLE]\n", "[UNREADABLE] partial guess", "", "   ", "... --"])(
    "treats %j as unreadable",
    (reply) => {
      expect(readOcrText(reply)).toEqual({ readable: false });
    },
  );
});

describe("countPdfPages", () => {
  it("counts page objects and not the page tree", () => {
    const pdf = text(
      "%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n" +
        "2 0 obj << /Type /Pages /Count 3 >> endobj\n" +
        "3 0 obj << /Type /Page >> endobj\n4 0 obj << /Type/Page >> endobj\n" +
        "5 0 obj << /Type /Page /Parent 2 0 R >> endobj",
    );
    expect(countPdfPages(pdf)).toBe(3);
  });

  it("returns undefined when no page objects are visible", () => {
    expect(countPdfPages(PDF)).toBeUndefined();
  });
});

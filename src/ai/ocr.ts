import type { ContentPart, GenerateRequest } from "./types.js";

/**
 * Handwriting OCR (AI-13): the MIME allowlist, the file check and the base64
 * encoding live in one function, so a file can only reach a provider as a type
 * the allowlist accepts and the bytes really are (prompts/ocr-handwriting/v1.md).
 */

export const OCR_PROMPT_VERSION = "v1";

export const OCR_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
] as const;

export type OcrMimeType = (typeof OCR_MIME_TYPES)[number];

/** Declared types that mean an allowlisted type (legacy accepted `image/jpg`). */
const MIME_ALIASES: Record<string, OcrMimeType> = { "image/jpg": "image/jpeg" };

/** The text the v1 prompt asks the model to return when nothing can be read. */
export const UNREADABLE_MARKER = "[UNREADABLE]";

export const OCR_SYSTEM_PROMPT = [
  "You are an OCR specialist. Extract ALL readable text from the uploaded image or PDF, including every page in order.",
  "Rules:",
  "- Transcribe the handwriting as accurately as possible",
  "- Preserve paragraph breaks",
  "- If a word is unclear, make your best guess — do NOT skip it",
  "- Do NOT add any commentary, headers, or formatting — just the raw transcribed text",
  `- If the document is not readable at all, respond with: ${UNREADABLE_MARKER}`,
].join("\n");

const OCR_USER_PROMPT = "Extract all readable text from this document:";

export type OcrMediaFailure =
  /** The declared type is not on the allowlist. */
  | "UNSUPPORTED_TYPE"
  /** The file has no bytes. */
  | "EMPTY_FILE"
  /** The bytes are not a JPEG, PNG, WebP, HEIC/HEIF or PDF file. */
  | "UNRECOGNISED_CONTENT";

export type OcrMediaOutcome =
  | { ok: true; mimeType: OcrMimeType; part: Extract<ContentPart, { type: "inline" }> }
  | { ok: false; reason: OcrMediaFailure };

export function normaliseOcrMime(mimeType: string | undefined): OcrMimeType | undefined {
  if (mimeType === undefined) return undefined;
  const lowered = mimeType.split(";")[0]!.trim().toLowerCase();
  const aliased = MIME_ALIASES[lowered] ?? lowered;
  return (OCR_MIME_TYPES as readonly string[]).includes(aliased)
    ? (aliased as OcrMimeType)
    : undefined;
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);
const PDF_HEADER_WINDOW = 1024;

/** Identifies an allowlisted file type from its leading bytes (its signature). */
export function sniffOcrMime(bytes: Uint8Array): OcrMimeType | undefined {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 8 && ascii(bytes, 1, 4) === "PNG" && bytes[0] === 0x89) {
    return "image/png";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    return "image/webp";
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp") {
    const brand = ascii(bytes, 8, 12);
    if (HEIF_BRANDS.has(brand)) return brand.startsWith("he") ? "image/heic" : "image/heif";
  }
  if (ascii(bytes, 0, Math.min(bytes.length, PDF_HEADER_WINDOW)).includes("%PDF-")) {
    return "application/pdf";
  }
  return undefined;
}

/**
 * Checks the declared type against the allowlist and the bytes against their
 * signature, then encodes. The part always carries the type the bytes really
 * are, so a provider is never sent a file under the wrong type.
 */
export function ocrMediaPart(
  bytes: Uint8Array,
  declaredMimeType: string | undefined,
): OcrMediaOutcome {
  if (normaliseOcrMime(declaredMimeType) === undefined) {
    return { ok: false, reason: "UNSUPPORTED_TYPE" };
  }
  if (bytes.length === 0) return { ok: false, reason: "EMPTY_FILE" };

  const actual = sniffOcrMime(bytes);
  if (actual === undefined) return { ok: false, reason: "UNRECOGNISED_CONTENT" };

  return {
    ok: true,
    mimeType: actual,
    part: {
      type: "inline",
      mimeType: actual,
      dataBase64: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64"),
    },
  };
}

/** The v1 OCR request: the legacy system prompt and one document part. */
export function buildOcrRequest(part: Extract<ContentPart, { type: "inline" }>): GenerateRequest {
  return {
    messages: [
      { role: "system", content: OCR_SYSTEM_PROMPT },
      {
        role: "user",
        content: [{ type: "text", text: OCR_USER_PROMPT }, part],
      },
    ],
  };
}

/** The second reader's prompt version (prompts/ocr-second-reading/v1.md). */
export const SECOND_READING_PROMPT_VERSION = "v1";

export const SECOND_READING_SYSTEM_PROMPT = [
  "You are checking a handwritten exam page by transcribing it independently.",
  "Rules:",
  "- Copy exactly what the student wrote, line by line, keeping each line break",
  "- Keep the student's indentation and spacing at the start of every line, especially in code",
  "- Do NOT correct spelling, grammar, working, code or answers, even when they are wrong",
  "- Keep question numbers and labels as written, for example 1a or Q3(ii)",
  "- If a word or symbol is unclear, write your best guess — do NOT skip it",
  "- Do NOT add any commentary, headers, or formatting",
  `- If the page is not readable at all, respond with: ${UNREADABLE_MARKER}`,
].join("\n");

const SECOND_READING_USER_PROMPT = "Transcribe this exam page exactly as written:";

/** The second reader's request: its own prompt, the same checked document part. */
export function buildSecondReadingRequest(
  part: Extract<ContentPart, { type: "inline" }>,
): GenerateRequest {
  return {
    messages: [
      { role: "system", content: SECOND_READING_SYSTEM_PROMPT },
      { role: "user", content: [{ type: "text", text: SECOND_READING_USER_PROMPT }, part] },
    ],
  };
}

/**
 * Most pages one PDF may have. Covers the 19-page booklets in the subject tests;
 * a longer script should be split or uploaded as photos, one page per request.
 */
export const MAX_PDF_PAGES = 20;

/**
 * Counts the pages of a PDF from its page objects (`/Type /Page`, not
 * `/Pages`). Returns undefined when none are visible, for example when the
 * page tree sits inside a compressed object stream; the caller then lets the
 * file through and the model reads it as before.
 */
export function countPdfPages(bytes: Uint8Array): number | undefined {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  const matches = text.match(/\/Type\s*\/Page(?![A-Za-z])/g);
  return matches === null ? undefined : matches.length;
}

export type OcrText = { readable: true; text: string } | { readable: false };

/**
 * Reads the model reply. Nothing but the unreadable marker, or no letters or
 * digits at all, means the upload could not be read.
 */
export function readOcrText(reply: string): OcrText {
  const text = reply.trim();
  const withoutMarker = text.split(UNREADABLE_MARKER).join("");
  if (text.startsWith(UNREADABLE_MARKER) || !/[\p{L}\p{N}]/u.test(withoutMarker)) {
    return { readable: false };
  }
  return { readable: true, text };
}

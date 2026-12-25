import { getEnv } from "../../config/env.js";
import { AppError } from "../../core/errors.js";
import { err, ok, type Result } from "../../core/result.js";
import { createAiGateway, type AiGateway } from "../../ai/gateway.js";
import {
  buildOcrRequest,
  buildSecondReadingRequest,
  countPdfPages,
  MAX_PDF_PAGES,
  OCR_PROMPT_VERSION,
  ocrMediaPart,
  readOcrText,
  SECOND_READING_PROMPT_VERSION,
  type OcrMediaFailure,
  type OcrMimeType,
} from "../../ai/ocr.js";
import { createProviders } from "../../ai/providers/index.js";

export interface UploadedDocument {
  bytes: Uint8Array;
  /** The type the client declared. Checked against the allowlist and the bytes. */
  mimeType: string;
}

/**
 * A document whose text was read. Only `readDocument` builds one, and only
 * from readable text, so an unreadable upload can never be "ready".
 */
export interface ReadyDocument {
  status: "ready";
  text: string;
  mimeType: OcrMimeType;
  characters: number;
  /** 1 for an image; a PDF's page count, or null when it cannot be counted. */
  pageCount: number | null;
}

export interface ReadOptions {
  signal?: AbortSignal;
}

export interface DocumentsService {
  readDocument(
    userId: string,
    upload: UploadedDocument,
    options?: ReadOptions,
  ): Promise<Result<ReadyDocument>>;
}

export interface DocumentsServiceDeps {
  gateway: Pick<AiGateway, "generate">;
}

const UNSUPPORTED_TYPE_MESSAGE = "Upload a JPEG, PNG, WebP, HEIC or PDF file.";

const UNREADABLE_MESSAGES: Record<Exclude<OcrMediaFailure, "UNSUPPORTED_TYPE">, string> = {
  EMPTY_FILE: "The uploaded file is empty.",
  UNRECOGNISED_CONTENT: "The uploaded file is damaged or is not the image or PDF it claims to be.",
};

const TOO_MANY_PAGES_MESSAGE = `A PDF can have at most ${MAX_PDF_PAGES} pages. Split it, or upload the pages as photos.`;

const NO_WRITING_MESSAGE =
  "We couldn't read any writing in this upload. Try a clearer, well-lit photo or scan.";

export function createDocumentsService({ gateway }: DocumentsServiceDeps): DocumentsService {
  return {
    async readDocument(userId, upload, options = {}) {
      const media = ocrMediaPart(upload.bytes, upload.mimeType);
      if (!media.ok) {
        if (media.reason === "UNSUPPORTED_TYPE") {
          return err(
            new AppError("VALIDATION_FAILED", {
              message: UNSUPPORTED_TYPE_MESSAGE,
              details: { fields: { file: [UNSUPPORTED_TYPE_MESSAGE] } },
            }),
          );
        }
        return err(
          new AppError("UNREADABLE_UPLOAD", {
            message: UNREADABLE_MESSAGES[media.reason],
            details: { reason: media.reason },
          }),
        );
      }

      const pageCount =
        media.mimeType === "application/pdf" ? (countPdfPages(upload.bytes) ?? null) : 1;
      if (pageCount !== null && pageCount > MAX_PDF_PAGES) {
        return err(
          new AppError("VALIDATION_FAILED", {
            message: TOO_MANY_PAGES_MESSAGE,
            details: { fields: { file: [TOO_MANY_PAGES_MESSAGE] } },
          }),
        );
      }

      let reply: string;
      try {
        const result = await gateway.generate("ocr-handwriting", buildOcrRequest(media.part), {
          promptVersion: OCR_PROMPT_VERSION,
          userId,
          signal: options.signal,
        });
        reply = result.text;
      } catch (cause) {
        return err(new AppError("PROVIDER_UNAVAILABLE", { cause }));
      }

      const read = readOcrText(reply);
      if (!read.readable) {
        return err(
          new AppError("UNREADABLE_UPLOAD", {
            message: NO_WRITING_MESSAGE,
            details: { reason: "NO_READABLE_TEXT" },
          }),
        );
      }

      return ok({
        status: "ready",
        text: read.text,
        mimeType: media.mimeType,
        characters: read.text.length,
        pageCount,
      });
    },
  };
}

/**
 * The second, independent reading of one page (AI-14 marker spec). It never
 * fails the caller: an unusable file, a provider failure or an unreadable
 * reply all return null, and the first reading goes on alone.
 */
export interface SecondReader {
  readSecondReading(
    userId: string,
    upload: UploadedDocument,
    options?: ReadOptions,
  ): Promise<string | null>;
}

export function createSecondReader({ gateway }: DocumentsServiceDeps): SecondReader {
  return {
    async readSecondReading(userId, upload, options = {}) {
      const media = ocrMediaPart(upload.bytes, upload.mimeType);
      if (!media.ok) return null;
      try {
        const result = await gateway.generate(
          "ocr-second-reading",
          buildSecondReadingRequest(media.part),
          { promptVersion: SECOND_READING_PROMPT_VERSION, userId, signal: options.signal },
        );
        const read = readOcrText(result.text);
        return read.readable ? read.text : null;
      } catch {
        return null;
      }
    },
  };
}

/**
 * The service used by the app: the AI gateway is built from `config/env.ts`
 * on the first request, so importing the module needs no keys.
 */
export function createDefaultDocumentsService(): DocumentsService {
  let service: DocumentsService | undefined;
  return {
    readDocument(userId, upload, options) {
      service ??= createDocumentsService({
        gateway: createAiGateway({
          providers: createProviders({
            geminiApiKey: getEnv().GEMINI_API_KEY,
            openaiApiKey: getEnv().OPENAI_API_KEY,
          }),
        }),
      });
      return service.readDocument(userId, upload, options);
    },
  };
}

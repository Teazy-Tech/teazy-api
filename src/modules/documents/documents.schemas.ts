import { z } from "zod";
import { ErrorEnvelopeSchema, errorResponses, registry } from "../../openapi/registry.js";

/** Largest upload `POST /documents/ocr` accepts: 10 MB. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Upload types `POST /documents/ocr` accepts (`image/jpg` is read as `image/jpeg`). */
export const DocumentMimeTypeSchema = registry.register(
  "DocumentMimeType",
  z.enum(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"]),
);

export const OcrUploadBodySchema = registry.register(
  "OcrUploadBody",
  z.object({
    file: z.string().openapi({
      type: "string",
      format: "binary",
      description:
        "Handwritten page(s): JPEG, PNG, WebP, HEIC/HEIF or PDF, up to 10 MB and 20 PDF pages. Send one script page per request so a failed page can be retried or removed on its own.",
    }),
  }),
);

export const DocumentTextSchema = registry.register(
  "DocumentText",
  z.object({
    status: z
      .literal("ready")
      .describe("Only a readable upload is ready; an unreadable one returns UNREADABLE_UPLOAD."),
    text: z.string().min(1).describe("Transcribed text, pages in order, paragraph breaks kept."),
    mimeType: DocumentMimeTypeSchema.describe("The type the file content was read as."),
    characters: z.int().min(1),
    pageCount: z
      .int()
      .min(1)
      .nullable()
      .describe(
        "1 for an image. For a PDF, its page count, or null when the file does not show it.",
      ),
  }),
);

export const DocumentTextResponseSchema = registry.register(
  "DocumentTextResponse",
  z.object({ data: DocumentTextSchema }),
);

const errorContent = { "application/json": { schema: ErrorEnvelopeSchema } };

registry.registerPath({
  method: "post",
  path: "/documents/ocr",
  operationId: "readDocumentText",
  tags: ["documents"],
  summary: "Read the handwriting in an uploaded image or PDF.",
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { "multipart/form-data": { schema: OcrUploadBodySchema } },
    },
  },
  responses: {
    200: {
      description: "The upload was read; its text is ready.",
      content: { "application/json": { schema: DocumentTextResponseSchema } },
    },
    400: {
      description:
        "No file, more than one file, a file over 10 MB, a PDF over 20 pages or a type that is not allowed.",
      content: errorContent,
    },
    401: errorResponses[401],
    422: {
      description: "UNREADABLE_UPLOAD: the file is empty, damaged or has no readable writing.",
      content: errorContent,
    },
    503: { description: "PROVIDER_UNAVAILABLE: every OCR model failed.", content: errorContent },
  },
});

# documents

Owner: Goodness. Task: AI-13.

`POST /api/v1/documents/ocr` reads the handwriting in one uploaded image or PDF and returns its text.

| File                      | What it does                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| `documents.routes.ts`     | `authenticate → singleUpload → controller`                                                          |
| `documents.upload.ts`     | multer, in memory: one file in the `file` field, at most 10 MB; multer errors → `VALIDATION_FAILED` |
| `documents.controller.ts` | Reads `req.user` and `req.file`, calls `readDocument`, sends `{ data }`                             |
| `documents.service.ts`    | Allowlist + signature check + encoding (`ai/ocr.ts`), the `ocr-handwriting` call, reply reading     |
| `documents.schemas.ts`    | Zod schemas and the OpenAPI registration                                                            |

## Rules

- **Allowlist and encoding stay together.** `ocrMediaPart` in `src/ai/ocr.ts` checks the declared type (JPEG, PNG, WebP, HEIC/HEIF, PDF; `image/jpg` is read as `image/jpeg`), checks the file's leading bytes, then base64-encodes it with the type the bytes really are.
- **An unreadable upload is never "ready".** A `ReadyDocument` is built only from readable text. Empty files, damaged files and replies that are `[UNREADABLE]` or have no letters or digits return `422 UNREADABLE_UPLOAD` with `details.reason` (`EMPTY_FILE`, `UNRECOGNISED_CONTENT`, `NO_READABLE_TEXT`). Files that fail the checks never reach a model.
- Files are read in memory and never stored or logged. The AI call is metered against the signed-in user (`promptVersion` `v1`).

## Errors

| Status | Code                   | When                                                                   |
| ------ | ---------------------- | ---------------------------------------------------------------------- |
| 400    | `VALIDATION_FAILED`    | No file, more than one file, wrong field, over 10 MB, type not allowed |
| 401    | `UNAUTHENTICATED`      | Missing or invalid token                                               |
| 422    | `UNREADABLE_UPLOAD`    | Empty, damaged or no readable writing                                  |
| 503    | `PROVIDER_UNAVAILABLE` | Both OCR models failed                                                 |

## Using it from another module

`assessments` (AI-14) imports `createDocumentsService` from `documents/index.ts` and calls `readDocument(userId, { bytes, mimeType })`. Only an `ok` result may move a script to `ocr_done`; an `UNREADABLE_UPLOAD` error moves it to `ocr_failed`.

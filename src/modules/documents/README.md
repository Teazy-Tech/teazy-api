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

## Limits

- One file per request, at most **10 MB**.
- A PDF may have at most **20 pages** (`MAX_PDF_PAGES` in `src/ai/ocr.ts`; the subject tests went up to 19-page booklets). The pages are counted from the file's page objects before any model is called. A PDF whose pages can't be counted (for example a compressed page tree) is let through and `pageCount` is `null`.

## Responses

A readable upload returns `200`:

```json
{
  "data": {
    "status": "ready",
    "text": "1. (a) Photosynthesis is the process by which green plants make food...\n\n(b) Chlorophyll absorbs light energy.",
    "mimeType": "image/jpeg",
    "characters": 110,
    "pageCount": 1
  }
}
```

`text` has every page in order with paragraph breaks kept. `pageCount` is `1` for an image, the page count for a PDF, or `null` when a PDF doesn't show it.

An unreadable upload returns `422` and no `data`:

```json
{
  "error": {
    "code": "UNREADABLE_UPLOAD",
    "message": "We couldn't read any writing in this upload. Try a clearer, well-lit photo or scan.",
    "details": { "reason": "NO_READABLE_TEXT" },
    "requestId": "..."
  }
}
```

## Multi-page scripts: which page failed

The model reads a whole file in one call, so for a multi-page PDF it can't say which page it couldn't read. To retry or remove one bad page without losing the others (WEB-16), **send one script page per request**, as an image or a one-page PDF. Each page then has its own `200` or `422`, so the review screen knows exactly which page failed. A retry is the same request again with a new photo of that page; nothing is stored between requests.

`assessments` (AI-14) will work the same way: it reads each page of a script separately and records a status per page.

## Errors

| Status | Code                   | When                                                                                      |
| ------ | ---------------------- | ----------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_FAILED`    | No file, more than one file, wrong field, over 10 MB, PDF over 20 pages, type not allowed |
| 401    | `UNAUTHENTICATED`      | Missing or invalid token                                                                  |
| 422    | `UNREADABLE_UPLOAD`    | Empty, damaged or no readable writing                                                     |
| 503    | `PROVIDER_UNAVAILABLE` | Both OCR models failed                                                                    |

## Using it from another module

`assessments` (AI-14) imports `createDocumentsService` from `documents/index.ts` and calls `readDocument(userId, { bytes, mimeType })`. Only an `ok` result may move a script to `ocr_done`; an `UNREADABLE_UPLOAD` error moves it to `ocr_failed`.

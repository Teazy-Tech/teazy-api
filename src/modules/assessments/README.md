# assessments (AI-14)

Owner: Goodness, with Toye. Single-script marking, built from Princess's 16 Dec 2026 status document on the handwritten exam marker.

This is the **contract**: schemas, routes and OpenAPI registration, with every endpoint answering `501 Not Implemented` until the service lands on `feat/AI-14-assessments`. The web side (WEB-16) can run `pnpm codegen` and build against `pnpm mock` now.

| File                        | What it does                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| `assessments.schemas.ts`    | Zod schemas and the 14 operations in the OpenAPI registry                                           |
| `assessments.routes.ts`     | `authenticate → validate (or upload) → controller` per route                                        |
| `assessments.controller.ts` | 501 for every route                                                                                 |
| `assessments.state.ts`      | Script states as a pure `transition(state, event)`; release only from `reviewed`; mark-change rules |
| `assessments.flags.ts`      | Structured review flags (page, question, excerpt, reason) and the two-reading comparison            |

Pages are uploaded one per request, so one bad page can be retried (`PUT`) or removed (`DELETE`) without losing the others. A PDF of up to 20 pages can also be sent to `POST .../pages`: the API splits it and creates one page per PDF page (`sourcePage` says which).

## Reading and marking run after the response

Two readings per page, and marking a long script, take longer than the 30-second request timeout, so these answer `202` and the work carries on:

| Request                            | Answers                                 | Poll `GET /assessments/{id}` until                                                             |
| ---------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `POST /assessments/{id}/pages`     | `202`, the new pages in state `pending` | each page is `read` or `unreadable`; a failed reading sets the page's `readError`              |
| `PUT /assessments/{id}/pages/{id}` | `202`, the page back in `pending`       | the same                                                                                       |
| `POST /assessments/{id}/mark`      | `202`, the script in state `marking`    | it is `marked`; if no model could mark it, it is back in `teacher_checked` with `markingError` |

A failed marking uses no quota.

## Page images

`GET /assessments/{id}/pages/{pageId}/image` returns the page as uploaded, with its own `Content-Type` (a PDF page comes back as a one-page PDF), so the review screen can show it beside its reading after a reload.

## List

`GET /assessments?state=marked&limit=20&cursor=…` returns scripts newest first with `meta.nextCursor`, like `/workspace`. `state` is optional.

```http
POST /api/v1/assessments/{id}/pages   (multipart, file=script.pdf, 3 pages)
202 {"data":[{"id":"…","position":1,"status":"pending","sourcePage":1,…},{"position":2,…},{"position":3,…}]}

POST /api/v1/assessments/{id}/mark   (script still uploaded)
409 {"error":{"code":"CONFLICT","details":{"state":"uploaded"}}}
```

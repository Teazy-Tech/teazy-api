# lessons (AI-10)

Lesson notes for classroom and online teaching: generated over server-sent
events, saved per teacher, editable, with diagram images on request.

## Endpoints

All routes need a Supabase access token. Every query is scoped by the
`userId` from the verified token; another user's lesson is always `404`.

| Method   | Path                  | What it does                                                                  |
| -------- | --------------------- | ----------------------------------------------------------------------------- |
| `POST`   | `/lessons`            | Generates a lesson and streams it as server-sent events, then saves it        |
| `GET`    | `/lessons/:id`        | Returns one saved lesson                                                      |
| `PATCH`  | `/lessons/:id`        | Teacher edit of `title` and/or `content`; records the line diff               |
| `DELETE` | `/lessons/:id`        | Deletes the lesson and its edit history                                       |
| `POST`   | `/lessons/:id/images` | Three teaching diagrams for the lesson as data URLs (`null` where one failed) |

### Request body for `POST /lessons`

- `environment`: `"classroom"` (default) or `"online"`.
- Classroom needs `curriculum` (for example `"Nigeria (NERDC)"`) and `classLevel`.
- Online needs `ageGroup` and `platform`.
- Always: `subject`, `topic`. Optional: `duration`, `teachingStyle`,
  `objectives`, `additionalInstructions`, `language` (default `"English"`),
  `title` (default `"<subject>: <topic>"`).

### Event stream

```text
event: delta
data: {"text":"# The water cycle\n"}

event: done
data: {"data":{"id":"…","title":"…","content":"…", …}}
```

If generation fails after text has been sent, the stream ends with
`event: error` and the standard error envelope. A failure before any text
(quota, validation, provider down) is a normal JSON error response, for
example `429 QUOTA_EXCEEDED` or `503 PROVIDER_UNAVAILABLE`. When the client
disconnects, the model call is cancelled.

## Quota boundary

`createLessonsModule(db, { quota })` takes a `GenerationQuota`:

```ts
interface GenerationQuota {
  reserve(userId: string, kind: GenerationKind): Promise<QuotaReservation | null>;
}
interface QuotaReservation {
  commit(): Promise<void>; // generation saved
  release(): Promise<void>; // generation failed or was cancelled
}
```

The service reserves one `"lesson"` before calling the model, commits after
the lesson is saved and releases on any failure, so a failed generation uses
no allowance. `null` from `reserve` returns `429 QUOTA_EXCEEDED`. API-04's
store implements this interface; with no `quota` option the module uses
`unlimitedQuota`.
The quizzes and resources modules import the same types from this module's
`index.ts`.

## Teacher edits

`PATCH` with new `content` stores a row in `lesson_edits`
(migration `0002_ai10_lesson_edits.sql`) in the same transaction as the update:

- `before_source`: `ai` for the first edit, `teacher` after that, so the
  AI-vs-teacher difference is always recoverable.
- `diff`: a line diff where unchanged runs are stored as a count and inserted
  or deleted lines in full; `inserted_lines` and `deleted_lines` for reporting.

## AI layer

- Prompts: `src/ai/prompts/lesson-classroom`, `lesson-online`, `lesson-images` (v1).
- Text: `AiGateway.stream` with the `lesson-classroom` / `lesson-online` routes.
  It falls back to the second model only if the first fails before sending
  any text.
- Images: `createImageGateway` with the `lesson-images` route
  (Gemini image model, OpenAI image model as fallback).

## Files

| File                    | Layer                                      |
| ----------------------- | ------------------------------------------ |
| `lessons.schemas.ts`    | Zod contract and OpenAPI registration      |
| `lessons.routes.ts`     | authenticate → validate → controller       |
| `lessons.controller.ts` | HTTP and the event stream                  |
| `lessons.service.ts`    | Quota, generation, edits, images           |
| `lessons.repository.ts` | `saved_lessons` and `lesson_edits` queries |
| `lessons.diff.ts`       | Line diff for teacher edits                |
| `lessons.types.ts`      | `GenerationQuota` boundary                 |
| `index.ts`              | `createLessonsModule(db, options?)`        |

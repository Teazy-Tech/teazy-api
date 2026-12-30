# resources (AI-12)

Teaching resources generated as structured JSON: worksheets, slide decks and
rubrics, saved per teacher, plus pictures for slides and worksheet questions.

## Endpoints

All routes need a Supabase access token. Every query is scoped by the
`userId` from the verified token; another user's resource is always `404`.

| Method   | Path                | What it does                                                       |
| -------- | ------------------- | ------------------------------------------------------------------ |
| `POST`   | `/resources`        | Generates a `worksheet`, `slides` or `rubric` and saves it (`201`) |
| `POST`   | `/resources/images` | One picture per image prompt (slides or worksheet style)           |
| `GET`    | `/resources`        | Your resources, newest first; `?kind=` filters                     |
| `GET`    | `/resources/:id`    | One resource                                                       |
| `PATCH`  | `/resources/:id`    | Rename (`title`) and/or save edited `content` for the same kind    |
| `DELETE` | `/resources/:id`    | Deletes the resource                                               |

`POST /resources` takes `kind`, `topic` and optional `subject`, `level`,
`details` (number or type of questions), `notes` (lesson text to build from),
`audience` (`k12` default, or `higher-ed`) and `title` (defaults to the
generated title).

## Output

Each kind goes through `AiGateway.generateStructured` with its schema, so a
saved resource always matches it:

- **worksheet** (`resource-worksheet`): `{ title, subject, level, topic, ageBand,
instructions, totalMarks, sections[{ heading, instructions, format, questions[] }] }`.
  The model output is passed through `normalizeWorksheet` (`src/ai/repairs/worksheet.ts`)
  before validation, and sections are limited to two formats unless the
  teacher asked for more, so the frontend needs no repair.
- **slides** (`resource-slides`): `{ title, subtitle, slides[{ title, bullets, notes, imagePrompt }] }`.
- **rubric** (`resource-rubric`): `{ title, levels, criteria[{ name, weight, descriptors }] }`.

Prompts are `src/ai/prompts/resource-*/v1.md`, built in `src/ai/resources.ts`.
A saved resource keeps `kind`, `title`, the JSON in `content` and
`{ topic, subject, level, audience }` in `metadata` (`saved_resources`).
`PATCH` content is validated against the schema for the resource's kind.

## Images

`POST /resources/images` takes `prompts` (1 to 14), `topic` and `style`
(`slides` default, or `worksheet` for black-and-white line art). Each prompt is
sent as `"<prompt>. Topic: <topic>. <style>"` to the `slide-images` route
(OpenAI image model at 1536x1024, Gemini image model as fallback). The answer
has one PNG data URL per prompt, `null` where that picture failed, and `503` if
none could be made.

## Quota

`createResourcesModule(db, { quota })` takes the `GenerationQuota` from the
lessons module. Worksheets use kind `"worksheet"`, slide decks `"slides"`;
rubrics use no allowance. Reserve before the model call, commit after the
save, release on failure; no allowance left returns `429 QUOTA_EXCEEDED`.

## Files

| File                      | Layer                                 |
| ------------------------- | ------------------------------------- |
| `resources.schemas.ts`    | Zod contract and OpenAPI registration |
| `resources.routes.ts`     | authenticate → validate → controller  |
| `resources.controller.ts` | HTTP                                  |
| `resources.service.ts`    | Quota, generation, images, CRUD       |
| `resources.repository.ts` | `saved_resources` queries             |
| `index.ts`                | `createResourcesModule(db, options?)` |

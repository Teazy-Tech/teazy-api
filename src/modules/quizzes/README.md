# quizzes (AI-11)

Quizzes generated from a lesson: multiple-choice and short-answer questions
with a marking guide, saved per teacher.

## Endpoints

All routes need a Supabase access token. Every query is scoped by the
`userId` from the verified token; another user's quiz is always `404`.

| Method   | Path           | What it does                                               |
| -------- | -------------- | ---------------------------------------------------------- |
| `POST`   | `/quizzes`     | Generates a quiz from `lessonContent` and saves it (`201`) |
| `GET`    | `/quizzes`     | Your quizzes, newest first                                 |
| `GET`    | `/quizzes/:id` | One quiz                                                   |
| `PATCH`  | `/quizzes/:id` | Rename (`title`) and/or replace the questions (`quiz`)     |
| `DELETE` | `/quizzes/:id` | Deletes the quiz                                           |

`POST /quizzes` needs `lessonContent`, `subject` and `classLevel`; `curriculum`,
`topic`, `title` and `language` (default `"English"`) are optional. Subject and
class are stored with the quiz.

The teacher sets the length with `multipleChoiceCount` (1 to 30, default 8)
and `shortAnswerCount` (0 to 15, default 2). Counts outside those ranges, or
not whole numbers, return `400`.

```http
POST /api/v1/quizzes
{"lessonContent":"…","subject":"Basic Science","classLevel":"JSS 1","multipleChoiceCount":15,"shortAnswerCount":0}
201 {"data":{"quiz":{"multipleChoice":[…15 items…],"shortAnswer":[]},"markingGuide":{"totalMarks":15,…},…}}
```

## Quiz shape

```json
{
  "multipleChoice": [
    { "question": "…", "options": { "A": "…", "B": "…", "C": "…", "D": "…" }, "answer": "A" }
  ],
  "shortAnswer": [{ "question": "…", "answer": "…" }]
}
```

The model is asked for exactly the requested counts
(`src/ai/prompts/quiz/v2.md`, first 4,000 characters of the lesson). If it
returns more, the extra questions are dropped; if it returns fewer, the quiz is
saved as returned and the teacher can add questions with `PATCH`. Output
goes through `AiGateway.generateStructured` with `QuizContentSchema`, so a saved
quiz always matches the schema; if the retry is still invalid the request
fails with `503` and nothing is saved.

## Marking guide

Every response carries `markingGuide`, built from the questions: 1 mark per
multiple-choice question and 2 marks per short answer, numbered in display
order (short answers follow the multiple-choice questions), with `totalMarks`.
It is rebuilt whenever the teacher edits the questions.

## Quota

`createQuizzesModule(db, { quota })` takes the `GenerationQuota` from the
lessons module with kind `"quiz"`: reserve before the model call, commit after
the save, release on failure. No allowance left returns `429 QUOTA_EXCEEDED`.

## Files

| File                    | Layer                                  |
| ----------------------- | -------------------------------------- |
| `quizzes.schemas.ts`    | Zod contract and OpenAPI registration  |
| `quizzes.routes.ts`     | authenticate → validate → controller   |
| `quizzes.controller.ts` | HTTP                                   |
| `quizzes.service.ts`    | Quota, generation, marking guide, CRUD |
| `quizzes.repository.ts` | `saved_quizzes` queries                |
| `index.ts`              | `createQuizzesModule(db, options?)`    |

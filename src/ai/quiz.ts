import type { GenerateRequest } from "./types.js";

/**
 * Quiz requests (AI-11). v1 (`prompts/quiz/v1.md`) is the legacy prompt with a
 * fixed 8 + 2 questions. v2 (`prompts/quiz/v2.md`) is v1 with the teacher's
 * question counts in place of the fixed numbers.
 */

export const QUIZ_PROMPT_VERSION = "v2";

/** Only the start of the lesson is sent, as in the legacy function. */
export const QUIZ_LESSON_CHARS = 4000;

/** Legacy defaults, used when the teacher gives no counts. */
export const DEFAULT_MULTIPLE_CHOICE_COUNT = 8;
export const DEFAULT_SHORT_ANSWER_COUNT = 2;
export const MAX_MULTIPLE_CHOICE_COUNT = 30;
export const MAX_SHORT_ANSWER_COUNT = 15;

export interface QuizCounts {
  multipleChoice: number;
  shortAnswer: number;
}

export function buildQuizSystemPrompt(language: string, counts?: QuizCounts): string {
  const multipleChoice = counts?.multipleChoice ?? DEFAULT_MULTIPLE_CHOICE_COUNT;
  const shortAnswer = counts?.shortAnswer ?? DEFAULT_SHORT_ANSWER_COUNT;
  return `Quiz generator for African teachers. Output ONLY raw JSON (no markdown):
{"multipleChoice":[{"question":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"answer":"A"}],"shortAnswer":[{"question":"...","answer":"..."}]}
- Exactly ${multipleChoice} multiple choice + ${shortAnswer} short answer
- Mix of recall, understanding, application
- Language: ${language}`;
}

export function buildQuizRequest(input: {
  lessonContent: string;
  language: string;
  counts?: QuizCounts;
}): GenerateRequest {
  return {
    messages: [
      { role: "system", content: buildQuizSystemPrompt(input.language, input.counts) },
      {
        role: "user",
        content: `Generate a quiz from this lesson:\n\n${input.lessonContent.slice(0, QUIZ_LESSON_CHARS)}`,
      },
    ],
  };
}

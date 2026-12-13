import type { GenerateRequest } from "./types.js";

/** Quiz requests (AI-11). The system prompt is `prompts/quiz/v1.md`, verbatim. */

export const QUIZ_PROMPT_VERSION = "v1";

/** Only the start of the lesson is sent, as in the legacy function. */
export const QUIZ_LESSON_CHARS = 4000;

export function buildQuizSystemPrompt(language: string): string {
  return `Quiz generator for African teachers. Output ONLY raw JSON (no markdown):
{"multipleChoice":[{"question":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"answer":"A"}],"shortAnswer":[{"question":"...","answer":"..."}]}
- 8 multiple choice + 2 short answer
- Mix of recall, understanding, application
- Language: ${language}`;
}

export function buildQuizRequest(input: {
  lessonContent: string;
  language: string;
}): GenerateRequest {
  return {
    messages: [
      { role: "system", content: buildQuizSystemPrompt(input.language) },
      {
        role: "user",
        content: `Generate a quiz from this lesson:\n\n${input.lessonContent.slice(0, QUIZ_LESSON_CHARS)}`,
      },
    ],
  };
}

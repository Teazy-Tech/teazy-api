import { describe, expect, it } from "vitest";
import { buildQuizRequest, QUIZ_LESSON_CHARS } from "./quiz.js";

describe("quiz request", () => {
  it("uses the v1 system prompt with the language and sends only the start of the lesson", () => {
    const lesson = "Synthetic lesson. ".repeat(500);
    const request = buildQuizRequest({ lessonContent: lesson, language: "Yoruba" });

    const system = String(request.messages[0]?.content);
    expect(system).toContain("8 multiple choice + 2 short answer");
    expect(system).toContain("Language: Yoruba");
    const user = String(request.messages[1]?.content);
    expect(user.startsWith("Generate a quiz from this lesson:\n\n")).toBe(true);
    expect(user.length).toBe("Generate a quiz from this lesson:\n\n".length + QUIZ_LESSON_CHARS);
  });
});

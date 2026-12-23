import { describe, expect, it } from "vitest";
import { buildQuizRequest, QUIZ_LESSON_CHARS, QUIZ_PROMPT_VERSION } from "./quiz.js";

describe("quiz request", () => {
  it("defaults to the legacy 8 + 2 and sends only the start of the lesson", () => {
    const lesson = "Synthetic lesson. ".repeat(500);
    const request = buildQuizRequest({ lessonContent: lesson, language: "Yoruba" });

    const system = String(request.messages[0]?.content);
    expect(QUIZ_PROMPT_VERSION).toBe("v2");
    expect(system).toContain("Exactly 8 multiple choice + 2 short answer");
    expect(system).toContain("Language: Yoruba");
    const user = String(request.messages[1]?.content);
    expect(user.startsWith("Generate a quiz from this lesson:\n\n")).toBe(true);
    expect(user.length).toBe("Generate a quiz from this lesson:\n\n".length + QUIZ_LESSON_CHARS);
  });

  it("puts the teacher's counts in the prompt", () => {
    const request = buildQuizRequest({
      lessonContent: "Synthetic lesson.",
      language: "English",
      counts: { multipleChoice: 15, shortAnswer: 0 },
    });
    expect(String(request.messages[0]?.content)).toContain(
      "Exactly 15 multiple choice + 0 short answer",
    );
  });
});

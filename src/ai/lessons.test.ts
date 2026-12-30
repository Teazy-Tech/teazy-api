import { describe, expect, it } from "vitest";
import { buildLessonImagePromptList, buildLessonRequest } from "./lessons.js";

describe("lesson requests", () => {
  it("builds a classroom request with the curriculum and a 40 minute default", () => {
    const { task, request } = buildLessonRequest({
      environment: "classroom",
      curriculum: "Nigeria (NERDC)",
      subject: "Basic Science",
      classLevel: "JSS 1",
      topic: "The water cycle",
      language: "English",
    });

    expect(task).toBe("lesson-classroom");
    expect(request.messages.map((message) => message.role)).toEqual(["system", "user"]);
    const user = String(request.messages[1]?.content);
    expect(user).toContain("The water cycle");
    expect(user).toContain("40 minutes");
  });

  it("builds an online request with age group, platform and a 45 minute default", () => {
    const { task, request } = buildLessonRequest({
      environment: "online",
      subject: "Coding",
      ageGroup: "10-12",
      platform: "Zoom",
      topic: "Loops",
      language: "English",
      objectives: "Write a loop",
    });

    expect(task).toBe("lesson-online");
    const user = String(request.messages[1]?.content);
    expect(user).toContain("Zoom");
    expect(user).toContain("45 minutes");
    expect(user).toContain("Write a loop");
  });

  it("makes three image prompts that name the topic", () => {
    const prompts = buildLessonImagePromptList({
      subject: "Basic Science",
      classLevel: "JSS 1",
      topic: "The water cycle",
      curriculum: "Nigeria (NERDC)",
    });

    expect(prompts).toHaveLength(3);
    for (const prompt of prompts) expect(prompt).toContain("The water cycle");
  });
});

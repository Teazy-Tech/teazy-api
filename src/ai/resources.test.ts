import { describe, expect, it } from "vitest";
import { buildResourceRequest, buildSlideImagePrompt, limitWorksheetFormats } from "./resources.js";

describe("resource requests", () => {
  it("puts the kind's shape in the system prompt and the request in tags", () => {
    const { task, request } = buildResourceRequest({
      kind: "rubric",
      audience: "higher-ed",
      topic: "Lab reports",
      notes: "Focus on method.",
    });

    expect(task).toBe("resource-rubric");
    const system = String(request.messages[0]?.content);
    expect(system).toContain("higher education students (university/college)");
    expect(system).toContain("weights sum to 100");
    expect(String(request.messages[1]?.content)).toBe(
      "<request>Topic: Lab reports\nSubject: not specified\nLevel: not specified\nExtra details: none\nTeacher notes:\nFocus on method.</request>",
    );
  });

  it.each([
    ["worksheet", "resource-worksheet", "classroom-ready worksheet"],
    ["slides", "resource-slides", "10-14 slides"],
  ] as const)("routes %s to %s", (kind, task, phrase) => {
    const built = buildResourceRequest({ kind, audience: "k12", topic: "Fractions" });
    expect(built.task).toBe(task);
    expect(String(built.request.messages[0]?.content)).toContain(phrase);
    expect(String(built.request.messages[0]?.content)).toContain("K12 school pupils");
  });

  it("keeps at most two section formats unless more were asked for", () => {
    const sheet = { sections: ["mcq", "short", "mcq", "long"].map((format) => ({ format })) };

    expect(limitWorksheetFormats(sheet, undefined).sections.map((s) => s.format)).toEqual([
      "mcq",
      "short",
      "mcq",
    ]);
    expect(
      limitWorksheetFormats(sheet, "multiple choice, short answer and essay").sections,
    ).toHaveLength(4);
  });

  it("builds the slide image prompt with the topic and style", () => {
    expect(buildSlideImagePrompt("A labelled leaf", "Photosynthesis", "slides")).toMatch(
      /^A labelled leaf\. Topic: Photosynthesis\. Clean, modern educational illustration/,
    );
  });
});

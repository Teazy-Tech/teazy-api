import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseStructured } from "../structured.js";
import { normalizeWorksheet, stripNum } from "./worksheet.js";

describe("normalizeWorksheet", () => {
  it("removes duplicate numbering without touching maths blanks", () => {
    expect(stripNum("1. Which part?")).toBe("Which part?");
    expect(stripNum("Section A: Multiple choice")).toBe("Multiple choice");
    expect(stripNum("1/3 + 1/5 = ___")).toBe("1/3 + 1/5 = ___");
  });

  it("totals marks and fills missing fields", () => {
    const ws = normalizeWorksheet({
      title: "T",
      sections: [
        {
          heading: "A",
          format: "short",
          questions: [
            { question: "Q", marks: 2, answer: "X" },
            { prompt: "R", marks: 3, answer: "Y" },
          ],
        },
      ],
    });
    expect(ws.totalMarks).toBe(5);
    expect(ws.ageBand).toBe("primary");
    expect(ws.sections[0]?.questions[0]?.prompt).toBe("Q");
    expect(ws.sections[0]?.questions[0]?.lines).toBeGreaterThanOrEqual(2);
  });

  it("repairs a partial reply so it passes a worksheet schema", () => {
    const schema = z.object({
      title: z.string().min(1),
      ageBand: z.enum(["early", "primary", "secondary", "university"]),
      totalMarks: z.number(),
      sections: z.array(
        z.object({
          heading: z.string(),
          format: z.string(),
          questions: z.array(
            z.object({
              prompt: z.string(),
              marks: z.number(),
              options: z.array(z.string()),
            }),
          ),
        }),
      ),
    });
    const outcome = parseStructured(
      '{"sections":[{"heading":"1. Warm up","questions":[{"question":"2. Name a fraction.","marks":"2"}]}]}',
      schema,
      normalizeWorksheet,
    );
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.data.title).toBe("Worksheet");
      expect(outcome.data.totalMarks).toBe(2);
      expect(outcome.data.sections[0]?.heading).toBe("Warm up");
      expect(outcome.data.sections[0]?.questions[0]?.prompt).toBe("Name a fraction.");
    }
  });
});

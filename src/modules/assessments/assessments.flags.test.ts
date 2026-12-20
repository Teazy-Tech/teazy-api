import { describe, expect, it } from "vitest";
import {
  compareReadings,
  excerpt,
  MAX_DISAGREEMENTS_PER_PAGE,
  ReviewFlagSchema,
} from "./assessments.flags.js";

describe("compareReadings", () => {
  it("flags nothing when both readings agree, ignoring case and spacing", () => {
    expect(
      compareReadings([
        {
          page: 1,
          primary: "1. The water cycle\nEvaporation",
          second: "1.  the water cycle\n\nevaporation",
        },
      ]),
    ).toEqual([]);
  });

  it("flags a line the readers disagree on, with its page and question", () => {
    const flags = compareReadings([
      {
        page: 2,
        primary: "3a. x = 4\nso y = 12",
        second: "3a. x = 4\nso y = 17",
      },
    ]);
    expect(flags).toEqual([
      {
        kind: "reading_disagreement",
        source: "reading",
        page: 2,
        question: "3a",
        excerpt: "so y = 12",
        reason: "The second reading of this line is different. Check what the student wrote.",
      },
    ]);
    expect(ReviewFlagSchema.safeParse(flags[0]).success).toBe(true);
  });

  it("flags indentation the second reader straightened", () => {
    const flags = compareReadings([
      {
        page: 1,
        primary: "2. def total(xs):\n    s = 0\nfor x in xs:\n    s += x",
        second: "2. def total(xs):\n    s = 0\n    for x in xs:\n        s += x",
      },
    ]);
    expect(flags.map((f) => f.kind)).toEqual(["code_indentation", "code_indentation"]);
    expect(flags[0]).toMatchObject({ page: 1, question: "2", excerpt: "for x in xs:" });
  });

  it("flags text only the second reader found", () => {
    const flags = compareReadings([{ page: 1, primary: "1. Yes", second: "1. Yes\n2. No" }]);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ kind: "reading_disagreement", excerpt: "2. No" });
  });

  it("skips pages with no second reading", () => {
    expect(compareReadings([{ page: 1, primary: "anything", second: null }])).toEqual([]);
  });

  it("caps the flags per page", () => {
    const primary = Array.from({ length: 10 }, (_, i) => `line ${i}`).join("\n");
    const second = Array.from({ length: 10 }, (_, i) => `other ${i}`).join("\n");
    expect(compareReadings([{ page: 1, primary, second }])).toHaveLength(
      MAX_DISAGREEMENTS_PER_PAGE,
    );
  });
});

describe("excerpt", () => {
  it("flattens whitespace and cuts long text", () => {
    expect(excerpt("a\n\n  b")).toBe("a b");
    expect(excerpt("x".repeat(400))).toHaveLength(300);
  });
});

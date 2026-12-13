import { describe, expect, it } from "vitest";
import { applyDiff, diffLines, diffStats } from "./lessons.diff.js";

describe("lesson diff", () => {
  it.each([
    ["", ""],
    ["a\nb\nc", "a\nb\nc"],
    ["a\nb\nc", "a\nx\nc"],
    ["", "new\nlines"],
    ["old\nlines", ""],
    ["# Title\nIntro\nStep 1\nStep 2", "# Title\nBetter intro\nStep 1\nStep 1b\nStep 2\nWrap up"],
  ])("rebuilds the edited text from the original (%#)", (before, after) => {
    expect(applyDiff(before, diffLines(before, after))).toBe(after);
  });

  it("stores unchanged lines as a count only", () => {
    const diff = diffLines("a\nb\nc", "a\nx\nc");
    expect(diff).toEqual([
      { op: "equal", count: 1 },
      { op: "delete", lines: ["b"] },
      { op: "insert", lines: ["x"] },
      { op: "equal", count: 1 },
    ]);
    expect(diffStats(diff)).toEqual({ inserted: 1, deleted: 1 });
  });
});

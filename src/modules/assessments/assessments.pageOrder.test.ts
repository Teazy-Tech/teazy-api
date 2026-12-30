import { describe, expect, it } from "vitest";
import { checkPageOrder, printedPageNumber } from "./assessments.pageOrder.js";

describe("printedPageNumber", () => {
  it.each([
    ["Page 3\n1. answer", 3],
    ["1. answer\n- 4 -", 4],
    ["2 of 6\nanswer", 2],
    ["pg. 5\nanswer", 5],
    ["1. answer with 3 apples", null],
  ])("reads %j as %s", (text, expected) => {
    expect(printedPageNumber(text)).toBe(expected);
  });
});

describe("checkPageOrder", () => {
  it("passes pages that are numbered in order", () => {
    const result = checkPageOrder([
      { page: 1, text: "Page 1\n1. a" },
      { page: 2, text: "Page 2\n2. b" },
      { page: 3, text: "Page 3\n3. c" },
    ]);
    expect(result).toMatchObject({ inOrder: true, suggestedOrder: [1, 2, 3], flags: [] });
  });

  it("suggests the printed order for a shuffled upload", () => {
    const result = checkPageOrder([
      { page: 1, text: "Page 2\n3. c" },
      { page: 2, text: "Page 1\n1. a\n2. b" },
      { page: 3, text: "Page 3\n4. d" },
    ]);
    expect(result.inOrder).toBe(false);
    expect(result.suggestedOrder).toEqual([2, 1, 3]);
    expect(result.flags.map((f) => f.reason)).toContain(
      "The printed page numbers suggest the order 2, 1, 3 (upload pages). Check and apply it before marking.",
    );
  });

  it("flags a repeated page number and suggests no order", () => {
    const result = checkPageOrder([
      { page: 1, text: "Page 1\n1. a" },
      { page: 2, text: "Page 1\n1. a" },
    ]);
    expect(result.suggestedOrder).toBeNull();
    expect(result.flags[0]).toMatchObject({ kind: "page_order", page: 2 });
  });

  it("flags a missing page number", () => {
    const result = checkPageOrder([
      { page: 1, text: "Page 1\n1. a" },
      { page: 2, text: "Page 3\n3. c" },
    ]);
    expect(result.flags.map((f) => f.reason)).toContain(
      "Page number 2 not found. A page may be missing.",
    );
  });

  it("flags question numbers that go backwards on unnumbered pages", () => {
    const result = checkPageOrder([
      { page: 1, text: "4. d\n5. e" },
      { page: 2, text: "1. a\n2. b" },
    ]);
    expect(result.suggestedOrder).toBeNull();
    expect(result.flags).toEqual([
      expect.objectContaining({
        page: 2,
        reason:
          "This page starts at question 1, but the page before ended at question 5. The pages may be out of order.",
      }),
    ]);
  });

  it("says nothing for a single page", () => {
    expect(checkPageOrder([{ page: 1, text: "1. a" }]).flags).toEqual([]);
  });
});

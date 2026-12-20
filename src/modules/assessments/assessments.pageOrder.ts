import { excerpt, type ReviewFlag } from "./assessments.flags.js";

/**
 * Page-order check (marker spec §2). Looks at printed page numbers, repeated
 * or missing numbers, question numbers that go backwards between pages, and
 * answers that seem to carry on from one page to the next. When every page
 * has a printed number and the numbers give one order, it suggests that
 * order. Nothing is reordered here: the teacher confirms or applies it.
 */

export interface PageText {
  /** Page in upload order, from 1. */
  page: number;
  text: string;
}

export interface PageOrderResult {
  /** False when the check found a reason to doubt the upload order. */
  inOrder: boolean;
  /** Upload page numbers in the suggested order, or null when no order can be suggested. */
  suggestedOrder: number[] | null;
  printedNumbers: (number | null)[];
  flags: ReviewFlag[];
}

const EDGE_LINES = 3;
const PRINTED_PATTERNS = [
  /^\s*(?:page|pg\.?|p\.)\s*(\d{1,3})(?:\s*(?:of|\/)\s*\d{1,3})?\s*$/i,
  /^\s*[-–—]\s*(\d{1,3})\s*[-–—]\s*$/,
  /^\s*(\d{1,3})\s*(?:of|\/)\s*\d{1,3}\s*$/i,
];
const QUESTION_AT_START =
  /^\s*(?:q(?:uestion)?\.?\s*)?(\d{1,3})\s*(?:\(?[a-z]\)?|[ivx]{1,4})?[.):]/i;
const CONTINUES = /(?:\b(?:and|the|of|to|because|so|then|=|\+|-)|[,=(+\-×÷])\s*$/i;
const CONTINUED = /^\s*(?:cont(?:inued|'d|\.)?|\(cont)/i;

function lines(text: string): string[] {
  return text.split("\n").filter((line) => line.trim() !== "");
}

/** A page number written on its own line at the top or bottom of the page. */
export function printedPageNumber(text: string): number | null {
  const all = lines(text);
  const edges = [...all.slice(0, EDGE_LINES), ...all.slice(-EDGE_LINES)];
  for (const line of edges) {
    for (const pattern of PRINTED_PATTERNS) {
      const match = pattern.exec(line);
      if (match?.[1] !== undefined) return Number(match[1]);
    }
  }
  return null;
}

function questionNumbers(text: string): number[] {
  return lines(text).flatMap((line) => {
    const match = QUESTION_AT_START.exec(line);
    return match?.[1] === undefined ? [] : [Number(match[1])];
  });
}

function flag(page: number | null, reason: string, text?: string): ReviewFlag {
  return {
    kind: "page_order",
    source: "page_order",
    page,
    question: null,
    excerpt: text === undefined ? null : excerpt(text),
    reason,
  };
}

export function checkPageOrder(pages: PageText[]): PageOrderResult {
  const printed = pages.map((p) => printedPageNumber(p.text));
  const flags: ReviewFlag[] = [];

  const seen = new Map<number, number>();
  printed.forEach((value, index) => {
    if (value === null) return;
    const earlier = seen.get(value);
    if (earlier !== undefined) {
      flags.push(
        flag(
          pages[index]!.page,
          `This page and page ${earlier} both show page number ${value}. One may be a duplicate photo.`,
        ),
      );
    } else {
      seen.set(value, pages[index]!.page);
    }
  });

  const allNumbered = printed.every((value) => value !== null);
  let suggestedOrder: number[] | null = null;
  if (allNumbered && seen.size === pages.length) {
    const numbers = printed as number[];
    const sorted = [...numbers].sort((x, y) => x - y);
    const first = sorted[0]!;
    const missing = sorted.flatMap((value, i) =>
      i > 0 && value !== sorted[i - 1]! + 1
        ? Array.from({ length: value - sorted[i - 1]! - 1 }, (_, k) => sorted[i - 1]! + k + 1)
        : [],
    );
    if (missing.length > 0) {
      flags.push(
        flag(
          null,
          `Page number${missing.length > 1 ? "s" : ""} ${missing.join(", ")} not found. A page may be missing.`,
        ),
      );
    }
    if (first !== 1) {
      flags.push(flag(null, `The first printed page number is ${first}. Page 1 may be missing.`));
    }
    suggestedOrder = pages
      .map((p, i) => ({ page: p.page, printed: numbers[i]! }))
      .sort((x, y) => x.printed - y.printed)
      .map((p) => p.page);
    if (suggestedOrder.some((page, i) => page !== pages[i]!.page)) {
      flags.push(
        flag(
          null,
          `The printed page numbers suggest the order ${suggestedOrder.join(", ")} (upload pages). Check and apply it before marking.`,
        ),
      );
    }
  }

  for (let i = 1; i < pages.length; i++) {
    const before = questionNumbers(pages[i - 1]!.text);
    const after = questionNumbers(pages[i]!.text);
    const last = before.at(-1);
    const next = after[0];
    if (last !== undefined && next !== undefined && next < last) {
      flags.push(
        flag(
          pages[i]!.page,
          `This page starts at question ${next}, but the page before ended at question ${last}. The pages may be out of order.`,
          lines(pages[i]!.text)[0],
        ),
      );
    }
    const lastLine = lines(pages[i - 1]!.text).at(-1);
    const firstLine = lines(pages[i]!.text)[0];
    if (
      lastLine !== undefined &&
      firstLine !== undefined &&
      CONTINUED.test(firstLine) &&
      !CONTINUES.test(lastLine)
    ) {
      flags.push(
        flag(
          pages[i]!.page,
          "This page says it continues an answer, but the page before doesn't look unfinished.",
          firstLine,
        ),
      );
    }
  }

  return {
    inOrder: flags.length === 0,
    suggestedOrder,
    printedNumbers: printed,
    flags,
  };
}

import { z } from "zod";

/**
 * Structured review flags (marker spec, 16 Dec status doc §1). Each flag says
 * what a teacher should check, where (page and question) and why, with the
 * excerpt it is about. Flags come from the readings, the page-order check,
 * the upload photo check and the marking check; the review screen lists them.
 */

export const FLAG_KINDS = [
  "unclear_handwriting",
  "unclear_symbol",
  "diagram",
  "code_indentation",
  "uncertain_criterion",
  "scheme_interpretation",
  "alternative_method",
  "carried_forward_error",
  "photo_quality",
  "reading_disagreement",
  "page_order",
  "total_mismatch",
  "allocation_mismatch",
  "low_confidence",
] as const;

export type FlagKind = (typeof FLAG_KINDS)[number];

export const FLAG_SOURCES = ["reading", "page_order", "photo", "marking"] as const;
export type FlagSource = (typeof FLAG_SOURCES)[number];

const EXCERPT_CHARS = 300;

export const ReviewFlagSchema = z.object({
  kind: z.enum(FLAG_KINDS),
  source: z.enum(FLAG_SOURCES),
  page: z.int().min(1).nullable().describe("Page in upload order, or null for the whole script."),
  question: z.string().max(50).nullable().describe('As on the script, e.g. "2b", or null.'),
  excerpt: z.string().max(EXCERPT_CHARS).nullable(),
  reason: z.string().min(1).max(500).describe("Why the teacher should check it, in plain words."),
});

export type ReviewFlag = z.infer<typeof ReviewFlagSchema>;

export function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= EXCERPT_CHARS ? flat : `${flat.slice(0, EXCERPT_CHARS - 1)}…`;
}

export interface PageReadings {
  /** Page in upload order, from 1. */
  page: number;
  primary: string;
  /** The second reader's text, or null when its call failed (the primary goes on alone). */
  second: string | null;
}

/** At most this many disagreement flags per page, so one bad page doesn't bury the rest. */
export const MAX_DISAGREEMENTS_PER_PAGE = 3;

const normalise = (line: string) => line.toLowerCase().replace(/\s+/g, " ").trim();
const indent = (line: string) => /^[ \t]*/.exec(line)?.[0].replace(/\t/g, "    ").length ?? 0;
const QUESTION_AT_START =
  /^\s*(?:q(?:uestion)?\.?\s*)?(\d{1,3}\s*(?:\(?[a-z]\)?|[ivx]{1,4})?)[.):]/i;

/** Longest common subsequence of two line lists by normalised text; returns matched index pairs. */
function matchLines(a: string[], b: string[]): [number, number][] {
  const an = a.map(normalise);
  const bn = b.map(normalise);
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i]![j] =
        an[i] === bn[j]
          ? table[i + 1]![j + 1]! + 1
          : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (an[i] === bn[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

function questionBefore(lines: string[], index: number): string | null {
  for (let i = index; i >= 0; i--) {
    const match = QUESTION_AT_START.exec(lines[i] ?? "");
    if (match?.[1] !== undefined) return match[1].replace(/[\s()]/g, "");
  }
  return null;
}

/**
 * Compares the two independent readings of each page. A line the readers
 * disagree on becomes a `reading_disagreement` flag; a line whose text matches
 * but whose indentation differs becomes `code_indentation`, because a reader
 * that straightens indentation can make wrong code look right. Blank lines are
 * ignored. When the second reading is missing, nothing is flagged.
 */
export function compareReadings(pages: PageReadings[]): ReviewFlag[] {
  const flags: ReviewFlag[] = [];
  for (const { page, primary, second } of pages) {
    if (second === null) continue;
    const a = primary.split("\n").filter((line) => line.trim() !== "");
    const b = second.split("\n").filter((line) => line.trim() !== "");
    const pairs = matchLines(a, b);
    const pageFlags: ReviewFlag[] = [];

    for (const [i, j] of pairs) {
      if (indent(a[i]!) !== indent(b[j]!)) {
        pageFlags.push({
          kind: "code_indentation",
          source: "reading",
          page,
          question: questionBefore(a, i),
          excerpt: excerpt(a[i]!),
          reason:
            "The two readings indent this line differently. Check the indentation on the page, as it can change whether the code is correct.",
        });
      }
    }

    const matchedA = new Set(pairs.map(([i]) => i));
    const matchedB = new Set(pairs.map(([, j]) => j));
    const unmatchedA = a.flatMap((line, i) => (matchedA.has(i) ? [] : [{ line, i }]));
    const unmatchedB = b.filter((_, j) => !matchedB.has(j));
    for (const { line, i } of unmatchedA) {
      pageFlags.push({
        kind: "reading_disagreement",
        source: "reading",
        page,
        question: questionBefore(a, i),
        excerpt: excerpt(line),
        reason: "The second reading of this line is different. Check what the student wrote.",
      });
    }
    if (unmatchedA.length === 0 && unmatchedB.length > 0) {
      pageFlags.push({
        kind: "reading_disagreement",
        source: "reading",
        page,
        question: null,
        excerpt: excerpt(unmatchedB[0]!),
        reason: "The second reading found text on this page that the first reading left out.",
      });
    }

    flags.push(...pageFlags.slice(0, MAX_DISAGREEMENTS_PER_PAGE));
  }
  return flags;
}

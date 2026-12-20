import { z } from "zod";
import type { ReviewFlag } from "./assessments.flags.js";

/**
 * Checks the marker's output before a teacher sees it (marker spec §1,
 * "marking validator"): marks within each question's maximum, allocations
 * that match the marking scheme, totals recomputed on the server, and a
 * manual-review recommendation when a check fails or confidence is low.
 * The shape is the `assess-script` v1 output (prompts/assess-script/v1.md).
 */

export const LOW_CONFIDENCE = 75;

export const MarkedQuestionSchema = z.object({
  number: z.string().trim().min(1).max(50),
  questionText: z.string().optional(),
  studentAnswer: z.string().optional(),
  awarded: z.number().min(0),
  max: z.number().positive(),
  feedback: z.string().optional(),
});

export const MarkingOutputSchema = z.object({
  overallScore: z.number(),
  maxScore: z.number(),
  percentage: z.number(),
  grade: z.string(),
  confidence: z.number().min(0).max(100),
  manualReviewRecommended: z.boolean(),
  summary: z.string(),
  perQuestion: z.array(MarkedQuestionSchema).min(1),
});

export type MarkingOutput = z.infer<typeof MarkingOutputSchema>;

/** Question id → maximum mark, from the teacher's marking scheme, when one was given. */
export type SchemeAllocations = Record<string, number>;

export interface CheckedMarking {
  perQuestion: { questionId: string; awarded: number; max: number }[];
  total: number;
  maxTotal: number;
  percentage: number;
  manualReviewRecommended: boolean;
  flags: ReviewFlag[];
}

/** "Q1a", "1(a)", "1 a" and "1a" are the same question. */
export function normaliseQuestionId(value: string): string {
  return value
    .toLowerCase()
    .replace(/^\s*(?:q(?:uestion)?\.?)\s*/, "")
    .replace(/[\s().:]/g, "");
}

function flag(kind: ReviewFlag["kind"], question: string | null, reason: string): ReviewFlag {
  return { kind, source: "marking", page: null, question, excerpt: null, reason };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function checkMarking(output: MarkingOutput, scheme?: SchemeAllocations): CheckedMarking {
  const flags: ReviewFlag[] = [];
  const schemeById = new Map(
    Object.entries(scheme ?? {}).map(([id, max]) => [normaliseQuestionId(id), { id, max }]),
  );
  const seen = new Set<string>();

  const perQuestion = output.perQuestion.map((question) => {
    const questionId = normaliseQuestionId(question.number);
    seen.add(questionId);
    let max = question.max;
    const fromScheme = schemeById.get(questionId);
    if (fromScheme !== undefined && fromScheme.max !== question.max) {
      flags.push(
        flag(
          "allocation_mismatch",
          question.number,
          `The marker used ${question.max} marks for this question, but the marking scheme gives ${fromScheme.max}. The scheme's figure is used.`,
        ),
      );
      max = fromScheme.max;
    }
    let awarded = question.awarded;
    if (awarded > max) {
      flags.push(
        flag(
          "total_mismatch",
          question.number,
          `The marker awarded ${awarded} out of ${max}. The mark is capped at ${max}.`,
        ),
      );
      awarded = max;
    }
    return { questionId, awarded, max };
  });

  for (const [id, { id: label }] of schemeById) {
    if (!seen.has(id)) {
      flags.push(
        flag(
          "allocation_mismatch",
          label,
          "This question is in the marking scheme but has no mark. Check whether the student answered it.",
        ),
      );
    }
  }

  const total = round2(perQuestion.reduce((sum, q) => sum + q.awarded, 0));
  const maxTotal = round2(perQuestion.reduce((sum, q) => sum + q.max, 0));
  if (round2(output.overallScore) !== total) {
    flags.push(
      flag(
        "total_mismatch",
        null,
        `The marker's total was ${output.overallScore}, but the question marks add up to ${total}. The added-up total is used.`,
      ),
    );
  }
  if (output.confidence < LOW_CONFIDENCE) {
    flags.push(
      flag(
        "low_confidence",
        null,
        `The marker's confidence is ${output.confidence} out of 100. Check the marks before approving.`,
      ),
    );
  }

  return {
    perQuestion,
    total,
    maxTotal,
    percentage: maxTotal === 0 ? 0 : round2((total / maxTotal) * 100),
    manualReviewRecommended: output.manualReviewRecommended || flags.length > 0,
    flags,
  };
}

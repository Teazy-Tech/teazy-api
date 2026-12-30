import { AppError } from "../../core/errors.js";
import { err, ok, type Result } from "../../core/result.js";

/**
 * Script state machine (AI-14), as drawn in README §3:
 *
 *   uploaded → ocr_pending → ocr_failed ⇄ ocr_pending
 *                          → ocr_done → teacher_checked → marking → marked → reviewed → released
 *
 * plus `ocr_done → ocr_pending` when a page is added or replaced before the
 * teacher confirms the script.
 *
 * Transitions are pure: `transition(state, event)` returns the next state or
 * a `CONFLICT` error. The repository writes the new state and a log row in one
 * transaction; the database `CHECK` lists the same states.
 */

export const SCRIPT_STATES = [
  "uploaded",
  "ocr_pending",
  "ocr_failed",
  "ocr_done",
  "teacher_checked",
  "marking",
  "marked",
  "reviewed",
  "released",
] as const;

export type ScriptState = (typeof SCRIPT_STATES)[number];

export type ScriptEvent =
  /** Pages are sent to OCR (also a retry after `ocr_failed`). */
  | "OCR_STARTED"
  /** Every page was read. Only an `ok` result from `documents` may send this. */
  | "OCR_SUCCEEDED"
  /** At least one page returned `UNREADABLE_UPLOAD`. */
  | "OCR_FAILED"
  /** The teacher confirmed the transcription and the page order. */
  | "TEXT_CONFIRMED"
  | "MARKING_STARTED"
  | "MARKING_SUCCEEDED"
  /**
   * The model call failed or its output did not match the schema. The script
   * goes back to `teacher_checked` so marking can be retried; no quota is used.
   */
  | "MARKING_FAILED"
  /** The teacher approved the marks, edited or not. */
  | "REVIEW_APPROVED"
  /** Marks go to the student. Only from `reviewed`. */
  | "RELEASED";

const TRANSITIONS: Record<ScriptState, Partial<Record<ScriptEvent, ScriptState>>> = {
  uploaded: { OCR_STARTED: "ocr_pending" },
  ocr_pending: { OCR_SUCCEEDED: "ocr_done", OCR_FAILED: "ocr_failed" },
  ocr_failed: { OCR_STARTED: "ocr_pending" },
  // A page added or replaced after every page was read is read again first.
  ocr_done: { TEXT_CONFIRMED: "teacher_checked", OCR_STARTED: "ocr_pending" },
  teacher_checked: { MARKING_STARTED: "marking" },
  marking: { MARKING_SUCCEEDED: "marked", MARKING_FAILED: "teacher_checked" },
  marked: { REVIEW_APPROVED: "reviewed" },
  reviewed: { RELEASED: "released" },
  released: {},
};

export function isScriptState(value: string): value is ScriptState {
  return (SCRIPT_STATES as readonly string[]).includes(value);
}

export function transition(state: ScriptState, event: ScriptEvent): Result<ScriptState> {
  const next = TRANSITIONS[state][event];
  if (next === undefined) {
    return err(
      new AppError("CONFLICT", {
        message: "This script can't do that in its current state.",
        details: { state, event },
      }),
    );
  }
  return ok(next);
}

/** Marks can be changed after marking and before release. */
export function canEditMarks(state: ScriptState): boolean {
  return state === "marked" || state === "reviewed";
}

export interface QuestionMarks {
  questionId: string;
  awarded: number;
  max: number;
}

export interface MarkChange {
  questionId: string;
  awarded: number;
  reason: string;
}

/** One row for `assessment_reviews`: who changed which mark, when, from what, to what and why. */
export interface MarkReviewEntry {
  questionId: string;
  reviewerId: string;
  changedAt: string;
  oldAwarded: number;
  newAwarded: number;
  reason: string;
}

export interface AppliedMarkChanges {
  marks: QuestionMarks[];
  entries: MarkReviewEntry[];
  total: number;
}

/**
 * Applies a teacher's mark changes. Every change needs a reason and a mark
 * between 0 and the question's maximum. A change to the same mark writes no
 * review entry. Totals are recomputed here, never taken from the client.
 */
export function applyMarkChanges(input: {
  state: ScriptState;
  marks: QuestionMarks[];
  changes: MarkChange[];
  reviewerId: string;
  now: Date;
}): Result<AppliedMarkChanges> {
  if (!canEditMarks(input.state)) {
    return err(
      new AppError("CONFLICT", {
        message:
          input.state === "released"
            ? "Released marks can't be changed."
            : "Marks can be changed once the script is marked.",
        details: { state: input.state },
      }),
    );
  }

  const byId = new Map(input.marks.map((mark) => [mark.questionId, { ...mark }]));
  const fieldErrors: Record<string, string[]> = {};
  const seen = new Set<string>();

  input.changes.forEach((change, index) => {
    const field = `changes.${index}`;
    const mark = byId.get(change.questionId);
    if (mark === undefined) {
      fieldErrors[`${field}.questionId`] = ["No question with this id on the script."];
      return;
    }
    if (seen.has(change.questionId)) {
      fieldErrors[`${field}.questionId`] = ["Change each question once per request."];
      return;
    }
    seen.add(change.questionId);
    if (!Number.isFinite(change.awarded) || change.awarded < 0 || change.awarded > mark.max) {
      fieldErrors[`${field}.awarded`] = [`Give a mark from 0 to ${mark.max}.`];
    } else if (Math.round(change.awarded * 2) !== change.awarded * 2) {
      fieldErrors[`${field}.awarded`] = ["Marks go in whole or half marks."];
    }
    if (change.reason.trim().length === 0) {
      fieldErrors[`${field}.reason`] = ["Say why the mark changed."];
    }
  });

  if (Object.keys(fieldErrors).length > 0) {
    return err(new AppError("VALIDATION_FAILED", { details: { fields: fieldErrors } }));
  }

  const changedAt = input.now.toISOString();
  const entries: MarkReviewEntry[] = [];
  for (const change of input.changes) {
    const mark = byId.get(change.questionId)!;
    if (mark.awarded === change.awarded) continue;
    entries.push({
      questionId: change.questionId,
      reviewerId: input.reviewerId,
      changedAt,
      oldAwarded: mark.awarded,
      newAwarded: change.awarded,
      reason: change.reason.trim(),
    });
    mark.awarded = change.awarded;
  }

  const marks = input.marks.map((mark) => byId.get(mark.questionId)!);
  const total = marks.reduce((sum, mark) => sum + mark.awarded, 0);
  return ok({ marks, entries, total });
}

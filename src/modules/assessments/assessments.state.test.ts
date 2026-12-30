import { describe, expect, it } from "vitest";
import {
  applyMarkChanges,
  canEditMarks,
  isScriptState,
  SCRIPT_STATES,
  transition,
  type QuestionMarks,
  type ScriptEvent,
  type ScriptState,
} from "./assessments.state.js";

const happyPath: [ScriptState, ScriptEvent, ScriptState][] = [
  ["uploaded", "OCR_STARTED", "ocr_pending"],
  ["ocr_pending", "OCR_SUCCEEDED", "ocr_done"],
  ["ocr_done", "TEXT_CONFIRMED", "teacher_checked"],
  ["teacher_checked", "MARKING_STARTED", "marking"],
  ["marking", "MARKING_SUCCEEDED", "marked"],
  ["marked", "REVIEW_APPROVED", "reviewed"],
  ["reviewed", "RELEASED", "released"],
];

describe("script state machine", () => {
  it.each(happyPath)("%s + %s → %s", (from, event, to) => {
    expect(transition(from, event)).toEqual({ ok: true, value: to });
  });

  it("lets a failed OCR be retried", () => {
    expect(transition("ocr_pending", "OCR_FAILED")).toEqual({ ok: true, value: "ocr_failed" });
    expect(transition("ocr_failed", "OCR_STARTED")).toEqual({ ok: true, value: "ocr_pending" });
  });

  it("never lets an unreadable script reach marking", () => {
    expect(transition("ocr_failed", "TEXT_CONFIRMED").ok).toBe(false);
    expect(transition("ocr_failed", "MARKING_STARTED").ok).toBe(false);
    expect(transition("ocr_pending", "TEXT_CONFIRMED").ok).toBe(false);
  });

  it("sends a failed marking back to teacher_checked so it can be retried", () => {
    expect(transition("marking", "MARKING_FAILED")).toEqual({
      ok: true,
      value: "teacher_checked",
    });
  });

  it.each(SCRIPT_STATES.filter((state) => state !== "reviewed"))(
    "refuses RELEASED from %s: no release without review",
    (state) => {
      const result = transition(state, "RELEASED");
      if (result.ok) throw new Error("expected CONFLICT");
      expect(result.error.code).toBe("CONFLICT");
      expect(result.error.details).toEqual({ state, event: "RELEASED" });
    },
  );

  it("has no way out of released", () => {
    const events: ScriptEvent[] = [
      "OCR_STARTED",
      "OCR_SUCCEEDED",
      "OCR_FAILED",
      "TEXT_CONFIRMED",
      "MARKING_STARTED",
      "MARKING_SUCCEEDED",
      "MARKING_FAILED",
      "REVIEW_APPROVED",
      "RELEASED",
    ];
    for (const event of events) expect(transition("released", event).ok).toBe(false);
  });

  it("recognises only the listed states", () => {
    expect(isScriptState("marked")).toBe(true);
    expect(isScriptState("ready")).toBe(false);
  });

  it("allows mark edits only after marking and before release", () => {
    expect(SCRIPT_STATES.filter(canEditMarks)).toEqual(["marked", "reviewed"]);
  });
});

describe("applyMarkChanges", () => {
  const marks: QuestionMarks[] = [
    { questionId: "1a", awarded: 2, max: 4 },
    { questionId: "1b", awarded: 3, max: 3 },
    { questionId: "2", awarded: 5, max: 10 },
  ];
  const now = new Date("2026-12-21T09:00:00.000Z");
  const base = { state: "marked" as ScriptState, marks, reviewerId: "teacher-a", now };

  it("records who, when, old, new and why for each changed mark and recomputes the total", () => {
    const result = applyMarkChanges({
      ...base,
      changes: [
        { questionId: "1a", awarded: 3.5, reason: " Method marks for correct working " },
        { questionId: "2", awarded: 5, reason: "Checked, mark stands" },
      ],
    });

    expect(result).toEqual({
      ok: true,
      value: {
        marks: [
          { questionId: "1a", awarded: 3.5, max: 4 },
          { questionId: "1b", awarded: 3, max: 3 },
          { questionId: "2", awarded: 5, max: 10 },
        ],
        entries: [
          {
            questionId: "1a",
            reviewerId: "teacher-a",
            changedAt: "2026-12-21T09:00:00.000Z",
            oldAwarded: 2,
            newAwarded: 3.5,
            reason: "Method marks for correct working",
          },
        ],
        total: 11.5,
      },
    });
  });

  it("does not change the marks it was given", () => {
    applyMarkChanges({ ...base, changes: [{ questionId: "1a", awarded: 0, reason: "Wrong" }] });
    expect(marks[0]?.awarded).toBe(2);
  });

  it("refuses changes to released marks", () => {
    const result = applyMarkChanges({
      ...base,
      state: "released",
      changes: [{ questionId: "1a", awarded: 1, reason: "Late appeal" }],
    });
    expect(!result.ok && result.error.code).toBe("CONFLICT");
  });

  it("refuses changes before the script is marked", () => {
    const result = applyMarkChanges({
      ...base,
      state: "teacher_checked",
      changes: [{ questionId: "1a", awarded: 1, reason: "Too early" }],
    });
    expect(!result.ok && result.error.code).toBe("CONFLICT");
  });

  it("needs a reason, a known question, one change per question and a mark in range", () => {
    const result = applyMarkChanges({
      ...base,
      changes: [
        { questionId: "1a", awarded: 5, reason: "Over the maximum" },
        { questionId: "1b", awarded: 1, reason: "  " },
        { questionId: "9", awarded: 1, reason: "Unknown question" },
        { questionId: "2", awarded: 2.25, reason: "Quarter mark" },
        { questionId: "2", awarded: 3, reason: "Second change" },
      ],
    });

    if (result.ok) throw new Error("expected VALIDATION_FAILED");
    expect(result.error.code).toBe("VALIDATION_FAILED");
    expect(result.error.details).toEqual({
      fields: {
        "changes.0.awarded": ["Give a mark from 0 to 4."],
        "changes.1.reason": ["Say why the mark changed."],
        "changes.2.questionId": ["No question with this id on the script."],
        "changes.3.awarded": ["Marks go in whole or half marks."],
        "changes.4.questionId": ["Change each question once per request."],
      },
    });
  });
});

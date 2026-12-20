import { normaliseQuestionId } from "./assessments.marking.js";

/**
 * AI-versus-human comparison (marker spec §5). An examiner's reference marks
 * for a script are compared question by question with the AI's marks, and
 * many scripts can be summarised into agreement figures.
 */

export interface QuestionMark {
  questionId: string;
  awarded: number;
  max: number;
}

export interface HumanMarks {
  total: number;
  perQuestion: { questionId: string; awarded: number }[];
}

export interface QuestionComparison {
  questionId: string;
  ai: number | null;
  human: number | null;
  max: number | null;
  /** AI minus human; null when one side has no mark. */
  difference: number | null;
}

export interface ScriptComparison {
  questions: QuestionComparison[];
  aiTotal: number;
  humanTotal: number;
  totalDifference: number;
  exactQuestions: number;
  comparedQuestions: number;
}

export interface AgreementSummary {
  scripts: number;
  comparedQuestions: number;
  /** Share of compared questions where AI and human gave the same mark. */
  exactRate: number;
  /** Share of compared questions within `tolerance` marks. */
  withinToleranceRate: number;
  tolerance: number;
  meanAbsoluteQuestionError: number;
  meanAbsoluteTotalError: number;
  /** Positive when the AI marks higher than the examiner on average. */
  meanTotalBias: number;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function compareScript(ai: QuestionMark[], human: HumanMarks): ScriptComparison {
  const humanById = new Map(
    human.perQuestion.map((q) => [normaliseQuestionId(q.questionId), q.awarded]),
  );
  const aiById = new Map(ai.map((q) => [normaliseQuestionId(q.questionId), q]));
  const ids = [...new Set([...aiById.keys(), ...humanById.keys()])];

  const questions = ids.map((questionId) => {
    const a = aiById.get(questionId);
    const h = humanById.get(questionId);
    return {
      questionId,
      ai: a?.awarded ?? null,
      human: h ?? null,
      max: a?.max ?? null,
      difference: a !== undefined && h !== undefined ? round3(a.awarded - h) : null,
    };
  });

  const compared = questions.filter((q) => q.difference !== null);
  const aiTotal = round3(ai.reduce((sum, q) => sum + q.awarded, 0));
  return {
    questions,
    aiTotal,
    humanTotal: human.total,
    totalDifference: round3(aiTotal - human.total),
    exactQuestions: compared.filter((q) => q.difference === 0).length,
    comparedQuestions: compared.length,
  };
}

export function summariseAgreement(scripts: ScriptComparison[], tolerance = 0.5): AgreementSummary {
  const differences = scripts.flatMap((s) =>
    s.questions.flatMap((q) => (q.difference === null ? [] : [q.difference])),
  );
  const n = differences.length;
  const mean = (values: number[]) =>
    values.length === 0 ? 0 : round3(values.reduce((a, b) => a + b, 0) / values.length);
  return {
    scripts: scripts.length,
    comparedQuestions: n,
    exactRate: n === 0 ? 0 : round3(differences.filter((d) => d === 0).length / n),
    withinToleranceRate:
      n === 0 ? 0 : round3(differences.filter((d) => Math.abs(d) <= tolerance).length / n),
    tolerance,
    meanAbsoluteQuestionError: mean(differences.map(Math.abs)),
    meanAbsoluteTotalError: mean(scripts.map((s) => Math.abs(s.totalDifference))),
    meanTotalBias: mean(scripts.map((s) => s.totalDifference)),
  };
}

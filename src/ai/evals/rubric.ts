import { extractJson } from "../structured.js";
import { CLASSROOM_SECTIONS_BY_CURRICULUM, NERDC_SECTIONS, ONLINE_SECTIONS } from "./fixtures.js";
import type { CheckResult, EvalCase } from "./types.js";

const EMOJI = /\p{Extended_Pictographic}/u;
const EM_DASH = /\u2014/;
const MD_HEADING = /^#{1,6}\s/m;
const HORIZONTAL_RULE = /^\s*---\s*$/m;

function tryJson(output: string): unknown | undefined {
  try {
    return JSON.parse(extractJson(output)) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function titlesInOrder(output: string, titles: readonly string[]): boolean {
  let from = 0;
  for (const title of titles) {
    const needle = `**${title}**`;
    const at = output.indexOf(needle, from);
    if (at === -1) return false;
    from = at + needle.length;
  }
  return true;
}

function typographyOk(output: string, includeRules: boolean): boolean {
  if (MD_HEADING.test(output) || EMOJI.test(output) || EM_DASH.test(output)) return false;
  if (includeRules && HORIZONTAL_RULE.test(output)) return false;
  return true;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function quizShape(
  data: unknown,
): { mcq: Record<string, unknown>[]; short: unknown[] } | undefined {
  if (!isRecord(data)) return undefined;
  const mcq = asArray(data.multipleChoice);
  const short = asArray(data.shortAnswer);
  if (!mcq.every(isRecord)) return undefined;
  return { mcq: mcq as Record<string, unknown>[], short };
}

function scoreStructural(
  check: string,
  output: string,
  input: Record<string, unknown>,
): boolean | undefined {
  const lower = check.toLowerCase();
  const data = tryJson(output);

  if (
    lower.includes("no markdown headings") &&
    (lower.includes("emojis") || lower.includes("em dashes"))
  ) {
    return typographyOk(output, lower.includes("horizontal rules"));
  }

  if (lower.includes("all 16 sections present in order")) {
    return titlesInOrder(output, ONLINE_SECTIONS);
  }

  if (lower.includes("sections follow the curriculum template in order")) {
    const titles = CLASSROOM_SECTIONS_BY_CURRICULUM[String(input.curriculum)] ?? NERDC_SECTIONS;
    return titlesInOrder(output, titles);
  }

  if (lower.includes("objectives are measurable") && lower.includes("evaluation")) {
    const hasObjective = /will be able to|identify|explain|solve/i.test(output);
    const hasEval = /\*\*Evaluation\*\*|\*\*Assessment\*\*/.test(output) && /\n1\./.test(output);
    return hasObjective && hasEval;
  }

  if (lower.includes("at least three engagement moments")) {
    const marks = [
      "poll",
      "breakout",
      "exit ticket",
      "live quiz",
      "think-pair-share",
      "whiteboard",
    ];
    return marks.filter((mark) => output.toLowerCase().includes(mark)).length >= 3;
  }

  if (lower.startsWith("valid json with exactly") && lower.includes("multiplechoice")) {
    const quiz = data ? quizShape(data) : undefined;
    return quiz?.mcq.length === 8 && quiz.short.length === 2;
  }

  if (
    lower.includes("each mcq has four distinct options") &&
    lower.includes("one correct answer")
  ) {
    const quiz = data ? quizShape(data) : undefined;
    if (!quiz) return false;
    return quiz.mcq.every((item) => {
      const options = isRecord(item.options) ? item.options : {};
      const values = Object.values(options).map(String);
      const answer = String(item.answer ?? "");
      return (
        values.length === 4 && new Set(values).size === 4 && values.length > 0 && answer in options
      );
    });
  }

  if (lower.includes("valid json") && lower.includes("overallscore equals the sum")) {
    if (!isRecord(data)) return false;
    const questions = asArray(data.questions).filter(isRecord);
    const sum = questions.reduce((total, item) => total + (Number(item.awarded) || 0), 0);
    return Number(data.overallScore) === sum;
  }

  if (lower.includes("grade and confidence present")) {
    if (!isRecord(data)) return false;
    const confidence = Number(data.confidence);
    const gradeOk = typeof data.grade === "string" && data.grade.length > 0;
    const confidenceOk = Number.isFinite(confidence);
    if (!gradeOk || !confidenceOk) return false;
    if (confidence < 75) return data.manualReviewRecommended === true;
    return data.manualReviewRecommended === false || data.manualReviewRecommended === undefined;
  }

  if (lower.includes("valid json with all five rubric scores 0-100")) {
    if (!isRecord(data) || !isRecord(data.rubric)) return false;
    const keys = Object.keys(data.rubric);
    if (keys.length !== 5) return false;
    return keys.every((key) => {
      const item = data.rubric && isRecord(data.rubric) ? data.rubric[key] : undefined;
      const score = isRecord(item) ? Number(item.score) : Number.NaN;
      return Number.isFinite(score) && score >= 0 && score <= 100;
    });
  }

  if (lower.includes("4-6 criteria")) {
    if (!isRecord(data)) return false;
    const n = asArray(data.criteria).length;
    return n >= 4 && n <= 6;
  }

  if (lower.includes("weights sum to 100")) {
    if (!isRecord(data)) return false;
    const sum = asArray(data.criteria)
      .filter(isRecord)
      .reduce((total, item) => total + (Number(item.weight) || 0), 0);
    return sum === 100;
  }

  if (lower.includes("one specific, observable descriptor per level")) {
    if (!isRecord(data)) return false;
    return asArray(data.criteria)
      .filter(isRecord)
      .every((item) => {
        const levels = isRecord(item.levels) ? Object.values(item.levels) : [];
        return levels.length > 0 && levels.every((level) => String(level).trim().length > 0);
      });
  }

  if (lower.includes("10-14 slides") && lower.includes("objectives")) {
    if (!isRecord(data)) return false;
    const slides = asArray(data.slides).filter(isRecord);
    if (slides.length < 10 || slides.length > 14) return false;
    const titles = slides.map((slide) => String(slide.title).toLowerCase()).join(" ");
    return titles.includes("objective") && titles.includes("check") && titles.includes("summary");
  }

  if (lower.includes("3-5 bullets") && lower.includes("14 words")) {
    if (!isRecord(data)) return false;
    return asArray(data.slides)
      .filter(isRecord)
      .every((slide) => {
        const bullets = asArray(slide.bullets).map(String);
        return (
          bullets.length >= 3 &&
          bullets.length <= 5 &&
          bullets.every((bullet) => wordCount(bullet) <= 14)
        );
      });
  }

  if (lower === "4 or 5 scenes") {
    if (!isRecord(data)) return false;
    const n = asArray(data.scenes).length;
    return n === 4 || n === 5;
  }

  if (lower.includes("narration 15-20 words")) {
    if (!isRecord(data)) return false;
    return asArray(data.scenes)
      .filter(isRecord)
      .every((scene) => {
        const n = wordCount(String(scene.narration ?? ""));
        return n >= 15 && n <= 20;
      });
  }

  if (lower.includes("each videoprompt") && lower.includes("ends with the narrator")) {
    if (!isRecord(data)) return false;
    return asArray(data.scenes)
      .filter(isRecord)
      .every((scene) => {
        const prompt = String(scene.videoPrompt ?? "");
        const narration = String(scene.narration ?? "");
        return (
          narration.length > 0 && prompt.includes(narration) && prompt.trim().endsWith(narration)
        );
      });
  }

  if (lower.includes("at most two distinct formats")) {
    if (!isRecord(data)) return false;
    const formats = new Set(
      asArray(data.sections)
        .filter(isRecord)
        .map((section) => String(section.format)),
    );
    return formats.size <= 2;
  }

  if (lower.includes("every question has answer space") && lower.includes("teacher answer")) {
    if (!isRecord(data)) return false;
    return asArray(data.sections)
      .filter(isRecord)
      .every((section) =>
        asArray(section.questions)
          .filter(isRecord)
          .every((question) => {
            const hasSpace =
              Number(question.lines) > 0 ||
              String(question.prompt).includes("____") ||
              asArray(question.options).length > 0;
            return hasSpace && String(question.answer ?? "").trim().length > 0;
          }),
      );
  }

  if (lower.includes("totalmarks equals the sum of marks")) {
    if (!isRecord(data)) return false;
    const sum = asArray(data.sections)
      .filter(isRecord)
      .flatMap((section) => asArray(section.questions).filter(isRecord))
      .reduce((total, question) => total + (Number(question.marks) || 0), 0);
    return Number(data.totalMarks) === sum;
  }

  if (lower.includes("early-years number work uses objects visuals")) {
    const level = String(input.level ?? "");
    if (!/nursery|early|kindergarten|kg/i.test(level)) return true;
    if (!isRecord(data)) return false;
    const questions = asArray(data.sections)
      .filter(isRecord)
      .flatMap((section) => asArray(section.questions).filter(isRecord));
    return questions.every((question) => {
      const visual = isRecord(question.visual) ? question.visual : undefined;
      return visual?.kind === "objects" && asArray(visual.groups).length > 0;
    });
  }

  if (lower === "three images returned") {
    if (!isRecord(data)) return false;
    return asArray(data.images).length === 3;
  }

  return undefined;
}

export function scoreChecks(task: string, ev: EvalCase, output: string): CheckResult[] {
  void task;
  return ev.checks.map((check) => {
    const structural = scoreStructural(check, output, ev.input);
    if (structural === undefined) {
      return { check, passed: false, method: "unevaluated" as const };
    }
    return { check, passed: structural, method: "structural" as const };
  });
}

import { z } from "zod";
import type { GenerateRequest } from "./types.js";

/**
 * Single-script marking requests (AI-14). The curriculum, subject-profile and
 * marking-style texts and the system prompt are `prompts/assess-script/v1.md`,
 * copied verbatim from the legacy `assess-script` function. Do not edit them:
 * changes go in a v2 prompt and must pass the eval run (AI-04).
 */

export const ASSESS_SCRIPT_PROMPT_VERSION = "v1";

export const CURRICULUM_FOCUS: Record<string, string> = {
  "Higher Education / University":
    "University-level marking. Do not assume any national school curriculum. Use the lecturer's marking scheme or rubric as the primary and authoritative basis for marks; never invent a different scheme when one is supplied. Expect higher-order reasoning, correct terminology and rigour appropriate to undergraduate or postgraduate work.",
  "Other / No Specific Curriculum":
    "No formal curriculum applies. Do not reference NERDC, WAEC, NECO, CBC or NaCCA. Use the supplied marking scheme or rubric as the primary basis for marks; if none is supplied, mark on accuracy, completeness, clarity and quality of reasoning for the stated subject or assessment area.",
  "Nigeria (NERDC)":
    "Follow NERDC scheme of work. Value grammatical correctness, clear structure, mark allocation transparency, and neatness. Use Nigerian classroom conventions (e.g. 'Well done', 'Read the question again').",
  WAEC: "Apply WAEC marking scheme conventions — clear mark points per sub-question, allocate marks in halves or wholes, cite typical WAEC chief examiner remarks where relevant.",
  NECO: "Apply NECO marking scheme conventions — structured mark allocation, formal feedback language, benchmark against NECO expected standards.",
  "Kenya CBC":
    "Follow the Kenya Competency Based Curriculum. Score against competencies, values and PCIs. Use CBC descriptors: Exceeding Expectation (EE), Meeting Expectation (ME), Approaching Expectation (AE), Below Expectation (BE).",
  "Ghana Curriculum":
    "Follow Ghana's standards-based curriculum. Balance conceptual understanding, communication and application. Reference NaCCA content standards where relevant.",
};

export const SUBJECT_PROFILES: Record<string, string> = {
  math: "Mathematics: award method marks for correct working even when the final answer is wrong. Show where marks were awarded (M1/A1 style). Point out arithmetic vs. conceptual errors distinctly.",
  sciences:
    "Sciences: award marks for correct terminology, definitions, labelled diagrams, units, and correct application of formulas. Distinguish factual recall from application/analysis.",
  english:
    "English / Language: assess content, organisation, expression, grammar, mechanics and register. Quote the student's own phrases when giving feedback.",
  literature:
    "Literature: assess understanding of text, character analysis, theme handling, use of evidence/quotations and literary devices.",
  geography:
    "Geography: reward accurate place-based facts, correct sketch maps, cause-effect reasoning, use of case studies and geographical terminology.",
  history:
    "History: reward accurate dates and figures, cause-consequence analysis, use of sources and balanced argument.",
  languages:
    "Language paper: assess vocabulary, grammar, comprehension, translation accuracy and cultural context.",
  religious:
    "Religious studies: assess scriptural accuracy, doctrinal understanding, moral application and clarity.",
  general:
    "Reward factual accuracy, structured reasoning, correct terminology and clear expression suited to the subject.",
};

export const MARKING_STYLES: Record<string, string> = {
  strict:
    "Deduct for every clear error. Round DOWN borderline marks. Minimal benefit of the doubt.",
  standard:
    "Balanced marking. Round to the fairer mark. Reward substance, deduct for clear errors.",
  lenient:
    "Encouraging marking. Round UP borderline marks. Reward effort, partial credit is generous.",
};

export const SUBJECT_PROFILE_IDS = [
  "math",
  "sciences",
  "english",
  "literature",
  "geography",
  "history",
  "languages",
  "religious",
  "general",
] as const;
export type MarkingStyle = "strict" | "standard" | "lenient";

export interface AssessScriptInput {
  curriculum: string;
  subject: string;
  subjectProfile?: string;
  classLevel: string;
  assessmentType?: string;
  markingStyle: MarkingStyle;
  language?: string;
  questionPaper?: string;
  markingScheme?: string;
  /** The teacher-confirmed text of every page, in the confirmed order. */
  studentScript: string;
}

export function buildAssessScriptSystemPrompt(input: AssessScriptInput): string {
  const { curriculum, subject, markingStyle } = input;
  const focus = CURRICULUM_FOCUS[curriculum] || CURRICULUM_FOCUS["Nigeria (NERDC)"];
  const profile = SUBJECT_PROFILES[input.subjectProfile ?? "general"] || SUBJECT_PROFILES.general;
  const style = MARKING_STYLES[markingStyle] || MARKING_STYLES.standard;
  const lang = input.language || "English";
  return `You are Teazy AI's Writing Assessment marker — a senior African classroom teacher and examiner.
You mark handwritten student scripts fairly, transparently and constructively.

CURRICULUM: ${curriculum}
${focus}

SUBJECT PROFILE (${subject}):
${profile}

MARKING STYLE: ${markingStyle}
${style}

LANGUAGE OF FEEDBACK: ${lang}.

RULES:
- If a marking scheme is provided, PRIORITISE it over your own inference.
- Identify each question in the student's script (Q1, Q2, ...). If the script is a single essay, treat it as one question.
- For each question: assign an award (points) out of a max, and give feedback that quotes the student's own words where useful.
- Report a "confidence" (0-100) reflecting OCR quality and unambiguity. If < 75, note that manual review is recommended.
- Never fabricate answers the student didn't give.
- Keep feedback constructive, specific and classroom-ready.

Return ONLY valid JSON with this exact schema (no markdown fences):
{
  "overallScore": <number, total awarded points>,
  "maxScore": <number, total possible points>,
  "percentage": <number 0-100>,
  "grade": "<letter or CBC descriptor>",
  "confidence": <number 0-100>,
  "manualReviewRecommended": <boolean>,
  "summary": "<one paragraph overall summary>",
  "perQuestion": [
    {
      "number": "<e.g. Q1 or 1a>",
      "questionText": "<question, if identifiable>",
      "studentAnswer": "<short paraphrase / quote of what the student wrote>",
      "awarded": <number>,
      "max": <number>,
      "feedback": "<specific feedback, 1-3 sentences>"
    }
  ],
  "strengths": ["<strength>", "..."],
  "improvements": ["<actionable improvement>", "..."],
  "commonErrors": ["<recurring error>", "..."],
  "suggestedIntervention": "<what the teacher should reteach or focus on next>",
  "suggestedHomework": "<concrete homework task for this student>",
  "curriculumObjectives": ["<objective the student still needs to master>", "..."],
  "teacherComment": "<one warm, classroom-ready paragraph the teacher can copy onto the script>"
}`;
}

export function buildAssessScriptRequest(input: AssessScriptInput): GenerateRequest {
  const userPrompt = [
    `Class: ${input.classLevel}`,
    `Assessment type: ${input.assessmentType || "General"}`,
    input.questionPaper?.trim() ? `\nQUESTION PAPER:\n${input.questionPaper.trim()}` : "",
    input.markingScheme?.trim()
      ? `\nMARKING SCHEME (authoritative):\n${input.markingScheme.trim()}`
      : "",
    `\nSTUDENT SCRIPT (from OCR, teacher-approved):\n${input.studentScript}`,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    messages: [
      { role: "system", content: buildAssessScriptSystemPrompt(input) },
      { role: "user", content: userPrompt },
    ],
  };
}

const num = z.coerce.number().catch(0);
const str = z.string().catch("");
const strings = z.array(z.string()).catch([]);

/**
 * The marker's reply, with the legacy safe defaults (v1.md, "Normalisation
 * after parsing") so a missing field never fails the whole marking. The
 * server checks and recomputes the marks afterwards (`checkMarking`).
 */
export const AssessScriptOutputSchema = z.object({
  overallScore: num,
  maxScore: num,
  percentage: num,
  grade: str,
  confidence: z.coerce.number().min(0).max(100).catch(80),
  manualReviewRecommended: z.boolean().catch(false),
  summary: str,
  perQuestion: z
    .array(
      z.object({
        number: z.coerce.string(),
        questionText: str.optional(),
        studentAnswer: str.optional(),
        awarded: z.coerce.number().min(0),
        max: z.coerce.number().positive(),
        feedback: str.optional(),
      }),
    )
    .min(1),
  strengths: strings,
  improvements: strings,
  teacherComment: str,
});

export type AssessScriptOutput = z.infer<typeof AssessScriptOutputSchema>;

/**
 * Legacy grade bands, used when the marker gives no grade. The excerpt in
 * v1.md stops after "E" (40 and over); "F" below 40 is assumed, not copied.
 */
export function gradeFromPercent(p: number): string {
  if (p >= 75) return "A";
  if (p >= 65) return "B";
  if (p >= 55) return "C";
  if (p >= 45) return "D";
  if (p >= 40) return "E";
  return "F";
}

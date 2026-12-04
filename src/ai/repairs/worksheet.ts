/**
 * Worksheet repair (AI-03). Port of `normalizeWorksheet` from
 * Teazy-Tech/teazy-lesson-assistant (`src/lib/worksheet.ts`), without the
 * picture renderer. Callers pass this as `generateStructured(..., { repair })`.
 */

export const WORKSHEET_FORMATS = [
  "mcq",
  "fill_blank",
  "short",
  "long",
  "matching",
  "true_false",
  "labelling",
  "maths",
  "table",
  "drawing",
  "tracing",
  "sequencing",
] as const;

export type WorksheetFormat = (typeof WORKSHEET_FORMATS)[number];
export type WorksheetAgeBand = "early" | "primary" | "secondary" | "university";

export interface WorksheetQuestion {
  prompt: string;
  marks: number;
  lines: number;
  options: string[];
  left: string[];
  right: string[];
  items: string[];
  labels: string[];
  tableHeaders: string[];
  tableRows: string[][];
  imagePrompt: string;
  answer: string;
}

export interface WorksheetSection {
  heading: string;
  instructions: string;
  format: WorksheetFormat;
  questions: WorksheetQuestion[];
}

export interface Worksheet {
  title: string;
  subject: string;
  level: string;
  topic: string;
  ageBand: WorksheetAgeBand;
  instructions: string;
  totalMarks: number;
  sections: WorksheetSection[];
}

const AGE_BANDS: readonly WorksheetAgeBand[] = ["early", "primary", "secondary", "university"];

/** Removes numbering the model sometimes adds, since the layout numbers items itself. */
export function stripNum(text: string): string {
  return text.replace(/^\s*(section\s+[a-z0-9]+\s*[:.)-]\s*)?([a-z0-9]{1,2}[.)]\s+)?/i, "").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => asString(item)) : [];
}

function asFormat(value: unknown): WorksheetFormat {
  return (WORKSHEET_FORMATS as readonly string[]).includes(asString(value))
    ? (value as WorksheetFormat)
    : "short";
}

function asAgeBand(value: unknown): WorksheetAgeBand {
  return (AGE_BANDS as readonly string[]).includes(asString(value))
    ? (value as WorksheetAgeBand)
    : "primary";
}

function asQuestion(raw: unknown, format: WorksheetFormat): WorksheetQuestion {
  const record = isRecord(raw) ? raw : {};
  const prompt = stripNum(asString(record.prompt ?? record.question));
  const marks = Number(record.marks) || 0;
  let lines = Number(record.lines) || 0;
  if (format === "short") lines = Math.max(2, lines);
  if (format === "long") lines = Math.max(6, lines);
  return {
    prompt,
    marks,
    lines,
    options: asStringArray(record.options),
    left: asStringArray(record.left),
    right: asStringArray(record.right),
    items: asStringArray(record.items),
    labels: asStringArray(record.labels),
    tableHeaders: asStringArray(record.tableHeaders),
    tableRows: Array.isArray(record.tableRows)
      ? record.tableRows.map((row) => asStringArray(row))
      : [],
    imagePrompt: asString(record.imagePrompt),
    answer: asString(record.answer),
  };
}

function asSection(raw: unknown): WorksheetSection {
  const record = isRecord(raw) ? raw : {};
  const format = asFormat(record.format);
  const questions = Array.isArray(record.questions)
    ? record.questions.map((question) => asQuestion(question, format))
    : [];
  return {
    heading: stripNum(asString(record.heading)),
    instructions: asString(record.instructions),
    format,
    questions,
  };
}

/**
 * Fills missing fields so a partial model reply still matches a worksheet
 * schema, and keeps `totalMarks` consistent with the questions.
 */
export function normalizeWorksheet(raw: unknown): Worksheet {
  const record = isRecord(raw) ? raw : {};
  const sections = Array.isArray(record.sections) ? record.sections.map(asSection) : [];
  const totalMarks = sections.reduce(
    (sum, section) =>
      sum + section.questions.reduce((inner, question) => inner + question.marks, 0),
    0,
  );
  return {
    title: asString(record.title) || "Worksheet",
    subject: asString(record.subject),
    level: asString(record.level),
    topic: asString(record.topic),
    ageBand: asAgeBand(record.ageBand),
    instructions: asString(record.instructions),
    totalMarks,
    sections,
  };
}

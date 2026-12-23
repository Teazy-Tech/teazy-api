import { sql } from "drizzle-orm";
import {
  boolean,
  type AnyPgColumn,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { assessmentFolders } from "./assessments.js";
import { usersInAuth } from "./auth.js";

/**
 * Single-script marking (AI-14). One script is one student's answer pages for
 * one assessment. The state and flag lists are the same as in
 * `modules/assessments/assessments.state.ts` and `assessments.flags.ts`;
 * `test/integration/assessments.schema.test.ts` checks they stay in step.
 * Rows are written by the API with the user id from the verified token; the
 * RLS policies let a signed-in teacher read only their own rows.
 */

const list = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

export const SCRIPT_STATE_VALUES = [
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

export const PAGE_STATUS_VALUES = ["pending", "read", "unreadable"] as const;

export const FLAG_KIND_VALUES = [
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

export const FLAG_SOURCE_VALUES = ["reading", "page_order", "photo", "marking"] as const;

const ownerRead = (name: string) =>
  pgPolicy(name, {
    as: "permissive",
    for: "select",
    to: ["authenticated"],
    using: sql`(auth.uid() = user_id)`,
  });

/** Page files as uploaded, so the review screen can show them after a reload. */
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** A failed background job: which code, what to tell the teacher, when. */
export interface JobError {
  code: "PROVIDER_UNAVAILABLE" | "INTERNAL";
  message: string;
  at: string;
}

const userFk = (table: { userId: AnyPgColumn }, name: string) =>
  foreignKey({ columns: [table.userId], foreignColumns: [usersInAuth.id], name }).onDelete(
    "cascade",
  );

export const assessmentScripts = pgTable(
  "assessment_scripts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    folderId: uuid("folder_id"),
    title: text("title").notNull(),
    studentName: text("student_name"),
    subject: text("subject").notNull(),
    classLevel: text("class_level").notNull(),
    curriculum: text("curriculum"),
    assessmentType: text("assessment_type"),
    /** Which subject guidance the marker gets (math, sciences, english, ...). */
    subjectProfile: text("subject_profile"),
    markingStyle: text("marking_style").notNull().default("standard"),
    language: text("language").notNull().default("English"),
    questionPaper: text("question_paper"),
    markingScheme: text("marking_scheme"),
    /** Question id → maximum mark, when the teacher gave them. */
    schemeAllocations: jsonb("scheme_allocations").$type<Record<string, number>>(),
    state: text("state").notNull().default("uploaded"),
    /** The checked marking: per-question marks, feedback and the marker's summary. */
    marking: jsonb("marking").$type<unknown>(),
    /** Why the last marking failed; cleared when marking starts again. */
    markingError: jsonb("marking_error").$type<JobError>(),
    total: numeric("total", { precision: 8, scale: 2, mode: "number" }),
    maxTotal: numeric("max_total", { precision: 8, scale: 2, mode: "number" }),
    confidence: integer("confidence"),
    manualReviewRecommended: boolean("manual_review_recommended").notNull().default(false),
    pageOrderConfirmedAt: timestamp("page_order_confirmed_at", { withTimezone: true }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: uuid("reviewed_by"),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    userFk(table, "assessment_scripts_user_id_fkey"),
    foreignKey({
      columns: [table.folderId],
      foreignColumns: [assessmentFolders.id],
      name: "assessment_scripts_folder_id_fkey",
    }).onDelete("set null"),
    index("idx_assessment_scripts_user").on(table.userId, table.createdAt.desc(), table.id),
    check("assessment_scripts_state_check", sql`${table.state} IN (${list(SCRIPT_STATE_VALUES)})`),
    check(
      "assessment_scripts_marking_style_check",
      sql`${table.markingStyle} IN ('strict', 'standard', 'lenient')`,
    ),
    check(
      "assessment_scripts_released_reviewed_check",
      sql`${table.releasedAt} IS NULL OR ${table.reviewedAt} IS NOT NULL`,
    ),
    ownerRead("Users read own assessment_scripts"),
  ],
).enableRLS();

export const assessmentScriptPages = pgTable(
  "assessment_script_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scriptId: uuid("script_id").notNull(),
    userId: uuid("user_id").notNull(),
    /** Current order, from 1; changes when the teacher applies a page order. */
    position: integer("position").notNull(),
    /** Order the page was uploaded in, from 1; never changes. */
    uploadPosition: integer("upload_position").notNull(),
    status: text("status").notNull().default("pending"),
    mimeType: text("mime_type").notNull(),
    ocrText: text("ocr_text"),
    secondReading: text("second_reading"),
    /** Teacher-corrected text; marking uses it in place of `ocr_text` when set. */
    confirmedText: text("confirmed_text"),
    unreadableReason: text("unreadable_reason"),
    /** Why the last reading failed (the page stays pending); cleared on retry. */
    readError: jsonb("read_error").$type<JobError>(),
    /** Page number inside the uploaded PDF, or null for a photo. */
    sourcePage: integer("source_page"),
    width: integer("width"),
    height: integer("height"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.scriptId],
      foreignColumns: [assessmentScripts.id],
      name: "assessment_script_pages_script_id_fkey",
    }).onDelete("cascade"),
    userFk(table, "assessment_script_pages_user_id_fkey"),
    unique("assessment_script_pages_position_uq").on(table.scriptId, table.position),
    check(
      "assessment_script_pages_status_check",
      sql`${table.status} IN (${list(PAGE_STATUS_VALUES)})`,
    ),
    check(
      "assessment_script_pages_read_has_text_check",
      sql`${table.status} <> 'read' OR ${table.ocrText} IS NOT NULL`,
    ),
    ownerRead("Users read own assessment_script_pages"),
  ],
).enableRLS();

/** The file of each page, kept apart so page lists stay small. */
export const assessmentPageImages = pgTable(
  "assessment_page_images",
  {
    pageId: uuid("page_id").primaryKey(),
    userId: uuid("user_id").notNull(),
    mimeType: text("mime_type").notNull(),
    bytes: bytea("bytes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.pageId],
      foreignColumns: [assessmentScriptPages.id],
      name: "assessment_page_images_page_id_fkey",
    }).onDelete("cascade"),
    userFk(table, "assessment_page_images_user_id_fkey"),
    ownerRead("Users read own assessment_page_images"),
  ],
).enableRLS();

export const assessmentFlags = pgTable(
  "assessment_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scriptId: uuid("script_id").notNull(),
    userId: uuid("user_id").notNull(),
    kind: text("kind").notNull(),
    source: text("source").notNull(),
    page: integer("page"),
    question: text("question"),
    excerpt: text("excerpt"),
    reason: text("reason").notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.scriptId],
      foreignColumns: [assessmentScripts.id],
      name: "assessment_flags_script_id_fkey",
    }).onDelete("cascade"),
    userFk(table, "assessment_flags_user_id_fkey"),
    index("idx_assessment_flags_script").on(table.scriptId),
    check("assessment_flags_kind_check", sql`${table.kind} IN (${list(FLAG_KIND_VALUES)})`),
    check("assessment_flags_source_check", sql`${table.source} IN (${list(FLAG_SOURCE_VALUES)})`),
    ownerRead("Users read own assessment_flags"),
  ],
).enableRLS();

/** Every teacher mark change: who, when, old, new, why. Never updated or deleted by the API. */
export const assessmentReviews = pgTable(
  "assessment_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scriptId: uuid("script_id").notNull(),
    userId: uuid("user_id").notNull(),
    reviewerId: uuid("reviewer_id").notNull(),
    questionId: text("question_id").notNull(),
    oldAwarded: numeric("old_awarded", { precision: 8, scale: 2, mode: "number" }).notNull(),
    newAwarded: numeric("new_awarded", { precision: 8, scale: 2, mode: "number" }).notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.scriptId],
      foreignColumns: [assessmentScripts.id],
      name: "assessment_reviews_script_id_fkey",
    }).onDelete("cascade"),
    userFk(table, "assessment_reviews_user_id_fkey"),
    index("idx_assessment_reviews_script").on(table.scriptId, table.createdAt),
    check("assessment_reviews_reason_check", sql`char_length(trim(${table.reason})) > 0`),
    ownerRead("Users read own assessment_reviews"),
  ],
).enableRLS();

/** An examiner's reference marks for one script, to compare with the AI's. */
export const assessmentHumanMarks = pgTable(
  "assessment_human_marks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scriptId: uuid("script_id").notNull(),
    userId: uuid("user_id").notNull(),
    examiner: text("examiner"),
    total: numeric("total", { precision: 8, scale: 2, mode: "number" }).notNull(),
    perQuestion: jsonb("per_question").$type<{ questionId: string; awarded: number }[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.scriptId],
      foreignColumns: [assessmentScripts.id],
      name: "assessment_human_marks_script_id_fkey",
    }).onDelete("cascade"),
    userFk(table, "assessment_human_marks_user_id_fkey"),
    unique("assessment_human_marks_script_uq").on(table.scriptId),
    ownerRead("Users read own assessment_human_marks"),
  ],
).enableRLS();

/** Every state change of a script, written in the same transaction as the change. */
export const assessmentScriptTransitions = pgTable(
  "assessment_script_transitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scriptId: uuid("script_id").notNull(),
    userId: uuid("user_id").notNull(),
    fromState: text("from_state").notNull(),
    toState: text("to_state").notNull(),
    event: text("event").notNull(),
    actorId: uuid("actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.scriptId],
      foreignColumns: [assessmentScripts.id],
      name: "assessment_script_transitions_script_id_fkey",
    }).onDelete("cascade"),
    userFk(table, "assessment_script_transitions_user_id_fkey"),
    index("idx_assessment_script_transitions_script").on(table.scriptId, table.createdAt),
    check(
      "assessment_script_transitions_states_check",
      sql`${table.fromState} IN (${list(SCRIPT_STATE_VALUES)}) AND ${table.toState} IN (${list(SCRIPT_STATE_VALUES)})`,
    ),
    ownerRead("Users read own assessment_script_transitions"),
  ],
).enableRLS();

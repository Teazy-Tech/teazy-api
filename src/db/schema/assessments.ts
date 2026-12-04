import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const assessmentFolders = pgTable(
  "assessment_folders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("assessment_folders_user_name_uq").on(table.userId, sql`lower(name)`),
    pgPolicy("Users manage own folders", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
      withCheck: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

export const assessmentBatches = pgTable(
  "assessment_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    curriculum: text("curriculum").notNull(),
    subject: text("subject").notNull(),
    subjectProfile: text("subject_profile"),
    classLevel: text("class_level").notNull(),
    assessmentType: text("assessment_type"),
    markingStyle: text("marking_style").default("standard"),
    language: text("language").default("English"),
    questionPaper: text("question_paper"),
    markingScheme: text("marking_scheme"),
    scriptCount: integer("script_count").notNull().default(0),
    completedCount: integer("completed_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    status: text("status").notNull().default("pending"),
    avgPercent: numeric("avg_percent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    folderId: uuid("folder_id"),
    totalMarks: numeric("total_marks"),
    schemeName: text("scheme_name"),
    instructions: text("instructions"),
    lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
  },
  (table) => [
    index("assessment_batches_folder_idx").on(table.folderId),
    foreignKey({
      columns: [table.folderId],
      foreignColumns: [assessmentFolders.id],
      name: "assessment_batches_folder_id_fkey",
    }).onDelete("set null"),
    pgPolicy("Users manage own batches", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
      withCheck: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

export const assessmentBatchItems = pgTable(
  "assessment_batch_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id").notNull(),
    userId: uuid("user_id").notNull(),
    studentName: text("student_name").notNull(),
    sourceFile: text("source_file"),
    ocrText: text("ocr_text"),
    resultJson: jsonb("result_json"),
    awarded: numeric("awarded"),
    maxScore: numeric("max_score"),
    percent: numeric("percent"),
    grade: text("grade"),
    confidence: numeric("confidence"),
    status: text("status").notNull().default("queued"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_batch_items_batch").on(table.batchId),
    index("idx_batch_items_student").on(table.userId, table.studentName),
    foreignKey({
      columns: [table.batchId],
      foreignColumns: [assessmentBatches.id],
      name: "assessment_batch_items_batch_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("Users manage own batch items", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
      withCheck: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

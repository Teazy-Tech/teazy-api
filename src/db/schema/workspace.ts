import { sql } from "drizzle-orm";
import {
  check,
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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { usersInAuth } from "./auth.js";

export const cachedLessons = pgTable(
  "cached_lessons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    curriculum: text("curriculum").notNull(),
    subject: text("subject").notNull(),
    classLevel: text("class_level").notNull(),
    topicNormalized: text("topic_normalized").notNull(),
    language: text("language").notNull().default("English"),
    content: text("content").notNull(),
    hitCount: integer("hit_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("cached_lessons_key").on(
      table.curriculum,
      table.subject,
      table.classLevel,
      table.topicNormalized,
      table.language,
    ),
    pgPolicy("cached_lessons readable by all", {
      as: "permissive",
      for: "select",
      to: ["public"],
      using: sql`true`,
    }),
  ],
).enableRLS();

export const cachedQuizzes = pgTable(
  "cached_quizzes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lessonHash: text("lesson_hash").notNull(),
    language: text("language").notNull().default("English"),
    quiz: jsonb("quiz").notNull(),
    hitCount: integer("hit_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("cached_quizzes_lesson_hash_key").on(table.lessonHash),
    pgPolicy("cached_quizzes readable by all", {
      as: "permissive",
      for: "select",
      to: ["public"],
      using: sql`true`,
    }),
  ],
).enableRLS();

export const savedLessons = pgTable(
  "saved_lessons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    title: text("title").notNull(),
    curriculum: text("curriculum"),
    subject: text("subject"),
    classLevel: text("class_level"),
    topic: text("topic"),
    language: text("language").default("English"),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_saved_lessons_user").on(table.userId, table.createdAt.desc()),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "saved_lessons_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("Users manage own saved_lessons", {
      as: "permissive",
      for: "all",
      to: ["public"],
      using: sql`(auth.uid() = user_id)`,
      withCheck: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

export const savedQuizzes = pgTable(
  "saved_quizzes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    title: text("title").notNull(),
    curriculum: text("curriculum"),
    subject: text("subject"),
    classLevel: text("class_level"),
    topic: text("topic"),
    language: text("language").default("English"),
    quiz: jsonb("quiz").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_saved_quizzes_user").on(table.userId, table.createdAt.desc()),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "saved_quizzes_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("Users manage own saved_quizzes", {
      as: "permissive",
      for: "all",
      to: ["public"],
      using: sql`(auth.uid() = user_id)`,
      withCheck: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

export const savedAssessments = pgTable(
  "saved_assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    title: text("title").notNull(),
    curriculum: text("curriculum"),
    subject: text("subject"),
    classLevel: text("class_level"),
    assessmentType: text("assessment_type"),
    studentName: text("student_name"),
    awarded: numeric("awarded"),
    maxScore: numeric("max_score"),
    percent: numeric("percent"),
    grade: text("grade"),
    result: jsonb("result").notNull(),
    scriptText: text("script_text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_saved_assessments_user").on(table.userId, table.createdAt.desc()),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "saved_assessments_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("Users manage own saved_assessments", {
      as: "permissive",
      for: "all",
      to: ["public"],
      using: sql`(auth.uid() = user_id)`,
      withCheck: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

export const savedMarkingSchemes = pgTable(
  "saved_marking_schemes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    subject: text("subject"),
    questionPaper: text("question_paper"),
    markingScheme: text("marking_scheme").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("saved_marking_schemes_user_id_name_key").on(table.userId, table.name),
    pgPolicy("Users manage own marking schemes", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
      withCheck: sql`(auth.uid() = user_id)`,
    }),
    check(
      "saved_marking_schemes_marking_scheme_check",
      sql`(char_length(marking_scheme) >= 1) AND (char_length(marking_scheme) <= 50000)`,
    ),
    check(
      "saved_marking_schemes_name_check",
      sql`(char_length(name) >= 1) AND (char_length(name) <= 120)`,
    ),
    check(
      "saved_marking_schemes_question_paper_check",
      sql`(question_paper IS NULL) OR (char_length(question_paper) <= 50000)`,
    ),
  ],
).enableRLS();

export const savedResources = pgTable(
  "saved_resources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    storagePath: text("storage_path"),
    content: text("content"),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [
    pgPolicy("Users manage their own saved resources", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`(user_id = auth.uid())`,
      withCheck: sql`(user_id = auth.uid())`,
    }),
  ],
).enableRLS();

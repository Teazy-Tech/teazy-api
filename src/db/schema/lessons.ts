import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uuid,
  check,
} from "drizzle-orm/pg-core";
import { usersInAuth } from "./auth.js";
import { savedLessons } from "./workspace.js";

/**
 * Every teacher edit of a saved lesson (AI-10): a line diff from the content
 * before the edit to the content after it. The first edit's `before` is the
 * AI-generated note, so the AI-vs-teacher difference is always recoverable.
 * Diff entries: equal runs as a line count, inserted and deleted lines in full.
 */
export const lessonEdits = pgTable(
  "lesson_edits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lessonId: uuid("lesson_id").notNull(),
    userId: uuid("user_id").notNull(),
    beforeSource: text("before_source").notNull(),
    diff: jsonb("diff").$type<unknown[]>().notNull(),
    insertedLines: integer("inserted_lines").notNull(),
    deletedLines: integer("deleted_lines").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.lessonId],
      foreignColumns: [savedLessons.id],
      name: "lesson_edits_lesson_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "lesson_edits_user_id_fkey",
    }).onDelete("cascade"),
    index("idx_lesson_edits_lesson").on(table.lessonId, table.createdAt),
    check("lesson_edits_before_source_check", sql`${table.beforeSource} IN ('ai', 'teacher')`),
    pgPolicy("Users read own lesson_edits", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

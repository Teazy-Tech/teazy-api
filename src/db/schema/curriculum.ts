import { sql } from "drizzle-orm";
import { jsonb, pgPolicy, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export interface CurriculumTerminology {
  exam: string;
  class: string;
}

export type CurriculumSubjectsByClassLevel = Record<string, string[]>;

/**
 * Seeded curriculum catalogue (API-06). Rows come from the legacy
 * `src/lib/curricula.ts` plus the form lists, merged into **one class list per
 * curriculum** so labels like "SSS 2" and "SS 2" cannot diverge again.
 *
 * `subjects` stays the full canonical list; `subjectsByClassLevel` is the
 * per-class subset the forms show. Subject names are the stable identifier
 * shared with lessons and workspace filters, not just display labels.
 *
 * Read-only to clients: the API only exposes `GET /curricula`.
 */
export const curricula = pgTable(
  "curricula",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    country: text("country").notNull(),
    flag: text("flag").notNull(),
    terminology: jsonb("terminology").$type<CurriculumTerminology>().notNull(),
    classLevels: text("class_levels").array().notNull(),
    subjects: text("subjects").array().notNull(),
    subjectsByClassLevel: jsonb("subjects_by_class_level")
      .$type<CurriculumSubjectsByClassLevel>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (_table) => [
    pgPolicy("curricula readable by all", {
      as: "permissive",
      for: "select",
      to: ["public"],
      using: sql`true`,
    }),
    pgPolicy("Service role manages curricula", {
      as: "permissive",
      for: "all",
      to: ["service_role"],
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

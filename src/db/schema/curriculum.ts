import { sql } from "drizzle-orm";
import { jsonb, pgPolicy, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export interface CurriculumTerminology {
  exam: string;
  class: string;
}

/**
 * Seeded curriculum catalogue (API-06). Rows come from the legacy
 * `src/lib/curricula.ts` plus the form lists, merged into **one class list per
 * curriculum** so labels like "SSS 2" and "SS 2" cannot diverge again.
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

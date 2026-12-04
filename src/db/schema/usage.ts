import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  integer,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { usersInAuth } from "./auth.js";

export const usageCounters = pgTable(
  "usage_counters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    kind: text("kind").notNull(),
    count: integer("count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "usage_counters_user_id_fkey",
    }).onDelete("cascade"),
    unique("usage_counters_user_id_kind_key").on(table.userId, table.kind),
    pgPolicy("Users view own usage", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
  ],
).enableRLS();

export const monthlyAssessmentUsage = pgTable(
  "monthly_assessment_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    periodStart: date("period_start").notNull(),
    uploadsUsed: integer("uploads_used").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "monthly_assessment_usage_user_id_fkey",
    }).onDelete("cascade"),
    unique("monthly_assessment_usage_user_id_period_start_key").on(table.userId, table.periodStart),
    pgPolicy("Users read their own monthly usage", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
    pgPolicy("Service role writes monthly usage", {
      as: "permissive",
      for: "all",
      to: ["service_role"],
    }),
  ],
).enableRLS();

export const monthlyFeatureUsage = pgTable(
  "monthly_feature_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    kind: text("kind").notNull(),
    periodStart: date("period_start").notNull(),
    count: integer("count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "monthly_feature_usage_user_id_fkey",
    }).onDelete("cascade"),
    unique("monthly_feature_usage_user_id_kind_period_start_key").on(
      table.userId,
      table.kind,
      table.periodStart,
    ),
    pgPolicy("read own monthly usage", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(user_id = auth.uid())`,
    }),
    check(
      "monthly_feature_usage_kind_check",
      sql`kind = ANY (ARRAY['lesson'::text, 'quiz'::text, 'writing'::text, 'worksheet'::text, 'slides'::text, 'video'::text])`,
    ),
  ],
).enableRLS();

export const edgeRateLimits = pgTable(
  "edge_rate_limits",
  {
    userId: uuid("user_id").notNull(),
    bucket: text("bucket").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
    count: integer("count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.bucket], name: "edge_rate_limits_pkey" }),
    pgPolicy("Service role manages rate limits", {
      as: "permissive",
      for: "all",
      to: ["service_role"],
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

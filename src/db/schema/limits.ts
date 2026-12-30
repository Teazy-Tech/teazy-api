import { sql } from "drizzle-orm";
import {
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { usersInAuth } from "./auth.js";

/**
 * API-04 request-safety tables: token buckets, quota reservations and stored
 * idempotent responses. Like every user-owned table they keep RLS enabled; the
 * API connects with a role that bypasses RLS and scopes by `userId` in code.
 */

export const rateLimitBuckets = pgTable(
  "rate_limit_buckets",
  {
    userId: uuid("user_id").notNull(),
    bucket: text("bucket").notNull(),
    tokens: doublePrecision("tokens").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.bucket], name: "rate_limit_buckets_pkey" }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "rate_limit_buckets_user_id_fkey",
    }).onDelete("cascade"),
    pgPolicy("Service role manages rate limit buckets", {
      as: "permissive",
      for: "all",
      to: ["service_role"],
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

export const quotaReservations = pgTable(
  "quota_reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    kind: text("kind").notNull(),
    periodStart: date("period_start").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "quota_reservations_user_id_fkey",
    }).onDelete("cascade"),
    index("quota_reservations_window_idx").on(table.userId, table.kind, table.periodStart),
    pgPolicy("Users view own quota reservations", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
    pgPolicy("Service role manages quota reservations", {
      as: "permissive",
      for: "all",
      to: ["service_role"],
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    status: text("status").notNull().default("in_progress"),
    statusCode: integer("status_code"),
    responseBody: jsonb("response_body"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "idempotency_keys_user_id_fkey",
    }).onDelete("cascade"),
    unique("idempotency_keys_user_id_key_key").on(table.userId, table.key),
    check("idempotency_keys_status_check", sql`status = ANY (ARRAY['in_progress', 'completed'])`),
    pgPolicy("Users view own idempotency keys", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(auth.uid() = user_id)`,
    }),
    pgPolicy("Service role manages idempotency keys", {
      as: "permissive",
      for: "all",
      to: ["service_role"],
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

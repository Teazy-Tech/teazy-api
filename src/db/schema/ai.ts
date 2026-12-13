import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgPolicy,
  pgTable,
  pgView,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { usersInAuth } from "./auth.js";

/**
 * One row per AI gateway `generate` call, written by the `meter` decorator
 * (AI-02). Rows hold usage and cost only: never prompts, student text or model
 * output. Only the API's server role reads or writes this table.
 */
export const aiCalls = pgTable(
  "ai_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    task: text("task").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    userId: uuid("user_id"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6, mode: "number" }).notNull().default(0),
    durationMs: integer("duration_ms").notNull().default(0),
    ok: boolean("ok").notNull(),
    errorCode: text("error_code"),
    cached: boolean("cached").notNull().default(false),
    cacheKey: text("cache_key"),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [usersInAuth.id],
      name: "ai_calls_user_id_fkey",
    }).onDelete("set null"),
    index("ai_calls_created_at_idx").on(table.createdAt),
    index("ai_calls_user_id_created_at_idx").on(table.userId, table.createdAt),
    check(
      "ai_calls_usage_check",
      sql`${table.inputTokens} >= 0 AND ${table.outputTokens} >= 0 AND ${table.costUsd} >= 0 AND ${table.durationMs} >= 0`,
    ),
    pgPolicy("Service role manages ai_calls", {
      as: "permissive",
      for: "all",
      to: ["service_role"],
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
).enableRLS();

/** UTC calendar day of a call, the period every cost view groups by. */
const day = sql`(created_at AT TIME ZONE 'UTC')::date`;

const totals = sql`count(*)::bigint AS calls,
  count(*) FILTER (WHERE NOT ok)::bigint AS failed_calls,
  count(*) FILTER (WHERE cached)::bigint AS cached_calls,
  coalesce(sum(input_tokens), 0)::bigint AS input_tokens,
  coalesce(sum(output_tokens), 0)::bigint AS output_tokens,
  coalesce(sum(cost_usd), 0)::numeric(14, 6) AS cost_usd`;

/** Fresh builders per view: drizzle binds each column builder to one view. */
const totalColumns = () => ({
  calls: bigint("calls", { mode: "number" }).notNull(),
  failedCalls: bigint("failed_calls", { mode: "number" }).notNull(),
  cachedCalls: bigint("cached_calls", { mode: "number" }).notNull(),
  inputTokens: bigint("input_tokens", { mode: "number" }).notNull(),
  outputTokens: bigint("output_tokens", { mode: "number" }).notNull(),
  costUsd: numeric("cost_usd", { precision: 14, scale: 6, mode: "number" }).notNull(),
});

/** Cost dashboard (OPS-04): AI cost per feature (gateway task) per UTC day. */
export const aiCostByFeatureDaily = pgView("ai_cost_by_feature_daily", {
  day: date("day", { mode: "string" }).notNull(),
  task: text("task").notNull(),
  ...totalColumns(),
})
  .with({ securityInvoker: true })
  .as(sql`SELECT ${day} AS day, task, ${totals} FROM ${aiCalls} GROUP BY 1, task`);

/** Cost dashboard (OPS-04): AI cost per user per UTC day. Calls with no user are left out. */
export const aiCostByUserDaily = pgView("ai_cost_by_user_daily", {
  day: date("day", { mode: "string" }).notNull(),
  userId: uuid("user_id").notNull(),
  ...totalColumns(),
})
  .with({ securityInvoker: true })
  .as(
    sql`SELECT ${day} AS day, user_id, ${totals} FROM ${aiCalls} WHERE user_id IS NOT NULL GROUP BY 1, user_id`,
  );

/** Cost dashboard (OPS-04): total AI cost per UTC day. */
export const aiCostDaily = pgView("ai_cost_daily", {
  day: date("day", { mode: "string" }).notNull(),
  ...totalColumns(),
})
  .with({ securityInvoker: true })
  .as(sql`SELECT ${day} AS day, ${totals} FROM ${aiCalls} GROUP BY 1`);

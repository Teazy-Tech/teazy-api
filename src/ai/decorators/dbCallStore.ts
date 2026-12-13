import { desc } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { aiCalls } from "../../db/schema/index.js";
import type { AiErrorCode } from "../errors.js";
import type { AiTask } from "../routes.config.js";
import type { ProviderName } from "../types.js";
import type { AiCallRow, AiCallStore } from "./stores.js";

/** How many rows `list()` returns: the most recent ones, oldest first. */
export const DB_CALL_STORE_LIST_LIMIT = 1_000;

type AiCallRecord = typeof aiCalls.$inferSelect;

function toRow(record: AiCallRecord): AiCallRow {
  return {
    id: record.id,
    createdAt: record.createdAt,
    task: record.task as AiTask,
    provider: record.provider as ProviderName | "cache",
    model: record.model,
    promptVersion: record.promptVersion,
    ...(record.userId === null ? {} : { userId: record.userId }),
    inputTokens: record.inputTokens,
    outputTokens: record.outputTokens,
    costUsd: Number(record.costUsd),
    durationMs: record.durationMs,
    ok: record.ok,
    ...(record.errorCode === null ? {} : { errorCode: record.errorCode as AiErrorCode }),
    cached: record.cached,
    ...(record.cacheKey === null ? {} : { cacheKey: record.cacheKey }),
  };
}

/**
 * The gateway meter backed by the `ai_calls` table (OPS-04). `db` is injected
 * so tests can pass a disposable database.
 */
export function createDbCallStore(db: Database): AiCallStore {
  return {
    async record(input) {
      const [record] = await db
        .insert(aiCalls)
        .values({
          ...(input.id === undefined ? {} : { id: input.id }),
          ...(input.createdAt === undefined ? {} : { createdAt: input.createdAt }),
          task: input.task,
          provider: input.provider,
          model: input.model,
          promptVersion: input.promptVersion,
          userId: input.userId ?? null,
          inputTokens: Math.max(0, Math.round(input.inputTokens)),
          outputTokens: Math.max(0, Math.round(input.outputTokens)),
          costUsd: Math.max(0, input.costUsd),
          durationMs: Math.max(0, Math.round(input.durationMs)),
          ok: input.ok,
          errorCode: input.errorCode ?? null,
          cached: input.cached,
          cacheKey: input.cacheKey ?? null,
        })
        .returning();
      if (record === undefined) throw new Error("ai_calls insert returned no row");
      return toRow(record);
    },

    async list() {
      const recent = await db
        .select()
        .from(aiCalls)
        .orderBy(desc(aiCalls.createdAt), desc(aiCalls.id))
        .limit(DB_CALL_STORE_LIST_LIMIT);
      return recent.reverse().map(toRow);
    },
  };
}

import { randomUUID } from "node:crypto";
import type { AiErrorCode, AttemptFailure } from "../errors.js";
import type { AiTask } from "../routes.config.js";
import type { ProviderName, TokenUsage } from "../types.js";

/**
 * One row for one `generate` call. Never includes prompts, student text or
 * model output, so it is safe to persist in `ai_calls` (`dbCallStore.ts`).
 */
export interface AiCallRow {
  id: string;
  createdAt: Date;
  task: AiTask;
  provider: ProviderName | "cache";
  model: string;
  promptVersion: string;
  userId?: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
  ok: boolean;
  errorCode?: AiErrorCode;
  cached: boolean;
  cacheKey?: string;
}

export type AiCallInput = Omit<AiCallRow, "id" | "createdAt"> & {
  id?: string;
  createdAt?: Date;
};

export interface AiCallStore {
  record(row: AiCallInput): Promise<AiCallRow>;
  list(): Promise<AiCallRow[]>;
}

/** Cached provider result. The text is stored only in the cache, never in `ai_calls`. */
export interface CachedGeneration {
  text: string;
  usage?: TokenUsage;
  finishReason?: string;
  task: AiTask;
  provider: ProviderName;
  model: string;
  usedFallback: boolean;
  failures: AttemptFailure[];
}

export interface AiCacheStore {
  get(key: string): Promise<CachedGeneration | undefined>;
  set(key: string, value: CachedGeneration): Promise<void>;
}

export function createMemoryCallStore(): AiCallStore {
  const rows: AiCallRow[] = [];
  return {
    async record(input) {
      const row: AiCallRow = {
        ...input,
        id: input.id ?? randomUUID(),
        createdAt: input.createdAt ?? new Date(),
      };
      rows.push(row);
      return row;
    },
    async list() {
      return [...rows];
    },
  };
}

export function createMemoryCacheStore(): AiCacheStore {
  const entries = new Map<string, CachedGeneration>();
  return {
    async get(key) {
      const value = entries.get(key);
      return value === undefined ? undefined : { ...value };
    },
    async set(key, value) {
      entries.set(key, { ...value });
    },
  };
}

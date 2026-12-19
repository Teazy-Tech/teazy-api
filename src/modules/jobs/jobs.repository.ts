import { sql } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { PGBOSS_SCHEMA } from "../../db/pgboss.js";
import type { JobRecord, JobState } from "./jobs.types.js";

interface RawJobRow {
  id: string;
  name: string;
  state: string;
  retryCount: number;
  retryLimit: number;
  data: unknown;
  output: unknown;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  sourceId: string | null;
  sourceName: string | null;
  sourceOutput: unknown;
  sourceRetryCount: number | null;
  deadLettered: boolean;
}

/**
 * Job status reads (README §6). pg-boss owns the `pgboss` schema; a failed job
 * that exhausts retries is kept in its queue as `failed` and copied into the
 * dead-letter queue under a new id with `source_id` pointing at the original,
 * so the lookup matches either id and reports whether a dead-letter copy exists.
 */
export function createJobsRepository(db: Database) {
  return {
    async findById(jobId: string): Promise<JobRecord | undefined> {
      let rows: unknown[];

      try {
        rows = await db.execute(sql`
          select
            j.id,
            j.name,
            j.state,
            j.retry_count as "retryCount",
            j.retry_limit as "retryLimit",
            j.data,
            j.output,
            j.created_on as "createdAt",
            j.started_on as "startedAt",
            j.completed_on as "completedAt",
            j.source_id as "sourceId",
            j.source_name as "sourceName",
            j.source_output as "sourceOutput",
            j.source_retry_count as "sourceRetryCount",
            (
              j.source_id is not null
              or exists (
                select 1 from ${sql.identifier(PGBOSS_SCHEMA)}.job dl
                where dl.source_id = j.id
              )
            ) as "deadLettered"
          from ${sql.identifier(PGBOSS_SCHEMA)}.job j
          where j.id = ${jobId} or j.source_id = ${jobId}
          order by (j.id = ${jobId}) desc, j.created_on desc
          limit 1
        `);
      } catch (error) {
        // The worker may not have installed the pg-boss schema yet.
        if (isMissingRelation(error)) {
          return undefined;
        }

        throw error;
      }

      const row = rows[0] as RawJobRow | undefined;
      return row === undefined ? undefined : mapRow(row);
    },
  };
}

export type JobsRepository = ReturnType<typeof createJobsRepository>;

function mapRow(row: RawJobRow): JobRecord {
  // When only the dead-letter copy survives, report the original job, not the copy.
  const isDeadLetterCopy = row.sourceId !== null;

  return {
    id: isDeadLetterCopy ? (row.sourceId ?? row.id) : row.id,
    queue: isDeadLetterCopy ? (row.sourceName ?? row.name) : row.name,
    state: isDeadLetterCopy ? "failed" : (row.state as JobState),
    retryCount: isDeadLetterCopy ? (row.sourceRetryCount ?? row.retryCount) : row.retryCount,
    retryLimit: row.retryLimit,
    data: row.data,
    output: isDeadLetterCopy ? row.sourceOutput : row.output,
    createdAt: requireDate(row.createdAt),
    startedAt: toDate(row.startedAt),
    completedAt: isDeadLetterCopy ? requireDate(row.createdAt) : toDate(row.completedAt),
    deadLettered: row.deadLettered || isDeadLetterCopy,
  };
}

function toDate(value: Date | string | null): Date | null {
  if (value === null) {
    return null;
  }

  return value instanceof Date ? value : new Date(value);
}

function requireDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function isMissingRelation(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === "42P01"
  );
}

import { PgBoss, type SendOptions, type WorkHandler, type WorkOptions } from "pg-boss";
import type { Logger } from "../core/logger.js";
import { PGBOSS_SCHEMA } from "../db/pgboss.js";

/** Schema pg-boss owns; the API's job lookup reads jobs from here. */
export const JOB_SCHEMA = PGBOSS_SCHEMA;

/** Terminal failures from every queue are copied here after retries are exhausted. */
export const DEAD_LETTER_QUEUE = "dead-letter";

/** Test queue used to verify retries, backoff and dead-lettering end to end. */
export const TEST_QUEUE = "test";

export interface QueueConfig {
  name: string;
  deadLetter?: string;
  retryLimit?: number;
  retryDelay?: number;
  retryBackoff?: boolean;
  retryDelayMax?: number;
  expireInSeconds?: number;
  deleteAfterSeconds?: number;
  retentionSeconds?: number;
}

/**
 * Queue definitions (README §6, API-12). A job is retried `retryLimit` times
 * with exponential backoff before pg-boss marks it failed and copies it to the
 * dead-letter queue (keeping the original queue, id and failure output).
 */
export const JOB_QUEUES: readonly QueueConfig[] = [
  { name: DEAD_LETTER_QUEUE, retryLimit: 0, expireInSeconds: 60 },
  {
    name: TEST_QUEUE,
    deadLetter: DEAD_LETTER_QUEUE,
    retryLimit: 3,
    retryDelay: 1,
    retryBackoff: true,
    retryDelayMax: 60,
    expireInSeconds: 60,
  },
];

export interface JobQueueOptions {
  connectionString: string;
  schema?: string;
  logger?: Logger;
  queues?: readonly QueueConfig[];
  /** Overridable for tests so they do not run background maintenance. */
  supervise?: boolean;
  schedule?: boolean;
  migrate?: boolean;
}

export interface JobQueue {
  readonly boss: PgBoss;
  readonly schema: string;
  /** Enqueues a job and returns its pg-boss id. */
  send<T extends object>(name: string, data: T, options?: SendOptions): Promise<string>;
  /** Registers a worker for one queue. */
  work<T extends object>(
    name: string,
    handler: WorkHandler<T, unknown>,
    options?: WorkOptions,
  ): Promise<void>;
  stop(): Promise<void>;
}

/**
 * Starts pg-boss and ensures every queue exists with the configured retry and
 * dead-letter policy. Called by the worker process and by tests; the HTTP
 * process reads job state directly from the pg-boss schema.
 */
export async function createJobQueue(options: JobQueueOptions): Promise<JobQueue> {
  const schema = options.schema ?? JOB_SCHEMA;
  const logger = options.logger;

  const boss = new PgBoss({
    connectionString: options.connectionString,
    schema,
    ...(options.supervise === undefined ? {} : { supervise: options.supervise }),
    ...(options.schedule === undefined ? {} : { schedule: options.schedule }),
    ...(options.migrate === undefined ? {} : { migrate: options.migrate }),
  });

  boss.on("error", (error) => logger?.error({ err: error }, "pg-boss error"));
  boss.on("warning", (warning) => logger?.warn({ warning }, "pg-boss warning"));

  await boss.start();
  await ensureQueues(boss, options.queues ?? JOB_QUEUES);

  return {
    boss,
    schema,

    async send(name, data, sendOptions) {
      const id = await boss.send(name, data, sendOptions);

      if (id === null) {
        throw new Error(`pg-boss refused to enqueue job on queue "${name}"`);
      }

      return id;
    },

    async work(name, handler, workOptions) {
      await boss.work(name, workOptions ?? {}, handler);
    },

    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}

async function ensureQueues(boss: PgBoss, queues: readonly QueueConfig[]): Promise<void> {
  for (const queue of queues) {
    const { name, ...config } = queue;
    const existing = await boss.getQueue(name);

    if (existing === null) {
      // The dead-letter queue must be listed before any queue that references it.
      await boss.createQueue(name, config);
    } else {
      await boss.updateQueue(name, config);
    }
  }
}

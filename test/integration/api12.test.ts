import { Router, type RequestHandler } from "express";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { createDb } from "../../src/db/client.js";
import {
  createJobQueue,
  DEAD_LETTER_QUEUE,
  TEST_QUEUE,
  type JobQueue,
} from "../../src/jobs/queue.js";
import { registerWorkers } from "../../src/jobs/workers/index.js";
import { createJobsModule } from "../../src/modules/jobs/index.js";

let container: StartedPostgreSqlContainer;
let connection: ReturnType<typeof createDb>;
let queue: JobQueue;

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function appFor(userId: string) {
  const authenticate: RequestHandler = (req, _res, next) => {
    req.user = { id: userId, claims: {} };
    next();
  };

  const router = Router();
  router.use("/jobs", createJobsModule(connection.db, { authenticate }));

  return createApp({ apiRouter: router });
}

async function waitForTerminalJob(jobId: string): Promise<void> {
  const deadline = Date.now() + 45_000;

  while (Date.now() < deadline) {
    const rows = await connection.client`
      select state
      from pgboss.job
      where id = ${jobId}
    `;

    if (rows[0]?.state === "failed") {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  throw new Error(`job ${jobId} did not fail within the deadline`);
}

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  connection = createDb(container.getConnectionUri());
  queue = await createJobQueue({
    connectionString: container.getConnectionUri(),
    supervise: false,
    schedule: false,
  });
  await registerWorkers(queue);
}, 120_000);

afterAll(async () => {
  await queue?.stop();
  await connection?.client.end();
  await container?.stop();
});

describe("API-12 job queue", () => {
  it("retries a failing test job 3 times, ends failed with a reason, and dead-letters it", async () => {
    const jobId = await queue.send(TEST_QUEUE, {
      userId: USER_ID,
      fail: true,
      reason: "boom",
    });

    await waitForTerminalJob(jobId);

    const deadLettered = await connection.client`
      select source_id, source_name, source_output, source_retry_count
      from pgboss.job
      where name = ${DEAD_LETTER_QUEUE} and source_id = ${jobId}
    `;

    expect(deadLettered).toHaveLength(1);
    expect(deadLettered[0]).toMatchObject({
      source_id: jobId,
      source_name: TEST_QUEUE,
      source_retry_count: 3,
    });
    expect(deadLettered[0]?.source_output).toMatchObject({ message: "boom" });

    const res = await request(appFor(USER_ID)).get(`/api/v1/jobs/${jobId}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: jobId,
      queue: TEST_QUEUE,
      state: "failed",
      retries: 3,
      retryLimit: 3,
      reason: "boom",
      deadLettered: true,
    });
  });

  it("does not expose a job to another user", async () => {
    const jobId = await queue.send(TEST_QUEUE, {
      userId: USER_ID,
      fail: true,
      reason: "boom",
    });

    const res = await request(appFor(OTHER_USER_ID)).get(`/api/v1/jobs/${jobId}`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("completes a successful test job", async () => {
    const jobId = await queue.send(TEST_QUEUE, { userId: USER_ID });

    const deadline = Date.now() + 10_000;
    let state: string | undefined;

    while (Date.now() < deadline) {
      const res = await request(appFor(USER_ID)).get(`/api/v1/jobs/${jobId}`);
      state = res.body.data?.state;

      if (state === "completed") {
        expect(res.body.data).toMatchObject({
          state: "completed",
          reason: null,
          deadLettered: false,
        });
        break;
      }

      await new Promise((resolve) => setTimeout(resolve, 200));
    }

    expect(state).toBe("completed");
  });
});

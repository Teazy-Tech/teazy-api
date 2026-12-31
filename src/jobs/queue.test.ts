import { describe, expect, it } from "vitest";
import { DEAD_LETTER_QUEUE, JOB_QUEUES, JOB_SCHEMA, TEST_QUEUE } from "./queue.js";

describe("job queue configuration", () => {
  it("defines the dead-letter queue before any queue that references it", () => {
    const names = JOB_QUEUES.map((queue) => queue.name);

    expect(names.indexOf(DEAD_LETTER_QUEUE)).toBeGreaterThanOrEqual(0);
    expect(names.indexOf(DEAD_LETTER_QUEUE)).toBeLessThan(names.indexOf(TEST_QUEUE));
  });

  it("configures the test queue to retry 3 times with backoff into the dead-letter queue", () => {
    const testQueue = JOB_QUEUES.find((queue) => queue.name === TEST_QUEUE);

    expect(testQueue).toMatchObject({
      retryLimit: 3,
      retryBackoff: true,
      deadLetter: DEAD_LETTER_QUEUE,
    });
    expect(testQueue?.retryDelay).toBeGreaterThan(0);
  });

  it("reads job state from the pg-boss schema", () => {
    expect(JOB_SCHEMA).toBe("pgboss");
  });
});

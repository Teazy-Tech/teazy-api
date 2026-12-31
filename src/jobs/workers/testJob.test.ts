import type { Job } from "pg-boss";
import { describe, expect, it } from "vitest";
import { createTestJobHandler, type TestJobData } from "./testJob.js";

function job(data: TestJobData, retryCount = 0): Job<TestJobData> {
  return {
    id: "job-1",
    name: "test",
    data,
    retryCount,
    expireInSeconds: 60,
    heartbeatSeconds: null,
    signal: new AbortController().signal,
  };
}

describe("test job handler", () => {
  it("completes a job without the fail flag", async () => {
    await expect(createTestJobHandler()([job({})])).resolves.toBeUndefined();
  });

  it("throws the payload reason so pg-boss can retry it", async () => {
    await expect(createTestJobHandler()([job({ fail: true, reason: "boom" })])).rejects.toThrow(
      "boom",
    );
  });

  it("throws a default reason when none is supplied", async () => {
    await expect(createTestJobHandler()([job({ fail: true })])).rejects.toThrow("test job failed");
  });
});

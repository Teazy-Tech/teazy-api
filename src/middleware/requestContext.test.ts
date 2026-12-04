import express from "express";
import { pino, type Logger } from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { requestContext } from "./requestContext.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function captureLogger(): { logger: Logger; lines: string[] } {
  const lines: string[] = [];
  const logger = pino({ level: "info" }, { write: (line: string) => lines.push(line) });
  return { logger, lines };
}

function buildApp(logger: Logger) {
  const app = express();
  app.use(requestContext({ logger }));
  app.get("/", (req, res) => {
    res.json({ data: { requestId: req.requestId, bound: req.log.bindings() } });
  });
  return app;
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

describe("requestContext", () => {
  it("accepts and echoes a safe X-Request-Id", async () => {
    const { logger, lines } = captureLogger();
    const res = await request(buildApp(logger)).get("/").set("X-Request-Id", "web-abc-123");

    expect(res.headers["x-request-id"]).toBe("web-abc-123");
    expect(res.body.data.requestId).toBe("web-abc-123");
    expect(res.body.data.bound.requestId).toBe("web-abc-123");

    await flush();
    const completed = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((entry) => entry.msg === "request completed");

    expect(completed).toMatchObject({ requestId: "web-abc-123", status: 200, method: "GET" });
  });

  it("generates an id when the header is missing or unsafe", async () => {
    const { logger } = captureLogger();
    const app = buildApp(logger);

    const missing = await request(app).get("/");
    expect(missing.body.data.requestId).toMatch(UUID);
    expect(missing.headers["x-request-id"]).toBe(missing.body.data.requestId);

    const unsafe = await request(app).get("/").set("X-Request-Id", "not a valid id");
    expect(unsafe.body.data.requestId).toMatch(UUID);
    expect(unsafe.body.data.requestId).not.toBe("not a valid id");
  });

  it("puts a requestId on the request completion log", async () => {
    const { logger, lines } = captureLogger();
    await request(buildApp(logger)).get("/");
    await flush();

    const records = lines
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      expect(typeof record.requestId).toBe("string");
    }
  });
});

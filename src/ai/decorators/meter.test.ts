import { describe, expect, it } from "vitest";
import { AiError } from "../errors.js";
import { createAiGateway } from "../gateway.js";
import { createFakeProvider } from "../providers/fake.js";
import { AI_ROUTES, type AiRoutes, type TaskRoute } from "../routes.config.js";
import type { GenerateRequest } from "../types.js";
import { createMemoryCacheStore, createMemoryCallStore } from "./stores.js";

const route: TaskRoute = {
  primary: { provider: "gemini", model: "gemini-2.5-flash-lite" },
  fallback: { provider: "openai", model: "gpt-6-astra" },
  maxOutputTokens: 256,
  timeoutMs: 50,
};
const routes = Object.fromEntries(Object.keys(AI_ROUTES).map((task) => [task, route])) as AiRoutes;

const request: GenerateRequest = {
  messages: [
    { role: "system", content: "You write quizzes." },
    { role: "user", content: "Synthetic lesson text about fractions." },
  ],
};

const instantRetry = { extraAttempts: 1, baseDelayMs: 0, sleep: async () => undefined };

describe("AI gateway: meter and cache", () => {
  it("writes one ai_calls row for every generate, including failures", async () => {
    const meter = createMemoryCallStore();
    const gemini = createFakeProvider("gemini", ["primary answer"]);
    const gateway = createAiGateway({
      providers: { gemini },
      routes,
      meter,
      retry: instantRetry,
    });

    await gateway.generate("quiz", request, { promptVersion: "v1", userId: "user-a" });
    const rows = await meter.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      task: "quiz",
      provider: "gemini",
      model: "gemini-2.5-flash-lite",
      promptVersion: "v1",
      userId: "user-a",
      ok: true,
      cached: false,
      inputTokens: 1,
      outputTokens: 1,
    });
    expect(rows[0]!.costUsd).toBeGreaterThan(0);
    const logged = JSON.stringify(rows);
    expect(logged).not.toContain("fractions");
    expect(logged).not.toContain("primary answer");
  });

  it("serves a repeated identical request from the cache with zero provider calls", async () => {
    const meter = createMemoryCallStore();
    const cache = createMemoryCacheStore();
    const gemini = createFakeProvider("gemini", ["primary answer"]);
    const openai = createFakeProvider("openai", ["fallback answer"]);
    const gateway = createAiGateway({
      providers: { gemini, openai },
      routes,
      meter,
      cache,
      retry: instantRetry,
    });

    const first = await gateway.generate("quiz", request, { promptVersion: "v1" });
    const second = await gateway.generate("quiz", request, { promptVersion: "v1" });

    expect(first.cached).toBe(false);
    expect(second).toMatchObject({ text: "primary answer", cached: true, provider: "gemini" });
    expect(gemini.calls).toHaveLength(1);
    expect(openai.calls).toHaveLength(0);

    const rows = await meter.list();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      cached: true,
      provider: "cache",
      costUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      ok: true,
    });
  });

  it("misses the cache when the prompt version changes", async () => {
    const cache = createMemoryCacheStore();
    const gemini = createFakeProvider("gemini", ["first", "second"]);
    const gateway = createAiGateway({
      providers: { gemini },
      routes,
      cache,
      retry: instantRetry,
    });

    await gateway.generate("quiz", request, { promptVersion: "v1" });
    const second = await gateway.generate("quiz", request, { promptVersion: "v2" });
    expect(second).toMatchObject({ text: "second", cached: false });
    expect(gemini.calls).toHaveLength(2);
  });

  it("records a failed call as one row and does not cache it", async () => {
    const meter = createMemoryCallStore();
    const cache = createMemoryCacheStore();
    const gemini = createFakeProvider("gemini", [
      new AiError("UNAVAILABLE", "down", { status: 503 }),
    ]);
    const openai = createFakeProvider("openai", [
      new AiError("UNAVAILABLE", "down", { status: 503 }),
    ]);
    const gateway = createAiGateway({
      providers: { gemini, openai },
      routes,
      meter,
      cache,
      retry: instantRetry,
    });

    await expect(gateway.generate("quiz", request)).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
    });
    const rows = await meter.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ok: false, cached: false, errorCode: "PROVIDER_UNAVAILABLE" });
    expect(await cache.get(rows[0]!.cacheKey!)).toBeUndefined();
  });
});

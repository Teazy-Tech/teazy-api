import { describe, expect, it, vi } from "vitest";
import { AiError } from "./errors.js";
import { createAiGateway, type AttemptEvent } from "./gateway.js";
import { createFakeProvider } from "./providers/fake.js";
import { AI_ROUTES, type AiRoutes, type TaskRoute } from "./routes.config.js";
import type { GenerateRequest, LlmProvider } from "./types.js";

const route: TaskRoute = {
  primary: { provider: "gemini", model: "primary-model" },
  fallback: { provider: "openai", model: "fallback-model" },
  maxOutputTokens: 256,
  timeoutMs: 50,
};
const routes = Object.fromEntries(Object.keys(AI_ROUTES).map((task) => [task, route])) as AiRoutes;
const request: GenerateRequest = {
  messages: [{ role: "user", content: "Synthetic topic: the water cycle." }],
};

describe("AI gateway: stream", () => {
  it("passes each piece of text on in order and returns the whole answer", async () => {
    const gemini = createFakeProvider("gemini", [{ chunks: ["Water ", "evaporates."] }]);
    const openai = createFakeProvider("openai", ["unused"]);
    const gateway = createAiGateway({ providers: { gemini, openai }, routes });
    const pieces: string[] = [];

    const result = await gateway.stream("lesson-classroom", request, {
      onText: (text) => pieces.push(text),
    });

    expect(pieces).toEqual(["Water ", "evaporates."]);
    expect(result).toMatchObject({
      text: "Water evaporates.",
      provider: "gemini",
      usedFallback: false,
    });
    expect(openai.calls).toHaveLength(0);
  });

  it("falls back when the primary fails before any text", async () => {
    const gemini = createFakeProvider("gemini", [
      new AiError("UNAVAILABLE", "down", { status: 503 }),
    ]);
    const openai = createFakeProvider("openai", [{ chunks: ["Fallback ", "lesson"] }]);
    const gateway = createAiGateway({ providers: { gemini, openai }, routes });
    const pieces: string[] = [];

    const result = await gateway.stream("lesson-classroom", request, {
      onText: (text) => pieces.push(text),
    });

    expect(pieces).toEqual(["Fallback ", "lesson"]);
    expect(result.usedFallback).toBe(true);
    expect(result.failures).toEqual([
      expect.objectContaining({ provider: "gemini", code: "UNAVAILABLE" }),
    ]);
  });

  it("does not fall back once text has been sent, so the teacher never sees two lessons mixed", async () => {
    const gemini = createFakeProvider("gemini", [
      { chunks: ["Half a "], error: new AiError("UNAVAILABLE", "dropped", { status: 503 }) },
    ]);
    const openai = createFakeProvider("openai", ["other lesson"]);
    const gateway = createAiGateway({ providers: { gemini, openai }, routes });

    await expect(
      gateway.stream("lesson-classroom", request, { onText: () => undefined }),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(openai.calls).toHaveLength(0);
  });

  it("times out a silent model and tries the fallback", async () => {
    const gemini = createFakeProvider("gemini", ["hang"]);
    const openai = createFakeProvider("openai", ["on time"]);
    const events: AttemptEvent[] = [];
    const gateway = createAiGateway({
      providers: { gemini, openai },
      routes,
      onAttempt: (event) => events.push(event),
    });

    const result = await gateway.stream("lesson-classroom", request, { onText: () => undefined });

    expect(result.text).toBe("on time");
    expect(events.map((event) => [event.provider, event.ok, event.errorCode])).toEqual([
      ["gemini", false, "TIMEOUT"],
      ["openai", true, undefined],
    ]);
  });

  it("stops at once when the caller cancels", async () => {
    const gemini = createFakeProvider("gemini", ["hang"]);
    const openai = createFakeProvider("openai", ["never"]);
    const gateway = createAiGateway({ providers: { gemini, openai }, routes });
    const controller = new AbortController();

    const pending = gateway.stream("lesson-classroom", request, {
      onText: () => undefined,
      signal: controller.signal,
    });
    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: "ABORTED" });
    expect(openai.calls).toHaveLength(0);
  });

  it("uses generate for a provider without stream", async () => {
    const generate = vi.fn(async () => ({ text: "whole answer" }));
    const gemini: LlmProvider = { name: "gemini", generate };
    const gateway = createAiGateway({ providers: { gemini }, routes });
    const pieces: string[] = [];

    const result = await gateway.stream("lesson-classroom", request, {
      onText: (text) => pieces.push(text),
    });

    expect(pieces).toEqual(["whole answer"]);
    expect(result.text).toBe("whole answer");
  });

  it("treats a stream with no text as an empty answer and falls back", async () => {
    const gemini = createFakeProvider("gemini", [{ chunks: [] }]);
    const openai = createFakeProvider("openai", ["filled"]);
    const gateway = createAiGateway({ providers: { gemini, openai }, routes });

    const result = await gateway.stream("lesson-classroom", request, { onText: () => undefined });

    expect(result.text).toBe("filled");
    expect(result.failures[0]?.code).toBe("EMPTY_RESPONSE");
  });
});

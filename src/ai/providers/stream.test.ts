import { describe, expect, it, vi } from "vitest";
import { AiError } from "../errors.js";
import type { ProviderRequest, ProviderStreamChunk } from "../types.js";
import { createFakeProvider } from "./fake.js";
import { createGeminiProvider, type GeminiClient } from "./gemini.js";
import { createOpenAiProvider, type OpenAiClient, type OpenAiStreamChunk } from "./openai.js";

const base: ProviderRequest = {
  model: "test-model",
  signal: new AbortController().signal,
  messages: [
    { role: "system", content: "Rules." },
    { role: "user", content: "Synthetic topic" },
  ],
};

async function collect(stream: AsyncIterable<ProviderStreamChunk>): Promise<ProviderStreamChunk[]> {
  const chunks: ProviderStreamChunk[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

async function* from<T>(items: T[]): AsyncIterable<T> {
  for (const item of items) yield item;
}

describe("Gemini adapter: stream", () => {
  it("yields each response's text and the final usage", async () => {
    const generateContentStream = vi.fn(async () =>
      from([
        { text: "Hello " },
        {
          text: "class",
          candidates: [{ finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2 },
        },
      ]),
    );
    const client = {
      models: { generateContent: vi.fn(), generateContentStream },
    } as unknown as GeminiClient;

    const chunks = await collect(createGeminiProvider(client).stream!(base));

    expect(chunks.map((chunk) => chunk.text).join("")).toBe("Hello class");
    expect(chunks.at(-1)).toMatchObject({ usage: { inputTokens: 4, outputTokens: 2 } });
  });

  it("maps a safety stop to CONTENT_BLOCKED", async () => {
    const client = {
      models: {
        generateContent: vi.fn(),
        generateContentStream: async () => from([{ candidates: [{ finishReason: "SAFETY" }] }]),
      },
    } as unknown as GeminiClient;

    await expect(collect(createGeminiProvider(client).stream!(base))).rejects.toMatchObject({
      code: "CONTENT_BLOCKED",
    });
  });

  it("falls back to one generate call when the client cannot stream", async () => {
    const client = {
      models: { generateContent: vi.fn(async () => ({ text: "whole" })) },
    } as unknown as GeminiClient;

    const chunks = await collect(createGeminiProvider(client).stream!(base));

    expect(chunks.map((chunk) => chunk.text)).toEqual(["whole"]);
  });
});

describe("OpenAI adapter: stream", () => {
  const chunk = (content: string, finish: string | null = null): OpenAiStreamChunk => ({
    choices: [{ delta: { content }, finish_reason: finish }],
  });

  it("yields deltas and the usage chunk", async () => {
    const createStream = vi.fn(async () =>
      from<OpenAiStreamChunk>([
        chunk("Good "),
        chunk("morning", "stop"),
        { choices: [], usage: { prompt_tokens: 3, completion_tokens: 2 } },
      ]),
    );
    const client = {
      chat: { completions: { create: vi.fn(), createStream } },
    } as unknown as OpenAiClient;

    const chunks = await collect(createOpenAiProvider(client).stream!(base));

    expect(chunks.map((item) => item.text).join("")).toBe("Good morning");
    expect(chunks.at(-1)).toMatchObject({ usage: { inputTokens: 3, outputTokens: 2 } });
    expect(createStream).toHaveBeenCalledWith(expect.objectContaining({ model: "test-model" }), {
      signal: base.signal,
    });
  });

  it("maps a refusal to CONTENT_BLOCKED", async () => {
    const client = {
      chat: {
        completions: {
          create: vi.fn(),
          createStream: async () =>
            from<OpenAiStreamChunk>([
              { choices: [{ delta: { refusal: "no" }, finish_reason: null }] },
            ]),
        },
      },
    } as unknown as OpenAiClient;

    await expect(collect(createOpenAiProvider(client).stream!(base))).rejects.toMatchObject({
      code: "CONTENT_BLOCKED",
    });
  });
});

describe("fake provider: stream", () => {
  it("streams scripted chunks, then the scripted error", async () => {
    const fake = createFakeProvider("gemini", [
      { chunks: ["a", "b"], error: new AiError("UNAVAILABLE", "cut") },
    ]);
    const seen: string[] = [];

    await expect(
      (async () => {
        for await (const item of fake.stream!(base)) seen.push(item.text ?? "");
      })(),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(seen).toEqual(["a", "b"]);
  });

  it("joins chunk steps for generate", async () => {
    const fake = createFakeProvider("openai", [{ chunks: ["x", "y"] }]);
    await expect(fake.generate(base)).resolves.toMatchObject({ text: "xy" });
  });
});

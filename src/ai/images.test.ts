import { describe, expect, it, vi } from "vitest";
import { AiError } from "./errors.js";
import { createImageGateway, IMAGE_ROUTES, toDataUrl, type ImageProvider } from "./images.js";
import {
  createGeminiImageProvider,
  createOpenAiImageProvider,
  type GeminiImageClient,
  type OpenAiImageClient,
} from "./providers/images.js";

function provider(name: "gemini" | "openai", impl: ImageProvider["generateImage"]) {
  return { name, generateImage: vi.fn(impl) } satisfies ImageProvider;
}

const png = { mimeType: "image/png", dataBase64: "QUJD" };

describe("image gateway", () => {
  it("returns one data URL per prompt from the primary model", async () => {
    const gemini = provider("gemini", async () => png);
    const openai = provider("openai", async () => png);
    const gateway = createImageGateway({ providers: { gemini, openai } });

    const images = await gateway.generateImages("lesson-images", ["a", "b", "c"]);

    expect(images).toEqual([toDataUrl(png), toDataUrl(png), toDataUrl(png)]);
    expect(openai.generateImage).not.toHaveBeenCalled();
    expect(gemini.generateImage.mock.calls[0]?.[0]).toMatchObject({
      model: IMAGE_ROUTES["lesson-images"].primary.model,
      prompt: "a",
    });
  });

  it("falls back per prompt and leaves null where both models fail", async () => {
    const gemini = provider("gemini", async (request) => {
      if (request.prompt === "ok") return png;
      throw new AiError("UNAVAILABLE", "down");
    });
    const openai = provider("openai", async (request) => {
      if (request.prompt === "retry") return { mimeType: "image/png", dataBase64: "WFla" };
      throw new AiError("CONTENT_BLOCKED", "no");
    });
    const gateway = createImageGateway({ providers: { gemini, openai } });

    const images = await gateway.generateImages("lesson-images", ["ok", "retry", "fail"]);

    expect(images).toEqual([toDataUrl(png), "data:image/png;base64,WFla", null]);
  });

  it("sends the slide size to the slide model", async () => {
    const openai = provider("openai", async () => png);
    const gateway = createImageGateway({ providers: { openai } });

    await gateway.generateImages("slide-images", ["slide"]);

    expect(openai.generateImage.mock.calls[0]?.[0]).toMatchObject({ size: "1536x1024" });
  });

  it("rethrows a caller cancel instead of returning nulls", async () => {
    const gemini = provider("gemini", () => new Promise<never>(() => undefined));
    const gateway = createImageGateway({ providers: { gemini } });
    const controller = new AbortController();

    const pending = gateway.generateImages("lesson-images", ["a"], { signal: controller.signal });
    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: "ABORTED" });
  });
});

describe("image adapters", () => {
  const request = { model: "m", prompt: "a diagram", signal: new AbortController().signal };

  it("reads the inline image from Gemini", async () => {
    const generateContent = vi.fn(async (_params: unknown) => ({
      candidates: [
        { content: { parts: [{}, { inlineData: { mimeType: "image/png", data: "QUJD" } }] } },
      ],
    }));
    const client: GeminiImageClient = { models: { generateContent } };

    await expect(createGeminiImageProvider(client).generateImage(request)).resolves.toEqual(png);
    expect(generateContent.mock.calls[0]?.[0]).toMatchObject({
      config: { responseModalities: ["IMAGE", "TEXT"] },
    });
  });

  it("reports an empty Gemini answer", async () => {
    const client: GeminiImageClient = {
      models: { generateContent: async () => ({ candidates: [] }) },
    };
    await expect(createGeminiImageProvider(client).generateImage(request)).rejects.toMatchObject({
      code: "EMPTY_RESPONSE",
    });
  });

  it("asks OpenAI for one low-quality image and reads b64_json", async () => {
    const generate = vi.fn(async (_body: unknown, _options?: unknown) => ({
      data: [{ b64_json: "QUJD" }],
    }));
    const client: OpenAiImageClient = { images: { generate } };

    await expect(
      createOpenAiImageProvider(client).generateImage({ ...request, size: "1536x1024" }),
    ).resolves.toEqual(png);
    expect(generate.mock.calls[0]?.[0]).toMatchObject({ n: 1, quality: "low", size: "1536x1024" });
  });
});

import { GoogleGenAI, type GenerateContentParameters } from "@google/genai";
import OpenAI from "openai";
import { AiError, toAiError } from "../errors.js";
import type { GeneratedImage, ImageProvider, ImageRequest } from "../images.js";
import type { ProviderName } from "../types.js";

/** The part of the Gemini SDK the image adapter uses. Tests pass a fake. */
export interface GeminiImageClient {
  models: {
    generateContent(params: GenerateContentParameters): Promise<{
      candidates?: Array<{
        content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
        finishReason?: string;
      }>;
      promptFeedback?: { blockReason?: string };
    }>;
  };
}

/** The part of the OpenAI SDK the image adapter uses. Tests pass a fake. */
export interface OpenAiImageClient {
  images: {
    generate(
      body: { model: string; prompt: string; n: 1; size?: string; quality?: "low" },
      options?: { signal?: AbortSignal },
    ): Promise<{ data?: Array<{ b64_json?: string }> }>;
  };
}

export function createGeminiImageProvider(client: GeminiImageClient): ImageProvider {
  return {
    name: "gemini",
    async generateImage(request: ImageRequest): Promise<GeneratedImage> {
      const context = { provider: "gemini" as const, model: request.model };
      let response: Awaited<ReturnType<GeminiImageClient["models"]["generateContent"]>>;
      try {
        response = await client.models.generateContent({
          model: request.model,
          contents: [{ role: "user", parts: [{ text: request.prompt }] }],
          config: { responseModalities: ["IMAGE", "TEXT"], abortSignal: request.signal },
        });
      } catch (err) {
        throw toAiError(err, context);
      }
      if (response.promptFeedback?.blockReason) {
        throw new AiError("CONTENT_BLOCKED", "gemini blocked the image request", context);
      }
      const inline = response.candidates?.[0]?.content?.parts?.find(
        (part) => part.inlineData?.data,
      )?.inlineData;
      if (!inline?.data) throw new AiError("EMPTY_RESPONSE", "gemini returned no image", context);
      return { mimeType: inline.mimeType ?? "image/png", dataBase64: inline.data };
    },
  };
}

export function createOpenAiImageProvider(client: OpenAiImageClient): ImageProvider {
  return {
    name: "openai",
    async generateImage(request: ImageRequest): Promise<GeneratedImage> {
      const context = { provider: "openai" as const, model: request.model };
      let response: Awaited<ReturnType<OpenAiImageClient["images"]["generate"]>>;
      try {
        response = await client.images.generate(
          {
            model: request.model,
            prompt: request.prompt,
            n: 1,
            quality: "low",
            ...(request.size ? { size: request.size } : {}),
          },
          { signal: request.signal },
        );
      } catch (err) {
        throw toAiError(err, context);
      }
      const data = response.data?.[0]?.b64_json;
      if (!data) throw new AiError("EMPTY_RESPONSE", "openai returned no image", context);
      return { mimeType: "image/png", dataBase64: data };
    },
  };
}

export interface ImageProviderKeys {
  geminiApiKey?: string;
  openaiApiKey?: string;
}

/** An image adapter for every provider that has a key. */
export function createImageProviders(
  keys: ImageProviderKeys,
): Partial<Record<ProviderName, ImageProvider>> {
  const providers: Partial<Record<ProviderName, ImageProvider>> = {};
  if (keys.geminiApiKey) {
    providers.gemini = createGeminiImageProvider(new GoogleGenAI({ apiKey: keys.geminiApiKey }));
  }
  if (keys.openaiApiKey) {
    const sdk = new OpenAI({ apiKey: keys.openaiApiKey, maxRetries: 0 });
    providers.openai = createOpenAiImageProvider({
      images: {
        generate: (body, options) =>
          sdk.images.generate(
            { ...body, size: body.size as "1536x1024" | undefined, stream: false },
            options,
          ),
      },
    });
  }
  return providers;
}

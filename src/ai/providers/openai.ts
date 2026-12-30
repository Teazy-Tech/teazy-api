import OpenAI from "openai";
import type {
  ChatCompletionContentPart,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionMessageParam,
} from "openai/resources/chat/completions";
import { AiError, toAiError } from "../errors.js";
import type {
  ChatMessage,
  LlmProvider,
  ProviderRequest,
  ProviderResponse,
  ProviderStreamChunk,
} from "../types.js";

/** The part of the OpenAI SDK this adapter uses. Tests pass a fake. */
export interface OpenAiClient {
  chat: {
    completions: {
      create(
        body: ChatCompletionCreateParamsNonStreaming,
        options?: { signal?: AbortSignal },
      ): Promise<OpenAiCompletion>;
      /** Same body with `stream: true`; the real SDK is wrapped in `createOpenAiProviderFromKey`. */
      createStream?(
        body: ChatCompletionCreateParamsNonStreaming,
        options?: { signal?: AbortSignal },
      ): Promise<AsyncIterable<OpenAiStreamChunk>>;
    };
  };
}

/** One server-sent chunk of a streamed chat completion. */
export interface OpenAiStreamChunk {
  choices: Array<{
    delta: { content?: string | null; refusal?: string | null };
    finish_reason: string | null;
  }>;
  usage?: { prompt_tokens: number; completion_tokens: number } | null;
}

interface OpenAiCompletion {
  choices: Array<{
    message: { content: string | null; refusal?: string | null };
    finish_reason: string;
  }>;
  usage?: { prompt_tokens: number; completion_tokens: number } | null;
}

function textOf(content: ChatMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

function toParts(content: Exclude<ChatMessage["content"], string>): ChatCompletionContentPart[] {
  return content.map((part): ChatCompletionContentPart => {
    if (part.type === "text") return { type: "text", text: part.text };
    const dataUrl = `data:${part.mimeType};base64,${part.dataBase64}`;
    if (part.mimeType === "application/pdf") {
      return { type: "file", file: { filename: "upload.pdf", file_data: dataUrl } };
    }
    return { type: "image_url", image_url: { url: dataUrl } };
  });
}

function toMessage(message: ChatMessage): ChatCompletionMessageParam {
  if (message.role === "system") return { role: "system", content: textOf(message.content) };
  if (message.role === "assistant") return { role: "assistant", content: textOf(message.content) };
  return {
    role: "user",
    content: typeof message.content === "string" ? message.content : toParts(message.content),
  };
}

/** JSON schema names may only use letters, digits, "_" and "-". */
function schemaName(name: string | undefined): string {
  const cleaned = (name ?? "output").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  return cleaned || "output";
}

export function toOpenAiBody(request: ProviderRequest): ChatCompletionCreateParamsNonStreaming {
  const format = request.responseFormat;
  return {
    model: request.model,
    messages: request.messages.map(toMessage),
    ...(request.maxOutputTokens !== undefined
      ? { max_completion_tokens: request.maxOutputTokens }
      : {}),
    ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    ...(format?.type === "json"
      ? {
          response_format: format.schema
            ? {
                type: "json_schema" as const,
                json_schema: {
                  name: schemaName(format.name),
                  schema: format.schema,
                  strict: false,
                },
              }
            : { type: "json_object" as const },
        }
      : {}),
  };
}

export function createOpenAiProvider(client: OpenAiClient): LlmProvider {
  return {
    name: "openai",
    async generate(request: ProviderRequest): Promise<ProviderResponse> {
      const context = { provider: "openai" as const, model: request.model };
      let completion: OpenAiCompletion;
      try {
        completion = await client.chat.completions.create(toOpenAiBody(request), {
          signal: request.signal,
        });
      } catch (err) {
        throw toAiError(err, context);
      }

      const choice = completion.choices[0];
      if (choice?.message.refusal || choice?.finish_reason === "content_filter") {
        throw new AiError("CONTENT_BLOCKED", "openai refused the request", context);
      }
      const text = choice?.message.content ?? "";
      if (!text.trim()) {
        throw new AiError("EMPTY_RESPONSE", "openai returned no text", context);
      }
      return {
        text,
        finishReason: choice?.finish_reason,
        usage: {
          inputTokens: completion.usage?.prompt_tokens,
          outputTokens: completion.usage?.completion_tokens,
        },
      };
    },

    async *stream(request: ProviderRequest): AsyncIterable<ProviderStreamChunk> {
      const context = { provider: "openai" as const, model: request.model };
      const createStream = client.chat.completions.createStream;
      if (!createStream) {
        yield await this.generate(request);
        return;
      }
      try {
        const chunks = await createStream(toOpenAiBody(request), { signal: request.signal });
        for await (const chunk of chunks) {
          const choice = chunk.choices[0];
          if (choice?.delta.refusal || choice?.finish_reason === "content_filter") {
            throw new AiError("CONTENT_BLOCKED", "openai refused the request", context);
          }
          yield {
            text: choice?.delta.content ?? "",
            ...(choice?.finish_reason ? { finishReason: choice.finish_reason } : {}),
            ...(chunk.usage
              ? {
                  usage: {
                    inputTokens: chunk.usage.prompt_tokens,
                    outputTokens: chunk.usage.completion_tokens,
                  },
                }
              : {}),
          };
        }
      } catch (err) {
        throw toAiError(err, context);
      }
    },
  };
}

/** Builds the adapter on the real SDK. The key comes from validated config (API-01). */
export function createOpenAiProviderFromKey(apiKey: string): LlmProvider {
  // Retries and timeouts are owned by the gateway, not the SDK.
  const sdk = new OpenAI({ apiKey, maxRetries: 0 });
  return createOpenAiProvider({
    chat: {
      completions: {
        create: (body, options) => sdk.chat.completions.create(body, options),
        createStream: (body, options) =>
          sdk.chat.completions.create(
            { ...body, stream: true, stream_options: { include_usage: true } },
            options,
          ),
      },
    },
  });
}

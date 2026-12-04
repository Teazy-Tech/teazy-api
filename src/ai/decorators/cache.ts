import { createHash } from "node:crypto";
import type { AiTask } from "../routes.config.js";
import type { ChatMessage, ContentPart, GenerateRequest } from "../types.js";

/**
 * Content-addressed cache key (AI-02). The prompt version is part of the key
 * so a prompt update never serves an old answer.
 */

export interface CacheKeyInput {
  task: AiTask;
  promptVersion: string;
  request: GenerateRequest;
}

function partForKey(part: ContentPart): unknown {
  if (part.type === "text") return { type: "text", text: part.text };
  return {
    type: "inline",
    mimeType: part.mimeType,
    dataSha256: createHash("sha256").update(part.dataBase64).digest("hex"),
  };
}

function messageForKey(message: ChatMessage): unknown {
  if (typeof message.content === "string") {
    return { role: message.role, content: message.content };
  }
  return { role: message.role, content: message.content.map(partForKey) };
}

export function buildCacheKey(input: CacheKeyInput): string {
  const payload = {
    task: input.task,
    promptVersion: input.promptVersion,
    messages: input.request.messages.map(messageForKey),
    maxOutputTokens: input.request.maxOutputTokens ?? null,
    temperature: input.request.temperature ?? null,
    responseFormat: input.request.responseFormat ?? null,
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

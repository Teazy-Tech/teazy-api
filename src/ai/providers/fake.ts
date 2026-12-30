import { AiError } from "../errors.js";
import type {
  LlmProvider,
  ProviderName,
  ProviderRequest,
  ProviderResponse,
  ProviderStreamChunk,
} from "../types.js";

/**
 * Scripted provider for tests and local development without keys.
 * Each call takes the next step: a text answer, an error to throw, "hang"
 * (never answers until aborted) or a function of the request.
 */
export type FakeStep =
  | string
  | AiError
  | "hang"
  /** Streams these chunks, then throws `error` if given. `generate` joins them. */
  | { chunks: string[]; error?: AiError }
  | ((request: ProviderRequest) => ProviderResponse | Promise<ProviderResponse>);

export interface FakeProvider extends LlmProvider {
  readonly calls: ProviderRequest[];
}

export function createFakeProvider(name: ProviderName, steps: FakeStep[]): FakeProvider {
  const calls: ProviderRequest[] = [];
  let next = 0;
  function take(request: ProviderRequest): FakeStep | undefined {
    calls.push(request);
    const step = steps[Math.min(next, steps.length - 1)];
    next += 1;
    return step;
  }
  return {
    name,
    calls,
    async *stream(request): AsyncIterable<ProviderStreamChunk> {
      const step = take(request);
      if (step === undefined) {
        throw new AiError("UNAVAILABLE", `fake ${name} has no scripted answer`, { provider: name });
      }
      if (step instanceof AiError) throw step;
      if (typeof step === "object") {
        for (const text of step.chunks) yield { text };
        if (step.error) throw step.error;
        yield { usage: { inputTokens: 1, outputTokens: step.chunks.length } };
        return;
      }
      if (step === "hang") {
        await new Promise<never>((_resolve, reject) => {
          request.signal.addEventListener("abort", () => reject(new Error("aborted")), {
            once: true,
          });
        });
        return;
      }
      const response = typeof step === "function" ? await step(request) : { text: step };
      yield { text: response.text, usage: { inputTokens: 1, outputTokens: 1 } };
    },
    async generate(request) {
      const step = take(request);
      if (step === undefined) {
        throw new AiError("UNAVAILABLE", `fake ${name} has no scripted answer`, { provider: name });
      }
      if (step === "hang") {
        return new Promise<ProviderResponse>((_resolve, reject) => {
          request.signal.addEventListener("abort", () => reject(new Error("aborted")), {
            once: true,
          });
        });
      }
      if (step instanceof AiError) throw step;
      if (typeof step === "function") return step(request);
      if (typeof step === "object") {
        if (step.error) throw step.error;
        return { text: step.chunks.join(""), usage: { inputTokens: 1, outputTokens: 1 } };
      }
      return { text: step, usage: { inputTokens: 1, outputTokens: 1 } };
    },
  };
}

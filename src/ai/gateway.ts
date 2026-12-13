import type { z } from "zod";
import { buildCacheKey } from "./decorators/cache.js";
import { createCircuitBreaker, type CircuitBreaker } from "./decorators/circuitBreaker.js";
import { estimateCostUsd, type ModelPrice } from "./decorators/prices.js";
import { DEFAULT_RETRY_POLICY, withJitteredRetry, type RetryPolicy } from "./decorators/retry.js";
import type { AiCacheStore, AiCallInput, AiCallStore } from "./decorators/stores.js";
import { AiError, toAiError, type AttemptFailure } from "./errors.js";
import { AI_ROUTES, type AiRoutes, type AiTask, type TaskRoute } from "./routes.config.js";
import { parseStructured, retryInstruction, toProviderSchema, type Repair } from "./structured.js";
import type {
  GenerateRequest,
  LlmProvider,
  ModelRef,
  ProviderName,
  ProviderResponse,
} from "./types.js";

/**
 * The only entry point for AI calls (README rule 6). Services ask for a task;
 * the gateway picks the model from `routes.config.ts`, applies the timeout and
 * falls back to the second model when the first one fails. A circuit breaker skips a model that keeps failing; transient failures get one jittered retry.
 */

export interface GenerateOptions {
  /** Cancels the whole call, including the fallback. */
  signal?: AbortSignal;
  /** Prompt file version included in the cache key, for example "v1". */
  promptVersion?: string;
  /** Authenticated user, if known. Never taken from the prompt. */
  userId?: string;
}

export interface GenerateResult extends ProviderResponse {
  task: AiTask;
  provider: ProviderName;
  model: string;
  /** True when the primary failed and the fallback answered. */
  usedFallback: boolean;
  /** Failures before the answer (empty when the primary answered). */
  failures: AttemptFailure[];
  /** True when the answer was served from the cache with no provider call. */
  cached: boolean;
}

/**
 * Emitted once per model attempt. Carries no prompt, output or student data,
 * so it is safe to log and to meter (AI-02).
 */
export interface AttemptEvent {
  task: AiTask;
  provider: ProviderName;
  model: string;
  role: "primary" | "fallback";
  ok: boolean;
  durationMs: number;
  errorCode?: AttemptFailure["code"];
  status?: number;
}

export interface StreamOptions extends GenerateOptions {
  /** Called with each piece of text as it arrives, in order. */
  onText: (delta: string) => void;
}

export interface StructuredOptions extends GenerateOptions {
  /**
   * Task-specific fix-ups applied to the parsed JSON before validation, for
   * example normalising a worksheet. Must be pure.
   */
  repair?: Repair;
}

export interface StructuredResult<T> {
  data: T;
  /** The call that produced valid output. */
  result: GenerateResult;
  /** True when the first reply was invalid and the retry fixed it. */
  retried: boolean;
}

export interface AiGatewayDeps {
  providers: Partial<Record<ProviderName, LlmProvider>>;
  routes?: AiRoutes;
  onAttempt?: (event: AttemptEvent) => void;
  now?: () => number;
  /**
   * When a model keeps failing, later calls skip it and go to the fallback.
   * A default breaker is used if this is omitted (5 failures, 30s reset).
   */
  circuitBreaker?: CircuitBreaker;
  /** Extra try with jitter on rate limits and unavailability. */
  retry?: RetryPolicy;
  /** Content-addressed answer cache. A hit makes no provider calls. */
  cache?: AiCacheStore;
  /** Records one `ai_calls` row per `generate` call. */
  meter?: AiCallStore;
  /**
   * Called when the meter cannot write its row. Metering never fails or
   * changes the caller's request; the error is only reported here.
   */
  onMeterError?: (error: unknown, row: AiCallInput) => void;
  /** Override the default model price table. */
  prices?: Record<string, ModelPrice>;
}

export interface AiGateway {
  generate(
    task: AiTask,
    request: GenerateRequest,
    options?: GenerateOptions,
  ): Promise<GenerateResult>;
  /**
   * Asks for JSON matching `schema`, then validates, repairs and retries once
   * with the validation errors attached. Each call falls back to the second
   * model if the first one fails. Throws INVALID_OUTPUT if the retry is still
   * invalid.
   */
  generateStructured<T>(
    task: AiTask,
    schema: z.ZodType<T>,
    request: GenerateRequest,
    options?: StructuredOptions,
  ): Promise<StructuredResult<T>>;
  /**
   * Streams the answer through `onText` and resolves with the full result.
   * Falls back to the second model only while nothing has been sent; once text
   * has reached the caller a failure is thrown as it is. Never cached; metered
   * like `generate`.
   */
  stream(task: AiTask, request: GenerateRequest, options: StreamOptions): Promise<GenerateResult>;
}

function abortReason(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

async function callWithTimeout(
  provider: LlmProvider,
  ref: ModelRef,
  route: TaskRoute,
  request: GenerateRequest,
  outer: AbortSignal | undefined,
): Promise<ProviderResponse> {
  const controller = new AbortController();
  const timeout = new AiError("TIMEOUT", `${ref.provider}/${ref.model} timed out`, ref);
  const timer = setTimeout(() => controller.abort(timeout), route.timeoutMs);
  const onOuterAbort = () =>
    controller.abort(new AiError("ABORTED", "request cancelled by caller", ref));
  if (outer?.aborted) onOuterAbort();
  outer?.addEventListener("abort", onOuterAbort, { once: true });

  try {
    // Race against the abort so a provider that ignores the signal still times out.
    return await Promise.race([
      provider.generate({
        ...request,
        model: ref.model,
        maxOutputTokens: request.maxOutputTokens ?? route.maxOutputTokens,
        signal: controller.signal,
      }),
      abortReason(controller.signal),
    ]);
  } catch (err) {
    if (controller.signal.aborted && controller.signal.reason instanceof AiError) {
      throw controller.signal.reason;
    }
    throw toAiError(err, ref);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", onOuterAbort);
  }
}

const DEFAULT_BREAKER = { failureThreshold: 5, resetMs: 30_000 };

export function createAiGateway(deps: AiGatewayDeps): AiGateway {
  const routes = deps.routes ?? AI_ROUTES;
  const now = deps.now ?? (() => Date.now());
  const breaker = deps.circuitBreaker ?? createCircuitBreaker(DEFAULT_BREAKER);
  const retry = deps.retry ?? DEFAULT_RETRY_POLICY;

  async function meterCall(row: AiCallInput): Promise<void> {
    if (!deps.meter) return;
    try {
      await deps.meter.record(row);
    } catch (error) {
      deps.onMeterError?.(error, row);
    }
  }

  async function generateFromProviders(
    task: AiTask,
    request: GenerateRequest,
    options: GenerateOptions,
  ): Promise<GenerateResult> {
    const route = routes[task];
    const candidates: Array<{ ref: ModelRef; role: "primary" | "fallback" }> = [
      { ref: route.primary, role: "primary" },
      { ref: route.fallback, role: "fallback" },
    ];
    const failures: AttemptFailure[] = [];

    for (const { ref, role } of candidates) {
      const provider = deps.providers[ref.provider];
      const started = now();
      const circuitKey = breaker.key(ref.provider, ref.model);

      if (!breaker.allow(circuitKey)) {
        const error = new AiError(
          "CIRCUIT_OPEN",
          `${ref.provider}/${ref.model} circuit is open`,
          ref,
        );
        deps.onAttempt?.({
          task,
          ...ref,
          role,
          ok: false,
          durationMs: now() - started,
          errorCode: error.code,
        });
        failures.push({
          provider: ref.provider,
          model: ref.model,
          code: error.code,
        });
        continue;
      }

      try {
        if (!provider) {
          throw new AiError("NOT_CONFIGURED", `${ref.provider} is not configured`, ref);
        }
        const response = await withJitteredRetry(
          () => callWithTimeout(provider, ref, route, request, options.signal),
          retry,
        );
        breaker.recordSuccess(circuitKey);
        deps.onAttempt?.({ task, ...ref, role, ok: true, durationMs: now() - started });
        return {
          ...response,
          task,
          provider: ref.provider,
          model: ref.model,
          usedFallback: role === "fallback",
          failures,
          cached: false,
        };
      } catch (err) {
        const error = toAiError(err, ref);
        if (error.code !== "ABORTED") breaker.recordFailure(circuitKey);
        deps.onAttempt?.({
          task,
          ...ref,
          role,
          ok: false,
          durationMs: now() - started,
          errorCode: error.code,
          status: error.status,
        });
        // A cancelled request stops here; everything else moves on to the fallback.
        if (error.code === "ABORTED") throw error;
        failures.push({
          provider: ref.provider,
          model: ref.model,
          code: error.code,
          status: error.status,
        });
      }
    }

    throw new AiError("PROVIDER_UNAVAILABLE", `every model for ${task} failed`, {
      attempts: failures,
    });
  }

  async function generate(
    task: AiTask,
    request: GenerateRequest,
    options: GenerateOptions = {},
  ): Promise<GenerateResult> {
    const promptVersion = options.promptVersion ?? "v1";
    const cacheKey = buildCacheKey({ task, promptVersion, request });
    const started = now();

    if (deps.cache) {
      const hit = await deps.cache.get(cacheKey);
      if (hit) {
        const result: GenerateResult = { ...hit, cached: true };
        await meterCall({
          task,
          provider: "cache",
          model: result.model,
          promptVersion,
          userId: options.userId,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          durationMs: now() - started,
          ok: true,
          cached: true,
          cacheKey,
        });
        return result;
      }
    }

    try {
      const result = await generateFromProviders(task, request, options);
      const fresh: GenerateResult = { ...result, cached: false };
      if (deps.cache) await deps.cache.set(cacheKey, fresh);
      await meterCall({
        task,
        provider: fresh.provider,
        model: fresh.model,
        promptVersion,
        userId: options.userId,
        inputTokens: fresh.usage?.inputTokens ?? 0,
        outputTokens: fresh.usage?.outputTokens ?? 0,
        costUsd: estimateCostUsd(fresh.model, fresh.usage ?? {}, deps.prices),
        durationMs: now() - started,
        ok: true,
        cached: false,
        cacheKey,
      });
      return fresh;
    } catch (err) {
      const route = routes[task];
      const error = toAiError(err, route.primary);
      await meterCall({
        task,
        provider: error.provider ?? route.primary.provider,
        model: error.model ?? route.primary.model,
        promptVersion,
        userId: options.userId,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        durationMs: now() - started,
        ok: false,
        errorCode: error.code,
        cached: false,
        cacheKey,
      });
      throw err;
    }
  }

  async function generateStructured<T>(
    task: AiTask,
    schema: z.ZodType<T>,
    request: GenerateRequest,
    options: StructuredOptions = {},
  ): Promise<StructuredResult<T>> {
    const jsonRequest: GenerateRequest = {
      ...request,
      responseFormat: { type: "json", name: task, schema: toProviderSchema(schema) },
    };

    const first = await generate(task, jsonRequest, options);
    const firstOutcome = parseStructured(first.text, schema, options.repair);
    if (firstOutcome.ok) return { data: firstOutcome.data, result: first, retried: false };

    const retry = await generate(
      task,
      {
        ...jsonRequest,
        messages: [
          ...jsonRequest.messages,
          { role: "assistant", content: first.text },
          { role: "user", content: retryInstruction(firstOutcome.issues) },
        ],
      },
      options,
    );
    const retryOutcome = parseStructured(retry.text, schema, options.repair);
    if (retryOutcome.ok) return { data: retryOutcome.data, result: retry, retried: true };

    throw new AiError("INVALID_OUTPUT", `${task} output failed validation after one retry`, {
      provider: retry.provider,
      model: retry.model,
      issues: retryOutcome.issues,
    });
  }

  async function streamAttempt(
    provider: LlmProvider,
    ref: ModelRef,
    route: TaskRoute,
    request: GenerateRequest,
    options: StreamOptions,
    emitted: { value: boolean },
  ): Promise<ProviderResponse> {
    const controller = new AbortController();
    const timeout = new AiError("TIMEOUT", `${ref.provider}/${ref.model} timed out`, ref);
    const timer = setTimeout(() => controller.abort(timeout), route.timeoutMs);
    const onOuterAbort = () =>
      controller.abort(new AiError("ABORTED", "request cancelled by caller", ref));
    if (options.signal?.aborted) onOuterAbort();
    options.signal?.addEventListener("abort", onOuterAbort, { once: true });

    const providerRequest = {
      ...request,
      model: ref.model,
      maxOutputTokens: request.maxOutputTokens ?? route.maxOutputTokens,
      signal: controller.signal,
    };
    let text = "";
    let usage: ProviderResponse["usage"];
    let finishReason: string | undefined;

    async function consume(): Promise<void> {
      const chunks = provider.stream
        ? provider.stream(providerRequest)
        : (async function* () {
            yield await provider.generate(providerRequest);
          })();
      for await (const chunk of chunks) {
        if (controller.signal.aborted) break;
        if (chunk.usage) usage = chunk.usage;
        if (chunk.finishReason) finishReason = chunk.finishReason;
        if (chunk.text) {
          text += chunk.text;
          emitted.value = true;
          options.onText(chunk.text);
        }
      }
    }

    try {
      await Promise.race([consume(), abortReason(controller.signal)]);
      if (!text.trim()) {
        throw new AiError("EMPTY_RESPONSE", `${ref.provider} returned no text`, ref);
      }
      return { text, usage, finishReason };
    } catch (err) {
      if (controller.signal.aborted && controller.signal.reason instanceof AiError) {
        throw controller.signal.reason;
      }
      throw toAiError(err, ref);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onOuterAbort);
    }
  }

  async function streamFromProviders(
    task: AiTask,
    request: GenerateRequest,
    options: StreamOptions,
  ): Promise<GenerateResult> {
    const route = routes[task];
    const candidates: Array<{ ref: ModelRef; role: "primary" | "fallback" }> = [
      { ref: route.primary, role: "primary" },
      { ref: route.fallback, role: "fallback" },
    ];
    const failures: AttemptFailure[] = [];
    const emitted = { value: false };

    for (const { ref, role } of candidates) {
      const provider = deps.providers[ref.provider];
      const started = now();
      const circuitKey = breaker.key(ref.provider, ref.model);

      if (!breaker.allow(circuitKey)) {
        deps.onAttempt?.({
          task,
          ...ref,
          role,
          ok: false,
          durationMs: 0,
          errorCode: "CIRCUIT_OPEN",
        });
        failures.push({ provider: ref.provider, model: ref.model, code: "CIRCUIT_OPEN" });
        continue;
      }

      try {
        if (!provider) {
          throw new AiError("NOT_CONFIGURED", `${ref.provider} is not configured`, ref);
        }
        const response = await streamAttempt(provider, ref, route, request, options, emitted);
        breaker.recordSuccess(circuitKey);
        deps.onAttempt?.({ task, ...ref, role, ok: true, durationMs: now() - started });
        return {
          ...response,
          task,
          provider: ref.provider,
          model: ref.model,
          usedFallback: role === "fallback",
          failures,
          cached: false,
        };
      } catch (err) {
        const error = toAiError(err, ref);
        if (error.code !== "ABORTED") breaker.recordFailure(circuitKey);
        deps.onAttempt?.({
          task,
          ...ref,
          role,
          ok: false,
          durationMs: now() - started,
          errorCode: error.code,
          status: error.status,
        });
        // Cancelled, or text already reached the caller: a fallback would repeat or mix answers.
        if (error.code === "ABORTED" || emitted.value) throw error;
        failures.push({
          provider: ref.provider,
          model: ref.model,
          code: error.code,
          status: error.status,
        });
      }
    }

    throw new AiError("PROVIDER_UNAVAILABLE", `every model for ${task} failed`, {
      attempts: failures,
    });
  }

  async function stream(
    task: AiTask,
    request: GenerateRequest,
    options: StreamOptions,
  ): Promise<GenerateResult> {
    const promptVersion = options.promptVersion ?? "v1";
    const cacheKey = buildCacheKey({ task, promptVersion, request });
    const started = now();
    try {
      const result = await streamFromProviders(task, request, options);
      await meterCall({
        task,
        provider: result.provider,
        model: result.model,
        promptVersion,
        userId: options.userId,
        inputTokens: result.usage?.inputTokens ?? 0,
        outputTokens: result.usage?.outputTokens ?? 0,
        costUsd: estimateCostUsd(result.model, result.usage ?? {}, deps.prices),
        durationMs: now() - started,
        ok: true,
        cached: false,
        cacheKey,
      });
      return result;
    } catch (err) {
      const route = routes[task];
      const error = toAiError(err, route.primary);
      await meterCall({
        task,
        provider: error.provider ?? route.primary.provider,
        model: error.model ?? route.primary.model,
        promptVersion,
        userId: options.userId,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        durationMs: now() - started,
        ok: false,
        errorCode: error.code,
        cached: false,
        cacheKey,
      });
      throw err;
    }
  }

  return { generate, generateStructured, stream };
}

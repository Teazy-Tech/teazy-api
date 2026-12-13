# src/ai

Owner: Goodness. Every AI call in the API goes through `gateway.ts` (README rule 6).

| File                        | Task   | What it is                                                                                         |
| --------------------------- | ------ | -------------------------------------------------------------------------------------------------- |
| `gateway.ts`                | AI-01  | `createAiGateway({ providers })` → `generate(task, request)`; primary, then fallback               |
| `gateway.ts` `stream`       | AI-10  | `stream(task, request, { onText })`; falls back only before any text is sent                       |
| `images.ts`                 | AI-10  | `createImageGateway` → `generateImages(task, prompts)`; image routes and data URLs                 |
| `providers/images.ts`       | AI-10  | Gemini and OpenAI image adapters                                                                   |
| `quiz.ts`                   | AI-11  | Quiz request from the v1 prompt (first 4,000 characters of the lesson)                             |
| `resources.ts`              | AI-12  | Worksheet, slides and rubric requests, worksheet format limit, slide image prompts                 |
| `lessons.ts`                | AI-10  | Classroom and online lesson requests and lesson image prompts from the v1 prompts                  |
| `routes.config.ts`          | AI-01  | Task → primary and fallback model, output token budget, timeout per attempt                        |
| `types.ts`                  | AI-01  | Vendor-neutral messages, requests, responses and the `LlmProvider` interface                       |
| `errors.ts`                 | AI-01  | `AiError` with a typed `code`; `toAiError` maps SDK errors by HTTP status                          |
| `structured.ts`             | AI-03  | JSON extraction, generic repair (fences, trailing commas), Zod validation, retry message           |
| `ocr.ts`                    | AI-13  | Handwriting OCR: MIME allowlist, file signature check and base64 encoding together; reply reading  |
| `providers/`                | AI-01  | `gemini.ts`, `openai.ts` (the only files that import vendor SDKs), `fake.ts` for tests             |
| `prompts/<task>/vN.md`      | AI-00  | Versioned prompts; `prompts/README.md` is the inventory of legacy prompts and model calls          |
| `decorators/`               | AI-03  | Circuit breaker and jittered retry for transient provider failures                                 |
| `decorators/prices.ts`      | AI-02  | Model price table and cost estimate                                                                |
| `decorators/cache.ts`       | AI-02  | Content-addressed cache key, including the prompt version                                          |
| `decorators/stores.ts`      | AI-02  | `AiCallStore` and `AiCacheStore`; in-memory implementations for tests                              |
| `repairs/worksheet.ts`      | AI-03  | `normalizeWorksheet`, the task-specific structured-output repair                                   |
| `evals/cases/`              | AI-00  | 20 to 30 synthetic cases per task for AI-04                                                        |
| `evals/harness.ts`          | AI-04  | Fixture eval runner, rubric scoring and the CI comparison                                          |
| `evals/baseline/`           | AI-04  | Committed baseline report; `pnpm eval:ci` fails if the score drops                                 |
| `decorators/dbCallStore.ts` | OPS-04 | `AiCallStore` backed by the `ai_calls` table                                                       |
| `defaultGateway.ts`         | OPS-04 | `createDefaultAiGateway({ env, db })`: providers from the configured keys, metered into `ai_calls` |

## Using the gateway

```ts
const gateway = createAiGateway({
  providers: createProviders({ geminiApiKey, openaiApiKey }), // keys from config/env.ts
  onAttempt: (event) => logger.info(event, "ai attempt"), // no prompt or output in the event
  cache, // optional
  meter, // optional; writes one ai_calls row per generate call
  onMeterError, // optional; called if a meter write fails (the request still succeeds)
});

const result = await gateway.generate("quiz", {
  messages: [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ],
});
// result.text, result.provider, result.model, result.usedFallback, result.usage
```

## Failure behaviour

- Each attempt has the route's `timeoutMs`. A provider that ignores the abort signal still times out.
- Any failure of the primary (timeout, 429, 5xx, bad key, empty or blocked answer, provider not configured) moves on to the fallback.
- If the caller cancels (`signal`), the gateway stops and does not try the fallback.
- If both models fail, `generate` throws `AiError` with code `PROVIDER_UNAVAILABLE` and the list of failed attempts. Map it to the API error `PROVIDER_UNAVAILABLE` once `core/errors.ts` exists (API-02).
- Error messages and attempt events never contain prompts, student text, model output or keys.

## Structured output (AI-03)

```ts
const { data, retried } = await gateway.generateStructured("quiz", QuizSchema, request, {
  repair: normaliseQuiz, // optional, task-specific, pure
});
```

1. Asks the provider for JSON (with the JSON Schema generated from the Zod schema where the provider supports it).
2. Strips code fences and surrounding text, fixes trailing commas, runs the optional `repair`, then validates with Zod.
3. If invalid, retries once with the reply and the validation errors (paths and messages only) attached.
4. If still invalid, throws `AiError` `INVALID_OUTPUT` with the issues. Provider failures still fall back as in `generate`.

Also in AI-03 (week 2):

- Transient provider failures (`RATE_LIMITED`, `UNAVAILABLE`) get one extra try with jitter, in `decorators/retry.ts`.
- A per-model circuit breaker in `decorators/circuitBreaker.ts` skips a model once it keeps failing, so traffic goes straight to the fallback.
- `repairs/worksheet.ts` ports `normalizeWorksheet` for `generateStructured("resource-worksheet", schema, request, { repair: normalizeWorksheet })`.

## Usage, cost and cache (AI-02)

Pass a `meter` and a `cache` into `createAiGateway`. Every `generate` call writes one row (including cache hits and failures). A repeated identical request with the same prompt version is a cache hit and makes no provider calls. Rows never store prompts or answers. In the app the meter is `createDbCallStore(db)`, which writes to the `ai_calls` table; tests use the in-memory store. A meter write that fails never fails the request: the gateway passes the error and the row to `onMeterError`. Prices in `decorators/prices.ts` are working estimates pending tech-lead confirmation.

## Eval harness (AI-04)

`pnpm eval` scores the committed synthetic cases against fixture answers, using structural checks taken from each case's rubric (JSON shape, section order, typography, marks totals, and similar). Qualitative checks, such as whether a quiz answer is supported by the lesson text, are listed as unevaluated; they need a teacher review or a live-model judge.

`pnpm eval:baseline` writes `evals/baseline/report.json` (scores plus a hash of the prompt files and `routes.config.ts`). `pnpm eval:ci` reruns the harness and fails if that score falls, or if the prompts or routes changed and the baseline was not updated.

This is a fixture baseline, so CI stays deterministic without API keys. A live baseline of the current models can be added once staging keys are available.

## Cost dashboard (OPS-04)

Every metered call is one `ai_calls` row (migration `0001_ops04_ai_calls`). Three views group it by UTC day:

| View                       | One row per            | Columns                                                                              |
| -------------------------- | ---------------------- | ------------------------------------------------------------------------------------ |
| `ai_cost_by_feature_daily` | day + task (feature)   | `calls`, `failed_calls`, `cached_calls`, `input_tokens`, `output_tokens`, `cost_usd` |
| `ai_cost_by_user_daily`    | day + user (signed in) | same                                                                                 |
| `ai_cost_daily`            | day                    | same                                                                                 |

Yesterday's AI cost per feature, in the Supabase SQL editor:

```sql
select task, calls, failed_calls, cached_calls, cost_usd
from ai_cost_by_feature_daily
where day = (now() at time zone 'UTC')::date - 1
order by cost_usd desc;
```

The views use `security_invoker`, so they follow the table's RLS: only the server role can read them. `cost_usd` comes from the price table in `decorators/prices.ts`.

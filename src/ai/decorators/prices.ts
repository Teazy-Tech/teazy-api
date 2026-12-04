/**
 * Model price table (AI-02). Amounts are US dollars per one million tokens.
 * These figures are working estimates so we can record a cost on every call;
 * the tech lead should confirm them before they are used for billing.
 */

export interface ModelPrice {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

export const MODEL_PRICES: Record<string, ModelPrice> = {
  "gemini-3-flash-preview": { inputUsdPerMillion: 0.15, outputUsdPerMillion: 0.6 },
  "gemini-2.5-flash-lite": { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.4 },
  "gemini-2.5-flash": { inputUsdPerMillion: 0.3, outputUsdPerMillion: 2.5 },
  "gpt-6-astra": { inputUsdPerMillion: 2.5, outputUsdPerMillion: 10 },
};

export function priceForModel(
  model: string,
  prices: Record<string, ModelPrice> = MODEL_PRICES,
): ModelPrice | undefined {
  return prices[model];
}

export function estimateCostUsd(
  model: string,
  usage: { inputTokens?: number; outputTokens?: number },
  prices: Record<string, ModelPrice> = MODEL_PRICES,
): number {
  const price = priceForModel(model, prices);
  if (!price) return 0;
  const input = usage.inputTokens ?? 0;
  const output = usage.outputTokens ?? 0;
  return (input * price.inputUsdPerMillion + output * price.outputUsdPerMillion) / 1_000_000;
}

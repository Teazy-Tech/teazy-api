/**
 * Cost per script (marker spec §6), from the model price table (AI-02) and the
 * token counts that metering records in `ai_calls`. A script costs one OCR
 * reading per page, one second reading per page when the second reader is on,
 * and one marking call. The table's prices are working estimates until the
 * tech lead confirms them, so these figures are too.
 *
 * The price function is passed in (the service passes `estimateCostUsd` from
 * `ai/decorators/prices.ts`), since only services may import the AI layer.
 */

export interface CallUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface ScriptCost {
  calls: number;
  usd: number;
}

export type PriceCall = (
  model: string,
  usage: { inputTokens: number; outputTokens: number },
) => number;

export function scriptCost(calls: CallUsage[], price: PriceCall): ScriptCost {
  const usd = calls.reduce(
    (sum, call) =>
      sum + price(call.model, { inputTokens: call.inputTokens, outputTokens: call.outputTokens }),
    0,
  );
  return { calls: calls.length, usd };
}

export interface CostProjection {
  scripts: number;
  meanUsdPerScript: number;
  totalUsd: number;
  /** Only when an exchange rate is given: the code holds no rate of its own. */
  totalNgn: number | null;
}

/**
 * Projects measured per-script costs to a monthly volume, for example 300
 * scripts. Pass the costs of real scripts measured on staging; with no
 * measurements the projection is zero, never a guess.
 */
export function projectCost(
  measured: ScriptCost[],
  scripts: number,
  ngnPerUsd?: number,
): CostProjection {
  const mean =
    measured.length === 0 ? 0 : measured.reduce((sum, s) => sum + s.usd, 0) / measured.length;
  const totalUsd = mean * scripts;
  return {
    scripts,
    meanUsdPerScript: mean,
    totalUsd,
    totalNgn: ngnPerUsd === undefined ? null : totalUsd * ngnPerUsd,
  };
}

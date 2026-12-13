import type { Env } from "../config/env.js";
import type { Database } from "../db/client.js";
import { createDbCallStore } from "./decorators/dbCallStore.js";
import { createAiGateway, type AiGateway, type AiGatewayDeps } from "./gateway.js";
import { createProviders } from "./providers/index.js";

export interface DefaultAiGatewayOptions {
  env: Pick<Env, "GEMINI_API_KEY" | "OPENAI_API_KEY">;
  db: Database;
  onAttempt?: AiGatewayDeps["onAttempt"];
  onMeterError?: AiGatewayDeps["onMeterError"];
}

/**
 * The gateway the app uses: providers from the configured keys, and every
 * `generate` call metered into the `ai_calls` table (OPS-04).
 */
export function createDefaultAiGateway(options: DefaultAiGatewayOptions): AiGateway {
  return createAiGateway({
    providers: createProviders({
      geminiApiKey: options.env.GEMINI_API_KEY,
      openaiApiKey: options.env.OPENAI_API_KEY,
    }),
    meter: createDbCallStore(options.db),
    onAttempt: options.onAttempt,
    onMeterError: options.onMeterError,
  });
}

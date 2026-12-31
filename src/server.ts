import { createApp } from "./app.js";
import { getEnv } from "./config/env.js";
import { createLogger } from "./core/logger.js";
import { createDb } from "./db/client.js";
import { createSentryReporter } from "./integrations/monitoring/sentry.js";
import { createGenerationGuards } from "./middleware/requestSafety.js";
import { createModulesRouter } from "./modules/index.js";

const env = getEnv();
const logger = createLogger({
  level: env.LOG_LEVEL,
  pretty: env.NODE_ENV === "development",
});

const { client, db } = createDb(env.DATABASE_URL);

const reportError = createSentryReporter({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV });

const app = createApp({
  logger,
  reportError,
  corsOrigins: env.CORS_ORIGINS,
  apiRouter: createModulesRouter(db, { generationGuards: createGenerationGuards(db) }),
  exposeDocs: env.NODE_ENV !== "production",
  readiness: async () => {
    await client`select 1`;
    return true;
  },
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, "teazy-api listening");
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info({ signal }, "shutting down");

  server.close((error) => {
    if (error) {
      logger.error({ err: error }, "http server close failed");
    }
    void client
      .end({ timeout: 5 })
      .catch((closeError: unknown) => logger.error({ err: closeError }, "database close failed"))
      .finally(() => process.exit(error ? 1 : 0));
  });

  setTimeout(() => {
    logger.error("forced shutdown due to timeout");
    process.exit(1);
  }, 10_000).unref();
}

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

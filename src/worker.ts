import { getEnv } from "./config/env.js";
import { createLogger } from "./core/logger.js";
import { createJobQueue } from "./jobs/queue.js";
import { registerWorkers } from "./jobs/workers/index.js";

const env = getEnv();
const logger = createLogger({
  level: env.LOG_LEVEL,
  pretty: env.NODE_ENV === "development",
});

async function main(): Promise<void> {
  const queue = await createJobQueue({ connectionString: env.DATABASE_URL, logger });

  try {
    await registerWorkers(queue, logger);
  } catch (error) {
    await queue.stop().catch(() => undefined);
    throw error;
  }

  logger.info("teazy-worker started");

  let stopping = false;

  async function shutdown(signal: NodeJS.Signals): Promise<void> {
    if (stopping) {
      return;
    }

    stopping = true;
    logger.info({ signal }, "shutting down worker");

    try {
      await queue.stop();
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, "worker shutdown failed");
      process.exit(1);
    }
  }

  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  logger.error({ err: error }, "worker failed to start");
  process.exit(1);
});

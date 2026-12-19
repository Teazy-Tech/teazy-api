import type { Logger } from "../../core/logger.js";
import type { JobQueue } from "../queue.js";
import { registerTestWorker } from "./testJob.js";

/** Registers every job worker. Each worker file stays a thin call into a module service. */
export async function registerWorkers(queue: JobQueue, logger?: Logger): Promise<void> {
  await registerTestWorker(queue, logger);
}

import { Router, type RequestHandler } from "express";
import { createUsageController } from "./usage.controller.js";
import { createQuotaStore, createUsageRepository } from "./usage.repository.js";
import { createUsageRouter } from "./usage.routes.js";
import { createGenerationQuota } from "./usage.quota.js";
import { createUsageService } from "./usage.service.js";

export * from "./usage.schemas.js";
export { createGenerationQuota } from "./usage.quota.js";

export interface UsageModuleOptions {
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
  /** Injected in tests so the month boundaries are fixed. */
  now?: () => Date;
}

/** Module factory (API-11): `server.ts` passes the shared Drizzle handle. */
export function createUsageModule(
  database: Parameters<typeof createUsageRepository>[0],
  options: UsageModuleOptions = {},
): Router {
  const repository = createUsageRepository(database);
  const service = createUsageService({ repository, now: options.now });
  const controller = createUsageController(service);

  return createUsageRouter({ controller, authenticate: options.authenticate });
}

/**
 * The monthly generation allowance for the lessons, quizzes and resources
 * modules: plan-aware, reserve then commit or release (API-04 store).
 */
export function createPlanQuota(
  database: Parameters<typeof createUsageRepository>[0],
  now?: () => Date,
) {
  return createGenerationQuota({
    store: createQuotaStore(database),
    repository: createUsageRepository(database),
    now,
  });
}

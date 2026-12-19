import { Router, type RequestHandler } from "express";
import { createJobsController } from "./jobs.controller.js";
import { createJobsRepository } from "./jobs.repository.js";
import { createJobsRouter } from "./jobs.routes.js";
import { createJobsService } from "./jobs.service.js";

export * from "./jobs.schemas.js";
export * from "./jobs.types.js";

export interface JobsModuleOptions {
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
}

/** Builds `GET /jobs/:id` over the shared database handle. */
export function createJobsModule(
  database: Parameters<typeof createJobsRepository>[0],
  options: JobsModuleOptions = {},
): Router {
  const repository = createJobsRepository(database);
  const service = createJobsService(repository);
  const controller = createJobsController(service);

  return createJobsRouter({ controller, authenticate: options.authenticate });
}

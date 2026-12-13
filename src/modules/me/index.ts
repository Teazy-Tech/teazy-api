import { Router, type RequestHandler } from "express";
import { createMeController } from "./me.controller.js";
import { createMeRepository } from "./me.repository.js";
import { createMeRouter } from "./me.routes.js";
import { createMeService } from "./me.service.js";

export * from "./me.schemas.js";

export interface MeModuleOptions {
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
}

/**
 * Reference module factory (API-06). `server.ts` passes the shared Drizzle
 * handle; tests pass a Testcontainers handle.
 */
export function createMeModule(
  database: Parameters<typeof createMeRepository>[0],
  options: MeModuleOptions = {},
): Router {
  const repository = createMeRepository(database);
  const service = createMeService({ repository });
  const controller = createMeController(service);

  return createMeRouter({ controller, authenticate: options.authenticate });
}

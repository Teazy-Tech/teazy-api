import { Router, type RequestHandler } from "express";
import { createWorkspaceController } from "./workspace.controller.js";
import { createWorkspaceRepository } from "./workspace.repository.js";
import { createWorkspaceRouter } from "./workspace.routes.js";
import { createWorkspaceService } from "./workspace.service.js";

export * from "./workspace.schemas.js";
export * from "./workspace.types.js";

export interface WorkspaceModuleOptions {
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
}

/**
 * Workspace module factory (API-10). `server.ts` passes the shared Drizzle
 * handle; tests pass a Testcontainers handle.
 */
export function createWorkspaceModule(
  database: Parameters<typeof createWorkspaceRepository>[0],
  options: WorkspaceModuleOptions = {},
): Router {
  const repository = createWorkspaceRepository(database);
  const service = createWorkspaceService({ repository });
  const controller = createWorkspaceController(service);

  return createWorkspaceRouter({ controller, authenticate: options.authenticate });
}

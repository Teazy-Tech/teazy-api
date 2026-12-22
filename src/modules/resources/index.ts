import type { RequestHandler, Router } from "express";
import { createResourcesController } from "./resources.controller.js";
import { createResourcesRepository } from "./resources.repository.js";
import { createResourcesRouter } from "./resources.routes.js";
import {
  createDefaultResourceGateways,
  createResourcesService,
  type ResourcesServiceDeps,
} from "./resources.service.js";

export * from "./resources.schemas.js";
export type { Resource, ResourcesService } from "./resources.service.js";

export interface ResourcesModuleOptions {
  /** Rate limit and idempotency (API-04) for the routes that call a model. */
  guards?: RequestHandler[];
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
  gateway?: ResourcesServiceDeps["gateway"];
  imageGateway?: ResourcesServiceDeps["imageGateway"];
  /** Monthly allowance (kinds "worksheet" and "slides"); API-04's quota store plugs in here. */
  quota?: ResourcesServiceDeps["quota"];
}

/** Resources (AI-12). `server.ts` passes the shared Drizzle handle; tests pass fakes. */
export function createResourcesModule(
  database: Parameters<typeof createResourcesRepository>[0],
  options: ResourcesModuleOptions = {},
): Router {
  const defaults = createDefaultResourceGateways();
  const service = createResourcesService({
    repository: createResourcesRepository(database),
    gateway: options.gateway ?? defaults.gateway,
    imageGateway: options.imageGateway ?? defaults.imageGateway,
    quota: options.quota,
  });
  return createResourcesRouter({
    controller: createResourcesController(service),
    authenticate: options.authenticate,
    guards: options.guards,
  });
}

import type { RequestHandler, Router } from "express";
import { createLessonsController } from "./lessons.controller.js";
import { createLessonsRepository } from "./lessons.repository.js";
import { createLessonsRouter } from "./lessons.routes.js";
import {
  createDefaultLessonGateways,
  createLessonsService,
  type LessonsServiceDeps,
} from "./lessons.service.js";

export * from "./lessons.schemas.js";
export { toGenerationError } from "./lessons.service.js";
export type { Lesson, LessonsService } from "./lessons.service.js";
export { unlimitedQuota } from "./lessons.types.js";
export type { GenerationKind, GenerationQuota, QuotaReservation } from "./lessons.types.js";

export interface LessonsModuleOptions {
  /** Rate limit and idempotency (API-04) for the routes that call a model. */
  guards?: RequestHandler[];
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
  gateway?: LessonsServiceDeps["gateway"];
  imageGateway?: LessonsServiceDeps["imageGateway"];
  /** Monthly allowance; API-04's quota store plugs in here. */
  quota?: LessonsServiceDeps["quota"];
}

/** Lessons (AI-10). `server.ts` passes the shared Drizzle handle; tests pass fakes. */
export function createLessonsModule(
  database: Parameters<typeof createLessonsRepository>[0],
  options: LessonsModuleOptions = {},
): Router {
  const defaults = createDefaultLessonGateways();
  const service = createLessonsService({
    repository: createLessonsRepository(database),
    gateway: options.gateway ?? defaults.gateway,
    imageGateway: options.imageGateway ?? defaults.imageGateway,
    quota: options.quota,
  });
  return createLessonsRouter({
    controller: createLessonsController(service),
    authenticate: options.authenticate,
    guards: options.guards,
  });
}

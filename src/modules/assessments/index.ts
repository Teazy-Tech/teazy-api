import type { RequestHandler, Router } from "express";
import { createAssessmentsController } from "./assessments.controller.js";
import { createAssessmentsRepository } from "./assessments.repository.js";
import { createAssessmentsRouter } from "./assessments.routes.js";
import {
  createDefaultAssessmentsService,
  type AssessmentsService,
  type MarkingQuota,
} from "./assessments.service.js";

export * from "./assessments.schemas.js";
export {
  SCRIPT_STATES,
  transition,
  type ScriptEvent,
  type ScriptState,
} from "./assessments.state.js";
export { FLAG_KINDS, FLAG_SOURCES, type ReviewFlag } from "./assessments.flags.js";
export type { Assessment, AssessmentsService, MarkingQuota } from "./assessments.service.js";

export interface AssessmentsModuleOptions {
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
  /** Injected in tests; defaults to the real service on this database. */
  service?: AssessmentsService;
  /** Scripts allowed per period; plugs into the usage module's limits. */
  quota?: MarkingQuota;
}

/** Single-script marking (AI-14). `server.ts` passes the shared Drizzle handle; tests pass fakes. */
export function createAssessmentsModule(
  database: Parameters<typeof createAssessmentsRepository>[0],
  options: AssessmentsModuleOptions = {},
): Router {
  const service =
    options.service ??
    createDefaultAssessmentsService(createAssessmentsRepository(database), options.quota);
  return createAssessmentsRouter({
    controller: createAssessmentsController(service),
    authenticate: options.authenticate,
  });
}

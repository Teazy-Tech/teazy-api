import type { RequestHandler, Router } from "express";
import { createAssessmentsController } from "./assessments.controller.js";
import { createAssessmentsRouter } from "./assessments.routes.js";

export * from "./assessments.schemas.js";
export {
  SCRIPT_STATES,
  transition,
  type ScriptEvent,
  type ScriptState,
} from "./assessments.state.js";
export { FLAG_KINDS, FLAG_SOURCES, type ReviewFlag } from "./assessments.flags.js";

export interface AssessmentsModuleOptions {
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
}

/** Single-script marking (AI-14). Contract only: every endpoint answers 501 for now. */
export function createAssessmentsModule(options: AssessmentsModuleOptions = {}): Router {
  return createAssessmentsRouter({
    controller: createAssessmentsController(),
    authenticate: options.authenticate,
  });
}

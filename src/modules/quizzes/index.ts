import type { RequestHandler, Router } from "express";
import { createQuizzesController } from "./quizzes.controller.js";
import { createQuizzesRepository } from "./quizzes.repository.js";
import { createQuizzesRouter } from "./quizzes.routes.js";
import {
  createDefaultQuizGateway,
  createQuizzesService,
  type QuizzesServiceDeps,
} from "./quizzes.service.js";

export * from "./quizzes.schemas.js";
export type { Quiz, QuizzesService } from "./quizzes.service.js";

export interface QuizzesModuleOptions {
  /** Rate limit and idempotency (API-04) for the routes that call a model. */
  guards?: RequestHandler[];
  /** Injected in tests; defaults to Supabase JWKS verification. */
  authenticate?: RequestHandler;
  gateway?: QuizzesServiceDeps["gateway"];
  /** Monthly allowance (kind "quiz"); API-04's quota store plugs in here. */
  quota?: QuizzesServiceDeps["quota"];
}

/** Quizzes (AI-11). `server.ts` passes the shared Drizzle handle; tests pass fakes. */
export function createQuizzesModule(
  database: Parameters<typeof createQuizzesRepository>[0],
  options: QuizzesModuleOptions = {},
): Router {
  const service = createQuizzesService({
    repository: createQuizzesRepository(database),
    gateway: options.gateway ?? createDefaultQuizGateway(),
    quota: options.quota,
  });
  return createQuizzesRouter({
    controller: createQuizzesController(service),
    authenticate: options.authenticate,
    guards: options.guards,
  });
}

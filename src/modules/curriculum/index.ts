import { Router } from "express";
import { createCurriculumController } from "./curriculum.controller.js";
import { createCurriculumRepository } from "./curriculum.repository.js";
import { createCurriculumRouter } from "./curriculum.routes.js";
import { createCurriculumService } from "./curriculum.service.js";

export * from "./curriculum.schemas.js";

/**
 * Public reference reader (API-06). `server.ts` passes the shared Drizzle
 * handle; tests pass a Testcontainers handle.
 */
export function createCurriculumModule(
  database: Parameters<typeof createCurriculumRepository>[0],
): Router {
  const repository = createCurriculumRepository(database);
  const service = createCurriculumService({ repository });
  const controller = createCurriculumController(service);

  return createCurriculumRouter({ controller });
}

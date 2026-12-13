import { Router } from "express";
import { curriculumRouter } from "./curriculum/index.js";
import { documentsRouter } from "./documents/index.js";
import { meRouter } from "./me/index.js";
import { usageRouter } from "./usage/index.js";

/** Every module router, mounted under `/api/v1` by `app.ts`. One line per module. */
export const modulesRouter = Router();

modulesRouter.use("/curricula", curriculumRouter);
modulesRouter.use("/documents", documentsRouter);
modulesRouter.use("/me", meRouter);
modulesRouter.use("/usage", usageRouter);

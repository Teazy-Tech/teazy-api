import { Router } from "express";
import { listCurricula } from "./curriculum.controller.js";

export const curriculumRouter = Router();

curriculumRouter.get("/", listCurricula);

import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { getUsage } from "./usage.controller.js";

export const usageRouter = Router();

usageRouter.get("/", authenticate(), getUsage);

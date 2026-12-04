import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { getMe, updateMe } from "./me.controller.js";

export const meRouter = Router();

meRouter.get("/", authenticate(), getMe);
meRouter.patch("/", authenticate(), updateMe);

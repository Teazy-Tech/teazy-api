import { Router, type RequestHandler } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { createModulesRouter } from "./index.js";
import { createLessonsModule } from "./lessons/index.js";
import { createQuizzesModule } from "./quizzes/index.js";
import { createResourcesModule } from "./resources/index.js";

const asUser: RequestHandler = (req, _res, next) => {
  req.user = { id: "user-a", claims: {} };
  next();
};

/** A guard that turns every request away, as a full rate limit would. */
const limited: RequestHandler = (_req, res) => {
  res.status(429).json({ error: { code: "RATE_LIMITED", message: "Slow down." } });
};

const ID = "6f1c2f9e-7d3b-4f2e-9a43-0c7e7a8b1d10";
const db = {} as never;
const options = { authenticate: asUser, guards: [limited] };

describe("API-04 guards on the routes that call a model", () => {
  it.each([
    ["lessons", createLessonsModule(db, options), ["/", `/${ID}/images`]],
    ["quizzes", createQuizzesModule(db, options), ["/"]],
    ["resources", createResourcesModule(db, options), ["/", "/images"]],
  ] as const)("run before %s's generation routes", async (name, module, paths) => {
    const api = Router();
    api.use(`/${name}`, module);
    const app = createApp({ apiRouter: api });
    for (const path of paths) {
      const res = await request(app).post(`/api/v1/${name}${path}`).send({});
      expect([path, res.status]).toEqual([path, 429]);
    }
  });

  it("are asked for once per module, by bucket", () => {
    const generationGuards = vi.fn((_bucket: string): RequestHandler[] => []);
    createModulesRouter(db, { generationGuards });
    expect(generationGuards.mock.calls.map(([bucket]) => bucket).sort()).toEqual([
      "lessons",
      "quizzes",
      "resources",
    ]);
  });
});

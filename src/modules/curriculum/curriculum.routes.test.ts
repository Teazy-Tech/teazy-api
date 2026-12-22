import { Router } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import { createCurriculumController } from "./curriculum.controller.js";
import { createCurriculumRouter } from "./curriculum.routes.js";
import type { CurriculumService } from "./curriculum.service.js";

const curricula = [
  {
    id: "nigeria-nerdc",
    name: "Nigeria (NERDC)",
    country: "Nigeria",
    flag: "🇳🇬",
    terminology: { exam: "Examination", class: "Class" },
    classLevels: ["SS 1", "SS 2", "SS 3"],
    subjects: ["Mathematics", "English Studies"],
    subjectsByClassLevel: {
      "SS 1": ["Mathematics", "English Studies"],
      "SS 2": ["Mathematics", "English Studies"],
      "SS 3": ["Mathematics", "English Studies"],
    },
  },
];

describe("curriculum routes", () => {
  it("returns every curriculum in a data envelope without auth", async () => {
    const service: CurriculumService = { list: vi.fn(async () => curricula) };
    const controller = createCurriculumController(service);
    const router = Router();
    router.use("/curricula", createCurriculumRouter({ controller }));
    const app = createApp({ apiRouter: router });

    const res = await request(app).get("/api/v1/curricula");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=3600");
    expect(res.body).toEqual({ data: curricula });
    expect(service.list).toHaveBeenCalledTimes(1);
  });
});

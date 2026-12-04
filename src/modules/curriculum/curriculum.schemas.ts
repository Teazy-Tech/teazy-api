import { z } from "zod";
import { ErrorEnvelopeSchema, registry } from "../../openapi/registry.js";

export const CurriculumSchema = registry.register(
  "Curriculum",
  z.object({
    id: z.string(),
    name: z.string(),
    classLevels: z.array(z.string()),
    subjects: z.array(z.string()),
  }),
);

export const CurriculaResponseSchema = registry.register(
  "CurriculaResponse",
  z.object({ data: z.array(CurriculumSchema) }),
);

registry.registerPath({
  method: "get",
  path: "/curricula",
  operationId: "listCurricula",
  tags: ["curriculum"],
  summary: "List curricula, each with its single class list.",
  security: [],
  responses: {
    200: {
      description: "All curricula.",
      content: { "application/json": { schema: CurriculaResponseSchema } },
    },
    429: {
      description: "Too many requests.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

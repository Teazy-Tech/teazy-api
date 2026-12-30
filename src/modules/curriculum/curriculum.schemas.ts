import { z } from "zod";
import { ErrorEnvelopeSchema, registry } from "../../openapi/registry.js";

export const CurriculumTerminologySchema = registry.register(
  "CurriculumTerminology",
  z.object({
    exam: z.string().describe('Wording for an exam, e.g. "Examination" or "Assessment".'),
    class: z.string().describe('Wording for a class, e.g. "Class" or "Grade".'),
  }),
);

export const CurriculumSchema = registry.register(
  "Curriculum",
  z.object({
    id: z.string(),
    name: z.string(),
    country: z.string(),
    flag: z.string(),
    terminology: CurriculumTerminologySchema,
    classLevels: z.array(z.string()),
    subjects: z
      .array(z.string())
      .describe(
        "Canonical subject names for the whole curriculum. Names are the stable identifier used by lessons and workspace filters.",
      ),
    subjectsByClassLevel: z
      .record(z.string(), z.array(z.string()))
      .describe(
        "Subjects taught at each class level from classLevels, keyed by the exact class label.",
      ),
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
  summary: "List curricula with country, flag, terminology and subjects per class level.",
  security: [],
  responses: {
    200: {
      description: "All curricula. Responses are public and cached for one hour.",
      content: { "application/json": { schema: CurriculaResponseSchema } },
    },
    429: {
      description: "Too many requests.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

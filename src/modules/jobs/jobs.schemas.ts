import { z } from "zod";
import { ErrorEnvelopeSchema, registry } from "../../openapi/registry.js";

export const JobIdParamsSchema = registry.register(
  "JobIdParams",
  z.object({
    id: z.uuid(),
  }),
);

export const JobSchema = registry.register(
  "Job",
  z.object({
    id: z.uuid(),
    queue: z.string(),
    state: z.enum(["created", "retry", "active", "completed", "cancelled", "failed"]),
    retries: z.number().int().nonnegative(),
    retryLimit: z.number().int().nonnegative(),
    reason: z.string().nullable(),
    deadLettered: z.boolean(),
    createdAt: z.iso.datetime(),
    startedAt: z.iso.datetime().nullable(),
    completedAt: z.iso.datetime().nullable(),
  }),
);

export const JobResponseSchema = registry.register("JobResponse", z.object({ data: JobSchema }));

registry.registerPath({
  method: "get",
  path: "/jobs/{id}",
  operationId: "getJob",
  tags: ["jobs"],
  summary: "Get the status of a job owned by the signed-in user.",
  security: [{ bearerAuth: [] }],
  request: {
    params: JobIdParamsSchema,
  },
  responses: {
    200: {
      description: "The job's current state, retries and failure reason.",
      content: { "application/json": { schema: JobResponseSchema } },
    },
    400: {
      description: "Validation failed.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    401: {
      description: "Missing or invalid access token.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "Job not found or not owned by the user.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

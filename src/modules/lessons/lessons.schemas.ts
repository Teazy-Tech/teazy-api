import { z } from "zod";
import { ErrorEnvelopeSchema, errorResponses, registry } from "../../openapi/registry.js";

const text = (max: number) => z.string().trim().min(1).max(max);

export const CreateLessonBodySchema = registry.register(
  "CreateLessonBody",
  z
    .object({
      environment: z.enum(["classroom", "online"]).default("classroom"),
      curriculum: text(100)
        .optional()
        .describe('Curriculum name from GET /curricula, e.g. "Nigeria (NERDC)".'),
      subject: text(100),
      classLevel: text(50).optional().describe("Required for classroom lessons."),
      topic: text(300),
      duration: text(50).optional(),
      teachingStyle: text(100).optional(),
      objectives: text(2000).optional(),
      additionalInstructions: text(2000).optional(),
      language: text(50).default("English"),
      ageGroup: text(50).optional().describe("Required for online lessons."),
      platform: text(50).optional().describe("Required for online lessons, e.g. Zoom."),
      title: text(200).optional().describe('Defaults to "<subject>: <topic>".'),
    })
    .superRefine((body, ctx) => {
      if (body.environment === "classroom") {
        if (!body.curriculum)
          ctx.addIssue({
            code: "custom",
            path: ["curriculum"],
            message: "Required for classroom lessons.",
          });
        if (!body.classLevel)
          ctx.addIssue({
            code: "custom",
            path: ["classLevel"],
            message: "Required for classroom lessons.",
          });
      } else {
        if (!body.ageGroup)
          ctx.addIssue({
            code: "custom",
            path: ["ageGroup"],
            message: "Required for online lessons.",
          });
        if (!body.platform)
          ctx.addIssue({
            code: "custom",
            path: ["platform"],
            message: "Required for online lessons.",
          });
      }
    }),
);

export const LessonSchema = registry.register(
  "Lesson",
  z.object({
    id: z.uuid(),
    title: z.string(),
    curriculum: z.string().nullable(),
    subject: z.string().nullable(),
    classLevel: z.string().nullable(),
    topic: z.string().nullable(),
    language: z.string().nullable(),
    content: z.string(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
);

export const LessonResponseSchema = registry.register(
  "LessonResponse",
  z.object({ data: LessonSchema }),
);

export const UpdateLessonBodySchema = registry.register(
  "UpdateLessonBody",
  z
    .object({
      title: text(200).optional(),
      content: z.string().trim().min(1).max(100_000).optional(),
    })
    .refine((body) => body.title !== undefined || body.content !== undefined, {
      message: "Send a title, content or both.",
    }),
);

export const LessonIdParamsSchema = z.object({ id: z.uuid() });

export const LessonImagesResponseSchema = registry.register(
  "LessonImagesResponse",
  z.object({
    data: z.object({
      images: z
        .array(z.string().nullable())
        .length(3)
        .describe("Three diagram data URLs (base64 PNG or JPEG); null where a picture failed."),
    }),
  }),
);

export const LessonStreamEventSchema = registry.register(
  "LessonStreamEvent",
  z
    .discriminatedUnion("event", [
      z.object({ event: z.literal("delta"), data: z.object({ text: z.string() }) }),
      z.object({ event: z.literal("done"), data: z.object({ data: LessonSchema }) }),
      z.object({ event: z.literal("error"), data: ErrorEnvelopeSchema }),
    ])
    .describe(
      "Server-sent events on POST /lessons: any number of `delta` events with the next piece of text, then one `done` event with the saved lesson, or one `error` event.",
    ),
);

const errorContent = { "application/json": { schema: ErrorEnvelopeSchema } };
const idParams = { params: LessonIdParamsSchema };
const notFound = { description: "No lesson with this id belongs to you.", content: errorContent };

registry.registerPath({
  method: "post",
  path: "/lessons",
  operationId: "createLesson",
  tags: ["lessons"],
  summary: "Generate a lesson note, streamed as server-sent events, and save it.",
  security: [{ bearerAuth: [] }],
  request: {
    body: { required: true, content: { "application/json": { schema: CreateLessonBodySchema } } },
  },
  responses: {
    200: {
      description:
        "`text/event-stream` of LessonStreamEvent: `event: delta` lines with text, then `event: done` with the saved lesson (or `event: error`). A failed generation uses no quota.",
      content: { "text/event-stream": { schema: LessonStreamEventSchema } },
    },
    400: { description: "Validation failed.", content: errorContent },
    401: errorResponses[401],
    429: { description: "QUOTA_EXCEEDED: no lesson notes left this month.", content: errorContent },
    503: { description: "PROVIDER_UNAVAILABLE before any text was sent.", content: errorContent },
  },
});

registry.registerPath({
  method: "get",
  path: "/lessons/{id}",
  operationId: "getLesson",
  tags: ["lessons"],
  summary: "Get one of your saved lessons.",
  security: [{ bearerAuth: [] }],
  request: idParams,
  responses: {
    200: {
      description: "The lesson.",
      content: { "application/json": { schema: LessonResponseSchema } },
    },
    400: { description: "Invalid id.", content: errorContent },
    401: errorResponses[401],
    404: notFound,
  },
});

registry.registerPath({
  method: "patch",
  path: "/lessons/{id}",
  operationId: "updateLesson",
  tags: ["lessons"],
  summary: "Save a teacher's edit. The line diff from the previous text is recorded.",
  security: [{ bearerAuth: [] }],
  request: {
    ...idParams,
    body: { required: true, content: { "application/json": { schema: UpdateLessonBodySchema } } },
  },
  responses: {
    200: {
      description: "The updated lesson.",
      content: { "application/json": { schema: LessonResponseSchema } },
    },
    400: { description: "Validation failed.", content: errorContent },
    401: errorResponses[401],
    404: notFound,
  },
});

registry.registerPath({
  method: "delete",
  path: "/lessons/{id}",
  operationId: "deleteLesson",
  tags: ["lessons"],
  summary: "Delete one of your saved lessons.",
  security: [{ bearerAuth: [] }],
  request: idParams,
  responses: {
    204: { description: "Deleted." },
    400: { description: "Invalid id.", content: errorContent },
    401: errorResponses[401],
    404: notFound,
  },
});

registry.registerPath({
  method: "post",
  path: "/lessons/{id}/images",
  operationId: "createLessonImages",
  tags: ["lessons"],
  summary: "Generate three teaching diagrams for a saved lesson.",
  security: [{ bearerAuth: [] }],
  request: idParams,
  responses: {
    200: {
      description: "Three diagrams.",
      content: { "application/json": { schema: LessonImagesResponseSchema } },
    },
    400: { description: "Invalid id.", content: errorContent },
    401: errorResponses[401],
    404: notFound,
    503: { description: "PROVIDER_UNAVAILABLE: no diagram could be made.", content: errorContent },
  },
});

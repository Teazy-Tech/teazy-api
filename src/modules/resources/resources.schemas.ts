import { z } from "zod";
import { ErrorEnvelopeSchema, errorResponses, registry } from "../../openapi/registry.js";

const text = (max: number) => z.string().trim().min(1).max(max);
const strings = z.array(z.string());

export const RESOURCE_KINDS = ["worksheet", "slides", "rubric"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const WorksheetSchema = registry.register(
  "Worksheet",
  z.object({
    title: z.string(),
    subject: z.string(),
    level: z.string(),
    topic: z.string(),
    ageBand: z.enum(["early", "primary", "secondary", "university"]),
    instructions: z.string(),
    totalMarks: z.number(),
    sections: z
      .array(
        z.object({
          heading: z.string(),
          instructions: z.string(),
          format: z.enum([
            "mcq",
            "fill_blank",
            "short",
            "long",
            "matching",
            "true_false",
            "labelling",
            "maths",
            "table",
            "drawing",
            "tracing",
            "sequencing",
          ]),
          questions: z.array(
            z.looseObject({
              prompt: z.string(),
              marks: z.number(),
              lines: z.number(),
              options: strings,
              left: strings,
              right: strings,
              items: strings,
              labels: strings,
              tableHeaders: strings,
              tableRows: z.array(strings),
              imagePrompt: z.string(),
              answer: z.string(),
            }),
          ),
        }),
      )
      .min(1),
  }),
);

export const SlidesSchema = registry.register(
  "SlideDeck",
  z.object({
    title: z.string(),
    subtitle: z.string(),
    slides: z
      .array(
        z.object({
          title: z.string(),
          bullets: strings,
          notes: z.string(),
          imagePrompt: z.string(),
        }),
      )
      .min(1),
  }),
);

export const RubricSchema = registry.register(
  "Rubric",
  z.object({
    title: z.string(),
    levels: strings.min(1),
    criteria: z
      .array(z.object({ name: z.string(), weight: z.number(), descriptors: strings }))
      .min(1),
  }),
);

export const RESOURCE_SCHEMAS = {
  worksheet: WorksheetSchema,
  slides: SlidesSchema,
  rubric: RubricSchema,
} as const;

export type ResourceContent =
  z.infer<typeof WorksheetSchema> | z.infer<typeof SlidesSchema> | z.infer<typeof RubricSchema>;

export const CreateResourceBodySchema = registry.register(
  "CreateResourceBody",
  z.object({
    kind: z.enum(RESOURCE_KINDS),
    topic: text(300),
    subject: text(100).optional(),
    level: text(50).optional().describe("Class or level, e.g. JSS 1."),
    details: text(2000).optional().describe("Extra details, e.g. the number or type of questions."),
    notes: text(20_000).optional().describe("Teacher notes or lesson text to build from."),
    audience: z.enum(["k12", "higher-ed"]).default("k12"),
    title: text(200).optional().describe("Defaults to the generated title."),
  }),
);

export const ResourceMetadataSchema = z.object({
  topic: z.string().optional(),
  subject: z.string().optional(),
  level: z.string().optional(),
  audience: z.string().optional(),
});

export const ResourceSchema = registry.register(
  "Resource",
  z.object({
    id: z.uuid(),
    kind: z.string().describe("worksheet, slides or rubric."),
    title: z.string(),
    content: z.union([WorksheetSchema, SlidesSchema, RubricSchema]).nullable(),
    metadata: ResourceMetadataSchema,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
);

export const ResourceResponseSchema = registry.register(
  "ResourceResponse",
  z.object({ data: ResourceSchema }),
);
export const ResourceListResponseSchema = registry.register(
  "ResourceListResponse",
  z.object({ data: z.array(ResourceSchema) }),
);

export const ListResourcesQuerySchema = z.object({ kind: z.enum(RESOURCE_KINDS).optional() });

export const UpdateResourceBodySchema = registry.register(
  "UpdateResourceBody",
  z
    .object({
      title: text(200).optional(),
      content: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("The full edited resource; must match the schema for the resource's kind."),
    })
    .refine((body) => body.title !== undefined || body.content !== undefined, {
      message: "Send a title or content.",
    }),
);

export const ResourceImagesBodySchema = registry.register(
  "ResourceImagesBody",
  z.object({
    prompts: z
      .array(text(1000))
      .min(1)
      .max(14)
      .describe("One picture description per slide or question."),
    topic: text(300),
    style: z.enum(["slides", "worksheet"]).default("slides"),
  }),
);

export const ResourceImagesResponseSchema = registry.register(
  "ResourceImagesResponse",
  z.object({
    data: z.object({
      images: z
        .array(z.string().nullable())
        .describe("One PNG data URL per prompt, in order; null where that picture failed."),
    }),
  }),
);

export const ResourceIdParamsSchema = z.object({ id: z.uuid() });

const errorContent = { "application/json": { schema: ErrorEnvelopeSchema } };
const idParams = { params: ResourceIdParamsSchema };
const notFound = { description: "No resource with this id belongs to you.", content: errorContent };
const json = (schema: z.ZodType) => ({ "application/json": { schema } });
const base = { tags: ["resources"], security: [{ bearerAuth: [] }] };

registry.registerPath({
  ...base,
  method: "post",
  path: "/resources",
  operationId: "createResource",
  summary: "Generate a worksheet, slide deck or rubric and save it.",
  request: { body: { required: true, content: json(CreateResourceBodySchema) } },
  responses: {
    201: { description: "The saved resource.", content: json(ResourceResponseSchema) },
    400: { description: "Validation failed.", content: errorContent },
    401: errorResponses[401],
    429: {
      description:
        "QUOTA_EXCEEDED: no worksheets or slide decks left this month. Rubrics use no quota.",
      content: errorContent,
    },
    503: {
      description: "PROVIDER_UNAVAILABLE. A failed generation uses no quota.",
      content: errorContent,
    },
  },
});

registry.registerPath({
  ...base,
  method: "post",
  path: "/resources/images",
  operationId: "createResourceImages",
  summary: "Make pictures for slides or worksheet questions from their image prompts.",
  request: { body: { required: true, content: json(ResourceImagesBodySchema) } },
  responses: {
    200: { description: "The pictures.", content: json(ResourceImagesResponseSchema) },
    400: { description: "Validation failed.", content: errorContent },
    401: errorResponses[401],
    503: { description: "PROVIDER_UNAVAILABLE: no picture could be made.", content: errorContent },
  },
});

registry.registerPath({
  ...base,
  method: "get",
  path: "/resources",
  operationId: "listResources",
  summary: "List your saved resources, newest first, optionally by kind.",
  request: { query: ListResourcesQuerySchema },
  responses: {
    200: { description: "Your resources.", content: json(ResourceListResponseSchema) },
    400: { description: "Invalid kind.", content: errorContent },
    401: errorResponses[401],
  },
});

registry.registerPath({
  ...base,
  method: "get",
  path: "/resources/{id}",
  operationId: "getResource",
  summary: "Get one of your saved resources.",
  request: idParams,
  responses: {
    200: { description: "The resource.", content: json(ResourceResponseSchema) },
    400: { description: "Invalid id.", content: errorContent },
    401: errorResponses[401],
    404: notFound,
  },
});

registry.registerPath({
  ...base,
  method: "patch",
  path: "/resources/{id}",
  operationId: "updateResource",
  summary: "Rename a resource or save the teacher's edited content.",
  request: { ...idParams, body: { required: true, content: json(UpdateResourceBodySchema) } },
  responses: {
    200: { description: "The updated resource.", content: json(ResourceResponseSchema) },
    400: {
      description: "Validation failed, including content that does not match the kind.",
      content: errorContent,
    },
    401: errorResponses[401],
    404: notFound,
  },
});

registry.registerPath({
  ...base,
  method: "delete",
  path: "/resources/{id}",
  operationId: "deleteResource",
  summary: "Delete one of your saved resources.",
  request: idParams,
  responses: {
    204: { description: "Deleted." },
    400: { description: "Invalid id.", content: errorContent },
    401: errorResponses[401],
    404: notFound,
  },
});

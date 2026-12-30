import { z } from "zod";
import { ErrorEnvelopeSchema, registry } from "../../openapi/registry.js";
import { WORKSPACE_KINDS, WORKSPACE_TYPES } from "./workspace.types.js";

export const WorkspaceKindSchema = registry.register(
  "WorkspaceKind",
  z.enum(WORKSPACE_KINDS).describe("Which saved table an item comes from."),
);

export const WorkspaceTypeSchema = registry.register(
  "WorkspaceType",
  z
    .enum(WORKSPACE_TYPES)
    .describe("Concrete content type used by the web page (e.g. worksheet, slides, rubric)."),
);

export const WorkspaceItemSchema = registry.register(
  "WorkspaceItem",
  z.object({
    kind: WorkspaceKindSchema,
    type: WorkspaceTypeSchema,
    id: z.string().min(1).describe("Item id; UUID for saved_* rows, video job id for videos."),
    title: z.string(),
    curriculum: z.string().nullable(),
    subject: z.string().nullable(),
    classLevel: z.string().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
);

export const WorkspaceListQuerySchema = registry.register(
  "WorkspaceListQuery",
  z.object({
    kind: WorkspaceKindSchema.optional().describe("Limit the mixed list to one kind."),
    q: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe("Case-insensitive search across the item's title and metadata."),
    curriculum: z.string().trim().min(1).max(120).optional(),
    class: z.string().trim().min(1).max(120).optional().describe("Class / grade level."),
    subject: z.string().trim().min(1).max(120).optional(),
    cursor: z.string().min(1).optional().describe("Opaque cursor from `meta.nextCursor`."),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
);

export const WorkspaceListResponseSchema = registry.register(
  "WorkspaceListResponse",
  z.object({
    data: z.array(WorkspaceItemSchema),
    meta: z.object({ nextCursor: z.string().nullable() }),
  }),
);

export const WorkspaceItemParamsSchema = registry.register(
  "WorkspaceItemParams",
  z.object({
    kind: WorkspaceKindSchema,
    id: z.uuid(),
  }),
);

export const WorkspaceVideoParamsSchema = registry.register(
  "WorkspaceVideoParams",
  z.object({
    id: z.string().min(1).describe("Video job id from a workspace item."),
  }),
);

registry.registerPath({
  method: "get",
  path: "/workspace",
  operationId: "listWorkspace",
  tags: ["workspace"],
  summary: "List the signed-in user's saved work across all tables.",
  description:
    "Returns one mixed, newest-first list over the legacy `saved_*` tables with keyset pagination.",
  security: [{ bearerAuth: [] }],
  request: { query: WorkspaceListQuerySchema },
  responses: {
    200: {
      description: "A page of workspace items and the cursor for the next page.",
      content: { "application/json": { schema: WorkspaceListResponseSchema } },
    },
    400: {
      description: "Validation failed or an invalid cursor.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    401: {
      description: "Missing or invalid access token.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

registry.registerPath({
  method: "delete",
  path: "/workspace/{kind}/{id}",
  operationId: "deleteWorkspaceItem",
  tags: ["workspace"],
  summary: "Delete one of the signed-in user's saved items.",
  security: [{ bearerAuth: [] }],
  request: { params: WorkspaceItemParamsSchema },
  responses: {
    204: { description: "Deleted." },
    400: {
      description: "Unknown kind or malformed id.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    401: {
      description: "Missing or invalid access token.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "The item does not exist or belongs to another user.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

registry.registerPath({
  method: "delete",
  path: "/workspace/video/{id}",
  operationId: "deleteWorkspaceVideo",
  tags: ["workspace"],
  summary: "Delete one of the signed-in user's saved videos.",
  security: [{ bearerAuth: [] }],
  request: { params: WorkspaceVideoParamsSchema },
  responses: {
    204: { description: "Deleted." },
    400: {
      description: "Missing video job id.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    401: {
      description: "Missing or invalid access token.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "The video does not exist or belongs to another user.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export type WorkspaceListQuery = z.infer<typeof WorkspaceListQuerySchema>;
export type WorkspaceItemParams = z.infer<typeof WorkspaceItemParamsSchema>;
export type WorkspaceVideoParams = z.infer<typeof WorkspaceVideoParamsSchema>;

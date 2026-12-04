import { z } from "zod";
import { ErrorEnvelopeSchema, registry } from "../../openapi/registry.js";

export const ProfileSchema = registry.register(
  "Profile",
  z.object({
    id: z.uuid(),
    email: z.email().nullable(),
    displayName: z.string().nullable(),
    role: z.enum(["admin", "user"]),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
);

export const UpdateProfileBodySchema = registry.register(
  "UpdateProfileBody",
  z.object({
    displayName: z.string().min(1).max(100).optional(),
  }),
);

export const ProfileResponseSchema = registry.register(
  "ProfileResponse",
  z.object({ data: ProfileSchema }),
);

registry.registerPath({
  method: "get",
  path: "/me",
  operationId: "getMe",
  tags: ["me"],
  summary: "Get the current user's profile.",
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: "The signed-in user's profile.",
      content: { "application/json": { schema: ProfileResponseSchema } },
    },
    401: {
      description: "Missing or invalid access token.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

registry.registerPath({
  method: "patch",
  path: "/me",
  operationId: "updateMe",
  tags: ["me"],
  summary: "Update the current user's profile.",
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: UpdateProfileBodySchema } },
    },
  },
  responses: {
    200: {
      description: "The updated profile.",
      content: { "application/json": { schema: ProfileResponseSchema } },
    },
    400: {
      description: "Validation failed.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    401: {
      description: "Missing or invalid access token.",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

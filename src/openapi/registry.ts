import { extendZodWithOpenApi, OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

// `registry.register()` tags schemas through the Zod `.openapi()` extension.
extendZodWithOpenApi(z);

/**
 * Single shared registry (README §6). Module `<name>.schemas.ts` files register
 * their components and paths here; `src/openapi/generate.ts` writes the
 * committed contract from it.
 */
export const registry = new OpenAPIRegistry();

export const ErrorBodySchema = registry.register(
  "ErrorBody",
  z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string().optional(),
  }),
);

export const ErrorEnvelopeSchema = registry.register(
  "ErrorEnvelope",
  z.object({ error: ErrorBodySchema }),
);

export const bearerAuth = registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
  description: "Supabase access token.",
});

/** Standard error responses every authenticated operation can return. */
export const errorResponses = {
  401: {
    description: "Missing or invalid access token.",
    content: { "application/json": { schema: ErrorEnvelopeSchema } },
  },
  403: {
    description: "Authenticated but not allowed.",
    content: { "application/json": { schema: ErrorEnvelopeSchema } },
  },
} as const;

import { OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { registry } from "./paths.js";

export function buildOpenApiDocument() {
  const generator = new OpenApiGeneratorV31(registry.definitions, {
    sortComponents: "alphabetically",
  });

  return generator.generateDocument({
    openapi: "3.1.0",
    info: {
      title: "Teazy API",
      version: "0.1.0",
      description:
        "Backend for Teazy AI. All success responses are `{ data, meta? }`; all errors are `{ error: { code, message, details?, requestId } }`.",
      license: { name: "Proprietary", identifier: "LicenseRef-Proprietary" },
    },
    servers: [{ url: "/api/v1", description: "Versioned API base path." }],
    tags: [
      { name: "me", description: "The signed-in user's profile." },
      { name: "curriculum", description: "Curricula and their class lists." },
      { name: "jobs", description: "Background job status for long-running work." },
      { name: "workspace", description: "The signed-in user's saved work, mixed and paginated." },
    ],
  });
}

export type ApiDocument = ReturnType<typeof buildOpenApiDocument>;

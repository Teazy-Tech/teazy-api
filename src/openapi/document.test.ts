import { describe, expect, it } from "vitest";
import { buildOpenApiDocument } from "./document.js";

describe("OpenAPI document", () => {
  const document = buildOpenApiDocument();

  it("is OpenAPI 3.1 with the first contract paths", () => {
    expect(document.openapi).toBe("3.1.0");
    expect(Object.keys(document.paths ?? {})).toEqual(
      expect.arrayContaining(["/me", "/curricula"]),
    );
  });

  it("declares the shared schemas and bearer security", () => {
    expect(document.components?.schemas?.Profile).toBeDefined();
    expect(document.components?.schemas?.ErrorEnvelope).toBeDefined();
    expect(document.components?.securitySchemes?.bearerAuth).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
  });
});

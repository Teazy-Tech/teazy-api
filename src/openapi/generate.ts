import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOpenApiDocument } from "./document.js";

// Deterministic output: stable registry order + sorted components, so the CI
// freshness check (`pnpm openapi && git diff --exit-code openapi/`) is stable.
const outputPath = fileURLToPath(new URL("../../openapi/openapi.json", import.meta.url));

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`, "utf8");

process.stdout.write(`Wrote ${outputPath}\n`);

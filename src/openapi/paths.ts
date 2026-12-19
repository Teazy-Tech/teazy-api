/**
 * Importing the module public surfaces runs their schema registration as a
 * side effect. `openapi` may import a module only through its `index.ts`.
 */
import "../modules/curriculum/index.js";
import "../modules/jobs/index.js";
import "../modules/me/index.js";

export { bearerAuth, errorResponses, ErrorEnvelopeSchema, registry } from "./registry.js";

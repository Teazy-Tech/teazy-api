/**
 * Importing the module public surfaces runs their schema registration as a
 * side effect. `openapi` may import a module only through its `index.ts`.
 */
import "../modules/assessments/index.js";
import "../modules/curriculum/index.js";
import "../modules/documents/index.js";
import "../modules/jobs/index.js";
import "../modules/lessons/index.js";
import "../modules/me/index.js";
import "../modules/quizzes/index.js";
import "../modules/resources/index.js";
import "../modules/usage/index.js";
import "../modules/workspace/index.js";

export { bearerAuth, errorResponses, ErrorEnvelopeSchema, registry } from "./registry.js";

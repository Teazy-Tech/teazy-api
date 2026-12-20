# assessments (AI-14)

Owner: Goodness, with Toye. Single-script marking, built from Princess's 16 Dec 2026 status document on the handwritten exam marker.

This is the **contract**: schemas, routes and OpenAPI registration, with every endpoint answering `501 Not Implemented` until the service lands on `feat/AI-14-assessments`. The web side (WEB-16) can run `pnpm codegen` and build against `pnpm mock` now.

| File                        | What it does                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| `assessments.schemas.ts`    | Zod schemas and the 13 paths in the OpenAPI registry                                                |
| `assessments.routes.ts`     | `authenticate → validate (or upload) → controller` per route                                        |
| `assessments.controller.ts` | 501 for every route                                                                                 |
| `assessments.state.ts`      | Script states as a pure `transition(state, event)`; release only from `reviewed`; mark-change rules |
| `assessments.flags.ts`      | Structured review flags (page, question, excerpt, reason) and the two-reading comparison            |

Pages are uploaded one per request, so one bad page can be retried (`PUT`) or removed (`DELETE`) without losing the others.

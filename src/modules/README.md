# Module template (API-06 reference)

`me` and `curriculum` are the reference modules. Copy their shape for every new
feature. They follow the request pipeline in the root `README.md` §4 exactly:

```
routes → controller → service → repository → db
```

A request never flows backwards. Routes know about HTTP and middleware,
controllers only translate HTTP to one service call, services hold business
rules, and repositories are the only place with SQL/query-builder code.

## Files in a module

| File                   | Responsibility                                                                |
| ---------------------- | ----------------------------------------------------------------------------- |
| `<name>.schemas.ts`    | Zod request/response schemas registered with the OpenAPI registry.            |
| `<name>.routes.ts`     | Per-route chain: `authenticate` → `validate` → controller. No logic.          |
| `<name>.controller.ts` | Reads `req.user`/`req.body`, calls one service method, sends `{ data }`.      |
| `<name>.service.ts`    | Business rules. No Express, no SQL; receives repositories by injection.       |
| `<name>.repository.ts` | Queries only. Receives `db` through a factory; every user query scopes by id. |
| `index.ts`             | Public API of the module: `create<Name>Module(db, options?)`.                 |
| `README.md`            | Optional feature notes; this file is the template.                            |

## Composition

Modules never create a database connection. The composition root wires them:

```ts
// server.ts
const { client, db } = createDb(env.DATABASE_URL);
const app = createApp({ apiRouter: createModulesRouter(db) /* ... */ });
```

```ts
// modules/index.ts
export function createModulesRouter(database: Parameters<typeof createMeModule>[0]): Router;
```

Tests call the same module factory with a Testcontainers database:

```ts
const app = createApp({
  apiRouter: createMeModule(connection.db, {
    authenticate: authenticate({ verify: async () => ({ id: userId, claims: {} }) }),
  }),
});
```

The optional `authenticate` option exists only so tests can bypass Supabase
JWKS. Production uses the default `authenticate()`.

## Rules reviewers check

1. **Identity comes from the token.** Read the user id from `req.user`; never
   from the body, query string or headers.
2. **Every user-owned query is scoped by `userId`.** Add an integration test
   proving user A cannot see or update user B.
3. **Thin controllers, logic in services, SQL only in repositories.** `core`
   and services must not import Express.
4. **Typed errors.** Throw `AppError` codes from `core/errors.ts`; never leak
   stack traces or provider messages.
5. **Validate every input** with `validate({ body, query, params })`; the parsed
   value replaces `req.body`/`req.query`/`req.params`.

## Reference behaviour

### `me` (authenticated)

- `GET /me` — profile + highest role (`admin` beats `user`) + email.
- `PATCH /me` — updates `displayName` (the only field in the contract).
- The email is read from the verified JWT because `auth.users` is modelled by
  id only; the profile row is still scoped by the token subject.
- Missing profile on `GET /me` is created with defaults (legacy signup trigger
  may not have run), so the Account page never starts on a 404. `PATCH /me`
  still returns `NOT_FOUND` if the row is missing; missing/invalid token →
  `UNAUTHENTICATED`.

### `curriculum` (public)

- `GET /curricula` — every curriculum with `country`, `flag`, form
  `terminology` (`exam`, `class`), **one class list** (`classLevels`), flat
  `subjects`, and `subjectsByClassLevel` keyed by each class label.
- Subject names are the canonical/stable identifier used by lessons and
  workspace filters. Renaming a subject is a breaking data migration.
- Data is seeded by migration `0001_api06_curricula.sql` from the legacy
  `src/lib/curricula.ts` plus the LessonForm lists. Class labels were merged and
  normalised (`SSS 2` → `SS 2`) so each curriculum has a single canonical list;
  migration `0005_api06_curriculum_details.sql` adds the per-class subsets
  derived from the legacy subject levels.
- Responses set `Cache-Control: public, max-age=3600`.
- Read-only: no writes are exposed.

### `lessons` (authenticated, AI-10)

- `POST /lessons` streams the lesson as server-sent events, then saves it.
- `GET/PATCH/DELETE /lessons/:id` and `POST /lessons/:id/images`.
- Takes an injectable `GenerationQuota` (reserve, then commit or release).
- See [`lessons/README.md`](lessons/README.md).

### `quizzes` (authenticated, AI-11)

- `POST /quizzes` generates multiple-choice and short-answer questions with a marking guide.
- `GET /quizzes`, `GET/PATCH/DELETE /quizzes/:id`.
- See [`quizzes/README.md`](quizzes/README.md).

### `resources` (authenticated, AI-12)

- `POST /resources` generates a worksheet, slide deck or rubric as validated JSON.
- `POST /resources/images`, `GET /resources`, `GET/PATCH/DELETE /resources/:id`.
- See [`resources/README.md`](resources/README.md).

## Copying this module

1. Branch `feat/<TASK-ID>-<short-name>`.
2. Add the contract first: `<name>.schemas.ts`, routes returning `501`, then
   `pnpm openapi` and commit `openapi/openapi.json`.
3. Add `<name>.repository.ts` with a `create<Name>Repository(db)` factory.
4. Add `<name>.service.ts` with a `create<Name>Service({ repository })` factory.
5. Add the controller/router factories and `create<Name>Module(db, options?)`.
6. Register the module in `src/modules/index.ts`.
7. Unit-test the service and router with fakes; add one Testcontainers
   integration test for scoping and the happy/failure paths.
8. Update the module table status in the root `README.md`.

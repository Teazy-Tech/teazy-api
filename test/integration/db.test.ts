import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/db/client.js";
import { profiles, usersInAuth } from "../../src/db/schema/index.js";
import { createMeRepository } from "../../src/modules/me/me.repository.js";

const migrationsFolder = fileURLToPath(new URL("../../src/db/migrations", import.meta.url));

// The 26 public tables pulled from the staging Supabase project (API-03), plus
// ai_calls (OPS-04), the three request-safety tables (API-04) and the six
// single-script marking tables (AI-14).
const STAGING_TABLES = [
  "ai_calls",
  "app_settings",
  "assessment_batch_items",
  "assessment_batches",
  "assessment_credits",
  "assessment_flags",
  "assessment_folders",
  "assessment_human_marks",
  "assessment_page_images",
  "assessment_reviews",
  "assessment_script_pages",
  "assessment_script_transitions",
  "assessment_scripts",
  "cached_lessons",
  "cached_quizzes",
  "curricula",
  "edge_rate_limits",
  "entitlements",
  "feature_flags",
  "idempotency_keys",
  "lesson_edits",
  "monthly_assessment_usage",
  "monthly_feature_usage",
  "payments",
  "profiles",
  "promo_codes",
  "promo_redemptions",
  "quota_reservations",
  "rate_limit_buckets",
  "saved_assessments",
  "saved_lessons",
  "saved_marking_schemes",
  "saved_quizzes",
  "saved_resources",
  "subscriptions",
  "usage_counters",
  "user_roles",
  "video_credits",
  "video_jobs",
];

let container: StartedPostgreSqlContainer;
let connection: ReturnType<typeof createDb>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  connection = createDb(container.getConnectionUri());
  await migrate(connection.db, { migrationsFolder });
}, 120_000);

afterAll(async () => {
  await connection?.client.end();
  await container?.stop();
});

describe("database layer", () => {
  it("runs the baseline migration on an empty database", async () => {
    const rows = await connection.client<{ table_name: string }[]>`
      select table_name
      from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'
      order by table_name
    `;

    expect(rows.map((row) => row.table_name)).toEqual(STAGING_TABLES);
  });

  it("reads and updates a profile through the reference repository", async () => {
    const userId = randomUUID();
    const otherUserId = randomUUID();
    const repository = createMeRepository(connection.db);

    await connection.db.insert(usersInAuth).values([{ id: userId }, { id: otherUserId }]);
    await connection.db.insert(profiles).values({ id: userId, displayName: "Ada" });

    await expect(repository.findProfile(userId)).resolves.toMatchObject({ displayName: "Ada" });
    await expect(repository.findProfile(otherUserId)).resolves.toBeUndefined();

    await repository.updateProfile(userId, { displayName: "Ada Lovelace" });

    await expect(repository.findProfile(userId)).resolves.toMatchObject({
      displayName: "Ada Lovelace",
    });
  });
});

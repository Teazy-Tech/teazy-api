import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getEnv } from "../config/env.js";
import * as schema from "./schema/index.js";

/**
 * Drizzle over postgres.js (README §3, API-03).
 *
 * The API connects with a role that bypasses RLS, so authorisation is enforced
 * in code and every user-data query still filters by `userId`. This module is
 * the only place that opens a Postgres connection; repositories receive `db`
 * through their factory instead of importing the client directly.
 */
export function createDb(connectionString: string = getEnv().DATABASE_URL) {
  const client = postgres(connectionString, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });

  return {
    client,
    db: drizzle(client, { schema }),
  };
}

export const { client, db } = createDb();

export type Database = typeof db;

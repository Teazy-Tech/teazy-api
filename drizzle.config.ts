/// <reference types="node" />
import { defineConfig } from "drizzle-kit";
import { loadDatabaseUrl } from "./src/config/env.js";

// drizzle-kit runs outside the tsx scripts, so load `.env` here. Only
// DATABASE_URL is needed; drizzle tooling must not require the AI/payment keys.
try {
  process.loadEnvFile();
} catch {
  // No local .env: CI and containers provide the real environment.
}

const DATABASE_URL = loadDatabaseUrl();

// The schema lives in code (src/db/schema) and migrations are generated from it.
// API-03: the pulled schema is the baseline (0000); legacy histories stay frozen.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema",
  out: "./src/db/migrations",
  dbCredentials: { url: DATABASE_URL },
  strict: true,
  verbose: true,
});

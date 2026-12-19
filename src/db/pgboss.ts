/**
 * Schema pg-boss owns. Kept in `db/` so both the queue (worker) and the jobs
 * repository (API) can read it without a module importing the jobs layer.
 */
export const PGBOSS_SCHEMA = "pgboss";

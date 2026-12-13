CREATE TABLE "ai_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"task" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"user_id" uuid,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"ok" boolean NOT NULL,
	"error_code" text,
	"cached" boolean DEFAULT false NOT NULL,
	"cache_key" text,
	CONSTRAINT "ai_calls_usage_check" CHECK ("ai_calls"."input_tokens" >= 0 AND "ai_calls"."output_tokens" >= 0 AND "ai_calls"."cost_usd" >= 0 AND "ai_calls"."duration_ms" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_calls_created_at_idx" ON "ai_calls" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_calls_user_id_created_at_idx" ON "ai_calls" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE VIEW "public"."ai_cost_by_feature_daily" WITH (security_invoker = true) AS (SELECT (created_at AT TIME ZONE 'UTC')::date AS day, task, count(*)::bigint AS calls,
  count(*) FILTER (WHERE NOT ok)::bigint AS failed_calls,
  count(*) FILTER (WHERE cached)::bigint AS cached_calls,
  coalesce(sum(input_tokens), 0)::bigint AS input_tokens,
  coalesce(sum(output_tokens), 0)::bigint AS output_tokens,
  coalesce(sum(cost_usd), 0)::numeric(14, 6) AS cost_usd FROM "ai_calls" GROUP BY 1, task);--> statement-breakpoint
CREATE VIEW "public"."ai_cost_by_user_daily" WITH (security_invoker = true) AS (SELECT (created_at AT TIME ZONE 'UTC')::date AS day, user_id, count(*)::bigint AS calls,
  count(*) FILTER (WHERE NOT ok)::bigint AS failed_calls,
  count(*) FILTER (WHERE cached)::bigint AS cached_calls,
  coalesce(sum(input_tokens), 0)::bigint AS input_tokens,
  coalesce(sum(output_tokens), 0)::bigint AS output_tokens,
  coalesce(sum(cost_usd), 0)::numeric(14, 6) AS cost_usd FROM "ai_calls" WHERE user_id IS NOT NULL GROUP BY 1, user_id);--> statement-breakpoint
CREATE VIEW "public"."ai_cost_daily" WITH (security_invoker = true) AS (SELECT (created_at AT TIME ZONE 'UTC')::date AS day, count(*)::bigint AS calls,
  count(*) FILTER (WHERE NOT ok)::bigint AS failed_calls,
  count(*) FILTER (WHERE cached)::bigint AS cached_calls,
  coalesce(sum(input_tokens), 0)::bigint AS input_tokens,
  coalesce(sum(output_tokens), 0)::bigint AS output_tokens,
  coalesce(sum(cost_usd), 0)::numeric(14, 6) AS cost_usd FROM "ai_calls" GROUP BY 1);--> statement-breakpoint
CREATE POLICY "Service role manages ai_calls" ON "ai_calls" AS PERMISSIVE FOR ALL TO "service_role" USING (true) WITH CHECK (true);
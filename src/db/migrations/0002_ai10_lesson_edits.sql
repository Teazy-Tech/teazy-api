CREATE TABLE "lesson_edits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lesson_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"before_source" text NOT NULL,
	"diff" jsonb NOT NULL,
	"inserted_lines" integer NOT NULL,
	"deleted_lines" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_edits_before_source_check" CHECK ("lesson_edits"."before_source" IN ('ai', 'teacher'))
);
--> statement-breakpoint
ALTER TABLE "lesson_edits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lesson_edits" ADD CONSTRAINT "lesson_edits_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "public"."saved_lessons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_edits" ADD CONSTRAINT "lesson_edits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_lesson_edits_lesson" ON "lesson_edits" USING btree ("lesson_id","created_at");--> statement-breakpoint
CREATE POLICY "Users read own lesson_edits" ON "lesson_edits" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));
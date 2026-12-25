CREATE TABLE "assessment_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"script_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"page" integer,
	"question" text,
	"excerpt" text,
	"reason" text NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_flags_kind_check" CHECK ("assessment_flags"."kind" IN ('unclear_handwriting', 'unclear_symbol', 'diagram', 'code_indentation', 'uncertain_criterion', 'scheme_interpretation', 'alternative_method', 'carried_forward_error', 'photo_quality', 'reading_disagreement', 'page_order', 'total_mismatch', 'allocation_mismatch', 'low_confidence')),
	CONSTRAINT "assessment_flags_source_check" CHECK ("assessment_flags"."source" IN ('reading', 'page_order', 'photo', 'marking'))
);
--> statement-breakpoint
ALTER TABLE "assessment_flags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_human_marks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"script_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"examiner" text,
	"total" numeric(8, 2) NOT NULL,
	"per_question" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_human_marks_script_uq" UNIQUE("script_id")
);
--> statement-breakpoint
ALTER TABLE "assessment_human_marks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_page_images" (
	"page_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"mime_type" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assessment_page_images" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"script_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"question_id" text NOT NULL,
	"old_awarded" numeric(8, 2) NOT NULL,
	"new_awarded" numeric(8, 2) NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_reviews_reason_check" CHECK (char_length(trim("assessment_reviews"."reason")) > 0)
);
--> statement-breakpoint
ALTER TABLE "assessment_reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_script_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"script_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"upload_position" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"mime_type" text NOT NULL,
	"ocr_text" text,
	"second_reading" text,
	"confirmed_text" text,
	"unreadable_reason" text,
	"read_error" jsonb,
	"source_page" integer,
	"width" integer,
	"height" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_script_pages_position_uq" UNIQUE("script_id","position"),
	CONSTRAINT "assessment_script_pages_status_check" CHECK ("assessment_script_pages"."status" IN ('pending', 'read', 'unreadable')),
	CONSTRAINT "assessment_script_pages_read_has_text_check" CHECK ("assessment_script_pages"."status" <> 'read' OR "assessment_script_pages"."ocr_text" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "assessment_script_pages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_script_transitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"script_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"from_state" text NOT NULL,
	"to_state" text NOT NULL,
	"event" text NOT NULL,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_script_transitions_states_check" CHECK ("assessment_script_transitions"."from_state" IN ('uploaded', 'ocr_pending', 'ocr_failed', 'ocr_done', 'teacher_checked', 'marking', 'marked', 'reviewed', 'released') AND "assessment_script_transitions"."to_state" IN ('uploaded', 'ocr_pending', 'ocr_failed', 'ocr_done', 'teacher_checked', 'marking', 'marked', 'reviewed', 'released'))
);
--> statement-breakpoint
ALTER TABLE "assessment_script_transitions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assessment_scripts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"folder_id" uuid,
	"title" text NOT NULL,
	"student_name" text,
	"subject" text NOT NULL,
	"class_level" text NOT NULL,
	"curriculum" text,
	"assessment_type" text,
	"subject_profile" text,
	"marking_style" text DEFAULT 'standard' NOT NULL,
	"language" text DEFAULT 'English' NOT NULL,
	"question_paper" text,
	"marking_scheme" text,
	"scheme_allocations" jsonb,
	"state" text DEFAULT 'uploaded' NOT NULL,
	"marking" jsonb,
	"marking_error" jsonb,
	"total" numeric(8, 2),
	"max_total" numeric(8, 2),
	"confidence" integer,
	"manual_review_recommended" boolean DEFAULT false NOT NULL,
	"page_order_confirmed_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_scripts_state_check" CHECK ("assessment_scripts"."state" IN ('uploaded', 'ocr_pending', 'ocr_failed', 'ocr_done', 'teacher_checked', 'marking', 'marked', 'reviewed', 'released')),
	CONSTRAINT "assessment_scripts_marking_style_check" CHECK ("assessment_scripts"."marking_style" IN ('strict', 'standard', 'lenient')),
	CONSTRAINT "assessment_scripts_released_reviewed_check" CHECK ("assessment_scripts"."released_at" IS NULL OR "assessment_scripts"."reviewed_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "assessment_scripts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assessment_flags" ADD CONSTRAINT "assessment_flags_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "public"."assessment_scripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_flags" ADD CONSTRAINT "assessment_flags_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_human_marks" ADD CONSTRAINT "assessment_human_marks_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "public"."assessment_scripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_human_marks" ADD CONSTRAINT "assessment_human_marks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_page_images" ADD CONSTRAINT "assessment_page_images_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "public"."assessment_script_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_page_images" ADD CONSTRAINT "assessment_page_images_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_reviews" ADD CONSTRAINT "assessment_reviews_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "public"."assessment_scripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_reviews" ADD CONSTRAINT "assessment_reviews_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_script_pages" ADD CONSTRAINT "assessment_script_pages_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "public"."assessment_scripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_script_pages" ADD CONSTRAINT "assessment_script_pages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_script_transitions" ADD CONSTRAINT "assessment_script_transitions_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "public"."assessment_scripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_script_transitions" ADD CONSTRAINT "assessment_script_transitions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_scripts" ADD CONSTRAINT "assessment_scripts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_scripts" ADD CONSTRAINT "assessment_scripts_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "public"."assessment_folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_assessment_flags_script" ON "assessment_flags" USING btree ("script_id");--> statement-breakpoint
CREATE INDEX "idx_assessment_reviews_script" ON "assessment_reviews" USING btree ("script_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_assessment_script_transitions_script" ON "assessment_script_transitions" USING btree ("script_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_assessment_scripts_user" ON "assessment_scripts" USING btree ("user_id","created_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE POLICY "Users read own assessment_flags" ON "assessment_flags" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));--> statement-breakpoint
CREATE POLICY "Users read own assessment_human_marks" ON "assessment_human_marks" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));--> statement-breakpoint
CREATE POLICY "Users read own assessment_page_images" ON "assessment_page_images" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));--> statement-breakpoint
CREATE POLICY "Users read own assessment_reviews" ON "assessment_reviews" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));--> statement-breakpoint
CREATE POLICY "Users read own assessment_script_pages" ON "assessment_script_pages" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));--> statement-breakpoint
CREATE POLICY "Users read own assessment_script_transitions" ON "assessment_script_transitions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));--> statement-breakpoint
CREATE POLICY "Users read own assessment_scripts" ON "assessment_scripts" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));
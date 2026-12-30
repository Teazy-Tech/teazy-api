CREATE TABLE "curricula" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"country" text NOT NULL,
	"flag" text NOT NULL,
	"terminology" jsonb NOT NULL,
	"class_levels" text[] NOT NULL,
	"subjects" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "curricula" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "curricula readable by all" ON "curricula" AS PERMISSIVE FOR SELECT TO public USING (true);--> statement-breakpoint
CREATE POLICY "Service role manages curricula" ON "curricula" AS PERMISSIVE FOR ALL TO "service_role" USING (true) WITH CHECK (true);--> statement-breakpoint
-- API-06 seed. Canonical data from teazy-legacy `src/lib/curricula.ts`, with
-- the LessonForm class options folded in and normalised to one class list per
-- curriculum ("SSS 2" → "SS 2", "Kindergarten"/"Nursery"/"PP1-PP2" kept).
INSERT INTO "curricula" ("id", "name", "country", "flag", "terminology", "class_levels", "subjects")
VALUES
	(
		'nigeria-nerdc',
		'Nigeria (NERDC)',
		'Nigeria',
		'🇳🇬',
		'{"exam":"Examination","class":"Class"}'::jsonb,
		ARRAY['Nursery', 'Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6', 'JSS 1', 'JSS 2', 'JSS 3', 'SS 1', 'SS 2', 'SS 3'],
		ARRAY['English Studies', 'Mathematics', 'Further Mathematics', 'Basic Science', 'Basic Technology', 'Computer Studies', 'Social Studies', 'Civic Education', 'Agricultural Science', 'Business Studies', 'Biology', 'Chemistry', 'Physics', 'Government', 'Economics', 'Geography', 'Literature in English', 'Financial Accounting', 'Christian Religious Studies', 'Islamic Religious Studies', 'French', 'Hausa', 'Igbo', 'Yoruba', 'Home Economics', 'History', 'Physical & Health Education (PHE)']
	),
	(
		'waec',
		'WAEC',
		'Nigeria / West Africa',
		'🇳🇬',
		'{"exam":"Examination","class":"Class"}'::jsonb,
		ARRAY['SS 3'],
		ARRAY['English Studies', 'Mathematics', 'Further Mathematics', 'Biology', 'Chemistry', 'Physics', 'Literature in English', 'Government', 'Economics', 'Geography', 'History', 'Agricultural Science', 'Financial Accounting', 'Christian Religious Studies', 'Islamic Religious Studies', 'French', 'Hausa', 'Igbo', 'Yoruba', 'Computer Studies', 'Civic Education']
	),
	(
		'neco',
		'NECO',
		'Nigeria',
		'🇳🇬',
		'{"exam":"Examination","class":"Class"}'::jsonb,
		ARRAY['SS 3'],
		ARRAY['English Studies', 'Mathematics', 'Further Mathematics', 'Biology', 'Chemistry', 'Physics', 'Literature in English', 'Government', 'Economics', 'Geography', 'History', 'Agricultural Science', 'Financial Accounting', 'Christian Religious Studies', 'Islamic Religious Studies', 'French', 'Hausa', 'Igbo', 'Yoruba', 'Computer Studies', 'Civic Education']
	),
	(
		'kenya-cbc',
		'Kenya CBC',
		'Kenya',
		'🇰🇪',
		'{"exam":"Assessment","class":"Grade"}'::jsonb,
		ARRAY['PP1', 'PP2', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'],
		ARRAY['English', 'Kiswahili', 'Mathematics', 'Integrated Science', 'Social Studies', 'Agriculture', 'Creative Arts', 'Pre-Technical Studies', 'Religious Education', 'Health Education', 'Computer Science', 'French']
	),
	(
		'ghana',
		'Ghana Curriculum',
		'Ghana',
		'🇬🇭',
		'{"exam":"Examination","class":"Class"}'::jsonb,
		ARRAY['Kindergarten', 'Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6', 'JHS 1', 'JHS 2', 'JHS 3', 'SHS 1', 'SHS 2', 'SHS 3'],
		ARRAY['English Language', 'Mathematics', 'Science', 'Computing', 'Creative Arts & Design', 'Career Technology', 'French', 'Religious & Moral Education', 'Social Studies', 'Ghanaian Language']
	)
ON CONFLICT ("id") DO UPDATE SET
	"name" = EXCLUDED."name",
	"country" = EXCLUDED."country",
	"flag" = EXCLUDED."flag",
	"terminology" = EXCLUDED."terminology",
	"class_levels" = EXCLUDED."class_levels",
	"subjects" = EXCLUDED."subjects",
	"updated_at" = now();
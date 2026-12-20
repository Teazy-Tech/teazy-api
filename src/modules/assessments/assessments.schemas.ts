import { z } from "zod";
import { ErrorEnvelopeSchema, errorResponses, registry } from "../../openapi/registry.js";
import { FLAG_KINDS, FLAG_SOURCES } from "./assessments.flags.js";
import { SCRIPT_STATES } from "./assessments.state.js";

/**
 * AI-14 contract: single-script marking, as in the 16 Dec 2026 marker spec.
 * Pages are uploaded one per request so one bad page can be retried or
 * removed; the teacher confirms text and page order before marking; marks
 * are checked on the server; every mark change is logged; release needs a
 * teacher review. Controllers return 501 until the service lands.
 */

/** Same list as `SUBJECT_PROFILE_IDS` in `ai/assess.ts`; the service test keeps them in step. */
export const SUBJECT_PROFILES = [
  "math",
  "sciences",
  "english",
  "literature",
  "geography",
  "history",
  "languages",
  "religious",
  "general",
] as const;

const text = (max: number) => z.string().trim().min(1).max(max);
const mark = z.number().min(0).max(1000).multipleOf(0.5);

export const ScriptStateSchema = registry.register("AssessmentState", z.enum(SCRIPT_STATES));

export const AssessmentFlagSchema = registry.register(
  "AssessmentFlag",
  z.object({
    id: z.uuid(),
    kind: z.enum(FLAG_KINDS),
    source: z.enum(FLAG_SOURCES),
    page: z.int().min(1).nullable().describe("Page position, or null for the whole script."),
    question: z.string().nullable().describe('As on the script, e.g. "2b", or null.'),
    excerpt: z.string().nullable(),
    reason: z.string().describe("Why the teacher should check it, in plain words."),
  }),
);

export const AssessmentPageSchema = registry.register(
  "AssessmentPage",
  z.object({
    id: z.uuid(),
    position: z.int().min(1).describe("Current order, from 1."),
    uploadPosition: z.int().min(1).describe("Order the page was uploaded in; never changes."),
    status: z
      .enum(["pending", "read", "unreadable"])
      .describe("An unreadable page can be retried with a new photo or removed."),
    mimeType: z.string(),
    text: z
      .string()
      .nullable()
      .describe("The teacher-confirmed text if any, else the first reading; null until read."),
    unreadableReason: z.enum(["EMPTY_FILE", "UNRECOGNISED_CONTENT", "NO_READABLE_TEXT"]).nullable(),
    width: z.int().nullable(),
    height: z.int().nullable(),
  }),
);

export const MarkedQuestionSchema = registry.register(
  "AssessmentQuestionMark",
  z.object({
    questionId: z.string().describe('Normalised id, e.g. "1a".'),
    number: z.string().describe("As the marker wrote it."),
    awarded: z.number(),
    max: z.number(),
    studentAnswer: z.string().nullable(),
    feedback: z.string().nullable(),
  }),
);

export const AssessmentMarkingSchema = registry.register(
  "AssessmentMarking",
  z.object({
    total: z.number().describe("Recomputed on the server from the question marks."),
    maxTotal: z.number(),
    percentage: z.number(),
    grade: z.string(),
    confidence: z.int().min(0).max(100),
    manualReviewRecommended: z.boolean(),
    summary: z.string(),
    perQuestion: z.array(MarkedQuestionSchema),
    strengths: z.array(z.string()),
    improvements: z.array(z.string()),
    teacherComment: z.string(),
  }),
);

export const MarkReviewSchema = registry.register(
  "AssessmentMarkReview",
  z.object({
    questionId: z.string(),
    reviewerId: z.uuid(),
    changedAt: z.iso.datetime(),
    oldAwarded: z.number(),
    newAwarded: z.number(),
    reason: z.string(),
  }),
);

export const HumanMarksBodySchema = registry.register(
  "AssessmentHumanMarksBody",
  z.object({
    examiner: text(200).optional().describe("Who marked it, e.g. a name or role."),
    total: mark,
    perQuestion: z
      .array(z.object({ questionId: text(50), awarded: mark }))
      .min(1)
      .max(200),
  }),
);

export const AgreementSchema = registry.register(
  "AssessmentAgreement",
  z.object({
    questions: z.array(
      z.object({
        questionId: z.string(),
        ai: z.number().nullable(),
        human: z.number().nullable(),
        max: z.number().nullable(),
        difference: z.number().nullable().describe("AI minus human."),
      }),
    ),
    aiTotal: z.number(),
    humanTotal: z.number(),
    totalDifference: z.number(),
    exactQuestions: z.int(),
    comparedQuestions: z.int(),
  }),
);

export const AssessmentSchema = registry.register(
  "Assessment",
  z.object({
    id: z.uuid(),
    title: z.string(),
    studentName: z.string().nullable(),
    subject: z.string(),
    classLevel: z.string(),
    curriculum: z.string().nullable(),
    assessmentType: z.string().nullable(),
    markingStyle: z.enum(["strict", "standard", "lenient"]),
    language: z.string(),
    state: ScriptStateSchema,
    pages: z.array(AssessmentPageSchema),
    pageOrder: z
      .object({
        inOrder: z.boolean(),
        suggestedOrder: z
          .array(z.uuid())
          .nullable()
          .describe("Page ids in the suggested order, when one can be suggested."),
      })
      .nullable()
      .describe("The page-order check, once every page is read."),
    flags: z.array(AssessmentFlagSchema),
    marking: AssessmentMarkingSchema.nullable(),
    reviews: z.array(MarkReviewSchema).describe("Every mark change, oldest first."),
    humanMarks: z
      .object({ examiner: z.string().nullable(), agreement: AgreementSchema })
      .nullable(),
    reviewedAt: z.iso.datetime().nullable(),
    releasedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
);

export const AssessmentSummarySchema = registry.register(
  "AssessmentSummary",
  AssessmentSchema.pick({
    id: true,
    title: true,
    studentName: true,
    subject: true,
    classLevel: true,
    state: true,
    createdAt: true,
    updatedAt: true,
  }).extend({
    total: z.number().nullable(),
    maxTotal: z.number().nullable(),
    flagCount: z.int(),
  }),
);

export const CreateAssessmentBodySchema = registry.register(
  "CreateAssessmentBody",
  z.object({
    subject: text(100),
    classLevel: text(50),
    curriculum: text(100).optional(),
    subjectProfile: z
      .enum(SUBJECT_PROFILES)
      .optional()
      .describe("Which subject guidance the marker gets. Defaults to general."),
    assessmentType: text(100).optional(),
    markingStyle: z.enum(["strict", "standard", "lenient"]).default("standard"),
    language: text(50).default("English"),
    studentName: text(200).optional(),
    title: text(200).optional().describe('Defaults to "<subject> script".'),
    folderId: z.uuid().optional(),
    questionPaper: text(50_000).optional(),
    markingScheme: text(50_000).optional().describe("Authoritative when given."),
    schemeAllocations: z
      .record(z.string().trim().min(1).max(50), z.number().positive().max(1000))
      .optional()
      .describe('Question id → maximum mark, e.g. {"1a": 4}. Overrides the marker\'s maximums.'),
  }),
);

export const PageUploadBodySchema = registry.register(
  "AssessmentPageUploadBody",
  z.object({
    file: z.string().openapi({
      type: "string",
      format: "binary",
      description: "One script page: JPEG, PNG, WebP, HEIC/HEIF or a one-page PDF, up to 10 MB.",
    }),
  }),
);

export const ConfirmBodySchema = registry.register(
  "ConfirmAssessmentBody",
  z.object({
    pageOrder: z
      .array(z.uuid())
      .min(1)
      .describe("Every page id, in the order to mark them. Send the suggested order to apply it."),
    corrections: z
      .array(z.object({ pageId: z.uuid(), text: text(50_000) }))
      .max(50)
      .optional()
      .describe("Teacher-corrected text for pages the reading got wrong."),
  }),
);

export const UpdateMarksBodySchema = registry.register(
  "UpdateAssessmentMarksBody",
  z.object({
    changes: z
      .array(z.object({ questionId: text(50), awarded: mark, reason: text(1000) }))
      .min(1)
      .max(200),
  }),
);

export const AssessmentIdParamsSchema = z.object({ id: z.uuid() });
export const AssessmentPageParamsSchema = z.object({ id: z.uuid(), pageId: z.uuid() });

export const AssessmentResponseSchema = registry.register(
  "AssessmentResponse",
  z.object({ data: AssessmentSchema }),
);
export const AssessmentListResponseSchema = registry.register(
  "AssessmentListResponse",
  z.object({ data: z.array(AssessmentSummarySchema) }),
);
export const AssessmentPageResponseSchema = registry.register(
  "AssessmentPageResponse",
  z.object({ data: AssessmentPageSchema }),
);

const errorContent = { "application/json": { schema: ErrorEnvelopeSchema } };
const json = (schema: z.ZodType) => ({ "application/json": { schema } });
const idParams = { params: AssessmentIdParamsSchema };
const pageParams = { params: AssessmentPageParamsSchema };
const notFound = {
  description: "No assessment with this id belongs to you.",
  content: errorContent,
};
const conflict = (when: string) => ({
  description: `CONFLICT: ${when}`,
  content: errorContent,
});
const bad = { description: "Validation failed.", content: errorContent };
const assessment = (description: string) => ({
  description,
  content: json(AssessmentResponseSchema),
});
const secured = { tags: ["assessments"], security: [{ bearerAuth: [] }] };

registry.registerPath({
  ...secured,
  method: "post",
  path: "/assessments",
  operationId: "createAssessment",
  summary: "Start marking one student's script: subject, class, question paper and scheme.",
  request: { body: { required: true, content: json(CreateAssessmentBodySchema) } },
  responses: {
    201: assessment("The new script, in state uploaded with no pages."),
    400: bad,
    401: errorResponses[401],
  },
});

registry.registerPath({
  ...secured,
  method: "get",
  path: "/assessments",
  operationId: "listAssessments",
  summary: "List your scripts, newest first.",
  responses: {
    200: { description: "Your scripts.", content: json(AssessmentListResponseSchema) },
    401: errorResponses[401],
  },
});

registry.registerPath({
  ...secured,
  method: "get",
  path: "/assessments/{id}",
  operationId: "getAssessment",
  summary: "Get one script with its pages, flags, marks, mark changes and examiner comparison.",
  request: idParams,
  responses: { 200: assessment("The script."), 400: bad, 401: errorResponses[401], 404: notFound },
});

registry.registerPath({
  ...secured,
  method: "delete",
  path: "/assessments/{id}",
  operationId: "deleteAssessment",
  summary: "Delete a script and everything recorded about it.",
  request: idParams,
  responses: {
    204: { description: "Deleted." },
    400: bad,
    401: errorResponses[401],
    404: notFound,
  },
});

registry.registerPath({
  ...secured,
  method: "post",
  path: "/assessments/{id}/pages",
  operationId: "addAssessmentPage",
  summary: "Upload the next page. It is read twice; an unreadable page is kept as unreadable.",
  request: {
    ...idParams,
    body: { required: true, content: { "multipart/form-data": { schema: PageUploadBodySchema } } },
  },
  responses: {
    201: {
      description: "The page, read or unreadable. New flags appear on the script.",
      content: json(AssessmentPageResponseSchema),
    },
    400: {
      description: "No file, over 10 MB, or a type that is not allowed.",
      content: errorContent,
    },
    401: errorResponses[401],
    404: notFound,
    409: conflict("pages can only be added before the teacher confirms the script."),
    503: { description: "PROVIDER_UNAVAILABLE: every OCR model failed.", content: errorContent },
  },
});

registry.registerPath({
  ...secured,
  method: "put",
  path: "/assessments/{id}/pages/{pageId}",
  operationId: "replaceAssessmentPage",
  summary: "Retry one page with a new photo. The other pages are kept.",
  request: {
    ...pageParams,
    body: { required: true, content: { "multipart/form-data": { schema: PageUploadBodySchema } } },
  },
  responses: {
    200: {
      description: "The page after the new reading.",
      content: json(AssessmentPageResponseSchema),
    },
    400: {
      description: "No file, over 10 MB, or a type that is not allowed.",
      content: errorContent,
    },
    401: errorResponses[401],
    404: { description: "No such page on your script.", content: errorContent },
    409: conflict("pages can only be replaced before the teacher confirms the script."),
    503: { description: "PROVIDER_UNAVAILABLE: every OCR model failed.", content: errorContent },
  },
});

registry.registerPath({
  ...secured,
  method: "delete",
  path: "/assessments/{id}/pages/{pageId}",
  operationId: "removeAssessmentPage",
  summary: "Remove one page. Later pages move up.",
  request: pageParams,
  responses: {
    204: { description: "Removed." },
    400: bad,
    401: errorResponses[401],
    404: { description: "No such page on your script.", content: errorContent },
    409: conflict("pages can only be removed before the teacher confirms the script."),
  },
});

registry.registerPath({
  ...secured,
  method: "post",
  path: "/assessments/{id}/confirm",
  operationId: "confirmAssessment",
  summary: "Teacher confirms the page order and any corrected text, so marking can start.",
  request: { ...idParams, body: { required: true, content: json(ConfirmBodySchema) } },
  responses: {
    200: assessment("The script, now teacher_checked."),
    400: bad,
    401: errorResponses[401],
    404: notFound,
    409: conflict("every page must be read, and pageOrder must list each page once."),
  },
});

registry.registerPath({
  ...secured,
  method: "post",
  path: "/assessments/{id}/mark",
  operationId: "markAssessment",
  summary: "Mark the confirmed script. Marks are checked and flagged before the teacher sees them.",
  request: idParams,
  responses: {
    200: assessment("The script, now marked, with provisional marks and flags."),
    401: errorResponses[401],
    404: notFound,
    409: conflict("only a teacher_checked script can be marked."),
    429: { description: "QUOTA_EXCEEDED: no assessments left this month.", content: errorContent },
    503: {
      description:
        "PROVIDER_UNAVAILABLE: no model could mark it, or its reply never matched the schema. A failed marking uses no quota and the script goes back to teacher_checked.",
      content: errorContent,
    },
  },
});

registry.registerPath({
  ...secured,
  method: "patch",
  path: "/assessments/{id}/marks",
  operationId: "updateAssessmentMarks",
  summary: "Change marks. Each change needs a reason and is logged with who, when, old and new.",
  request: { ...idParams, body: { required: true, content: json(UpdateMarksBodySchema) } },
  responses: {
    200: assessment("The script with the new marks and total."),
    400: {
      description: "Unknown question, mark out of range or no reason.",
      content: errorContent,
    },
    401: errorResponses[401],
    404: notFound,
    409: conflict("marks can be changed only when marked or reviewed, never after release."),
  },
});

registry.registerPath({
  ...secured,
  method: "post",
  path: "/assessments/{id}/approve",
  operationId: "approveAssessment",
  summary: "Teacher approves the marks, edited or not.",
  request: idParams,
  responses: {
    200: assessment("The script, now reviewed."),
    401: errorResponses[401],
    404: notFound,
    409: conflict("only a marked script can be approved."),
  },
});

registry.registerPath({
  ...secured,
  method: "post",
  path: "/assessments/{id}/release",
  operationId: "releaseAssessment",
  summary: "Release the reviewed marks. Never possible without a teacher review.",
  request: idParams,
  responses: {
    200: assessment("The script, now released."),
    401: errorResponses[401],
    404: notFound,
    409: conflict("only a reviewed script can be released."),
  },
});

registry.registerPath({
  ...secured,
  method: "put",
  path: "/assessments/{id}/human-marks",
  operationId: "setAssessmentHumanMarks",
  summary: "Save an examiner's reference marks and compare them with the AI's.",
  request: { ...idParams, body: { required: true, content: json(HumanMarksBodySchema) } },
  responses: {
    200: assessment("The script with the examiner comparison."),
    400: bad,
    401: errorResponses[401],
    404: notFound,
    409: conflict("the script must be marked first."),
  },
});

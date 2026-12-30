import { z } from "zod";
import { ErrorEnvelopeSchema, errorResponses, registry } from "../../openapi/registry.js";

const text = (max: number) => z.string().trim().min(1).max(max);

export const MULTIPLE_CHOICE_MARKS = 1;
export const SHORT_ANSWER_MARKS = 2;
export const MAX_MULTIPLE_CHOICE_QUESTIONS = 30;
export const MAX_SHORT_ANSWER_QUESTIONS = 15;

export const QuizContentSchema = registry.register(
  "QuizContent",
  z.object({
    multipleChoice: z
      .array(
        z.object({
          question: text(1000),
          options: z.object({ A: text(500), B: text(500), C: text(500), D: text(500) }),
          answer: z.enum(["A", "B", "C", "D"]),
        }),
      )
      .min(1)
      .max(MAX_MULTIPLE_CHOICE_QUESTIONS),
    shortAnswer: z
      .array(z.object({ question: text(1000), answer: text(2000) }))
      .max(MAX_SHORT_ANSWER_QUESTIONS),
  }),
);
export type QuizContent = z.infer<typeof QuizContentSchema>;

export const MarkingGuideSchema = registry.register(
  "QuizMarkingGuide",
  z
    .object({
      totalMarks: z.number().int(),
      multipleChoice: z.array(
        z.object({
          number: z.number().int(),
          answer: z.enum(["A", "B", "C", "D"]),
          marks: z.number().int(),
        }),
      ),
      shortAnswer: z.array(
        z.object({ number: z.number().int(), modelAnswer: z.string(), marks: z.number().int() }),
      ),
    })
    .describe(
      `Answer key built from the quiz: ${MULTIPLE_CHOICE_MARKS} mark per multiple-choice question, ${SHORT_ANSWER_MARKS} per short answer. Short answers are numbered after the multiple-choice ones.`,
    ),
);
export type MarkingGuide = z.infer<typeof MarkingGuideSchema>;

export const CreateQuizBodySchema = registry.register(
  "CreateQuizBody",
  z.object({
    lessonContent: text(100_000).describe(
      "The lesson text. Only the first 4,000 characters are used.",
    ),
    subject: text(100),
    classLevel: text(50),
    curriculum: text(100).optional(),
    topic: text(300).optional(),
    language: text(50).default("English"),
    title: text(200).optional().describe('Defaults to "<subject> quiz" or "<topic> quiz".'),
    multipleChoiceCount: z
      .number()
      .int()
      .min(1)
      .max(MAX_MULTIPLE_CHOICE_QUESTIONS)
      .default(8)
      .describe("How many multiple-choice questions to generate. Defaults to 8."),
    shortAnswerCount: z
      .number()
      .int()
      .min(0)
      .max(MAX_SHORT_ANSWER_QUESTIONS)
      .default(2)
      .describe("How many short-answer questions to generate. Defaults to 2."),
  }),
);

export const QuizSchema = registry.register(
  "Quiz",
  z.object({
    id: z.uuid(),
    title: z.string(),
    curriculum: z.string().nullable(),
    subject: z.string().nullable(),
    classLevel: z.string().nullable(),
    topic: z.string().nullable(),
    language: z.string().nullable(),
    quiz: QuizContentSchema,
    markingGuide: MarkingGuideSchema,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
);

export const QuizResponseSchema = registry.register("QuizResponse", z.object({ data: QuizSchema }));
export const QuizListResponseSchema = registry.register(
  "QuizListResponse",
  z.object({ data: z.array(QuizSchema) }),
);

export const UpdateQuizBodySchema = registry.register(
  "UpdateQuizBody",
  z
    .object({ title: text(200).optional(), quiz: QuizContentSchema.optional() })
    .refine((body) => body.title !== undefined || body.quiz !== undefined, {
      message: "Send a title or a quiz.",
    }),
);

export const QuizIdParamsSchema = z.object({ id: z.uuid() });

const errorContent = { "application/json": { schema: ErrorEnvelopeSchema } };
const idParams = { params: QuizIdParamsSchema };
const notFound = { description: "No quiz with this id belongs to you.", content: errorContent };
const json = (schema: z.ZodType) => ({ "application/json": { schema } });

registry.registerPath({
  method: "post",
  path: "/quizzes",
  operationId: "createQuiz",
  tags: ["quizzes"],
  summary: "Generate a quiz (multiple choice and short answer) from a lesson and save it.",
  security: [{ bearerAuth: [] }],
  request: { body: { required: true, content: json(CreateQuizBodySchema) } },
  responses: {
    201: {
      description: "The saved quiz with its marking guide.",
      content: json(QuizResponseSchema),
    },
    400: { description: "Validation failed.", content: errorContent },
    401: errorResponses[401],
    429: { description: "QUOTA_EXCEEDED: no quizzes left this month.", content: errorContent },
    502: {
      description: "INVALID_OUTPUT: the model's quiz did not match the schema.",
      content: errorContent,
    },
    503: {
      description: "PROVIDER_UNAVAILABLE. A failed generation uses no quota.",
      content: errorContent,
    },
  },
});

registry.registerPath({
  method: "get",
  path: "/quizzes",
  operationId: "listQuizzes",
  tags: ["quizzes"],
  summary: "List your saved quizzes, newest first.",
  security: [{ bearerAuth: [] }],
  responses: {
    200: { description: "Your quizzes.", content: json(QuizListResponseSchema) },
    401: errorResponses[401],
  },
});

registry.registerPath({
  method: "get",
  path: "/quizzes/{id}",
  operationId: "getQuiz",
  tags: ["quizzes"],
  summary: "Get one of your saved quizzes.",
  security: [{ bearerAuth: [] }],
  request: idParams,
  responses: {
    200: { description: "The quiz.", content: json(QuizResponseSchema) },
    400: { description: "Invalid id.", content: errorContent },
    401: errorResponses[401],
    404: notFound,
  },
});

registry.registerPath({
  method: "patch",
  path: "/quizzes/{id}",
  operationId: "updateQuiz",
  tags: ["quizzes"],
  summary: "Rename a quiz or save the teacher's edited questions.",
  security: [{ bearerAuth: [] }],
  request: { ...idParams, body: { required: true, content: json(UpdateQuizBodySchema) } },
  responses: {
    200: { description: "The updated quiz.", content: json(QuizResponseSchema) },
    400: { description: "Validation failed.", content: errorContent },
    401: errorResponses[401],
    404: notFound,
  },
});

registry.registerPath({
  method: "delete",
  path: "/quizzes/{id}",
  operationId: "deleteQuiz",
  tags: ["quizzes"],
  summary: "Delete one of your saved quizzes.",
  security: [{ bearerAuth: [] }],
  request: idParams,
  responses: {
    204: { description: "Deleted." },
    400: { description: "Invalid id.", content: errorContent },
    401: errorResponses[401],
    404: notFound,
  },
});

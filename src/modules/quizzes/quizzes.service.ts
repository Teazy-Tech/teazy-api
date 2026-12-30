import { getEnv } from "../../config/env.js";
import { AppError } from "../../core/errors.js";
import { createAiGateway, type AiGateway } from "../../ai/gateway.js";
import { createProviders } from "../../ai/providers/index.js";
import {
  buildQuizRequest,
  DEFAULT_MULTIPLE_CHOICE_COUNT,
  DEFAULT_SHORT_ANSWER_COUNT,
  QUIZ_PROMPT_VERSION,
} from "../../ai/quiz.js";
import { toGenerationError, unlimitedQuota, type GenerationQuota } from "../lessons/index.js";
import type { QuizRow, QuizzesRepository } from "./quizzes.repository.js";
import {
  MULTIPLE_CHOICE_MARKS,
  QuizContentSchema,
  SHORT_ANSWER_MARKS,
  type MarkingGuide,
  type QuizContent,
} from "./quizzes.schemas.js";

export interface Quiz {
  id: string;
  title: string;
  curriculum: string | null;
  subject: string | null;
  classLevel: string | null;
  topic: string | null;
  language: string | null;
  quiz: QuizContent;
  markingGuide: MarkingGuide;
  createdAt: string;
  updatedAt: string;
}

export interface CreateQuizInput {
  lessonContent: string;
  subject: string;
  classLevel: string;
  curriculum?: string;
  topic?: string;
  language: string;
  title?: string;
  /** Defaults to 8 when omitted. */
  multipleChoiceCount?: number;
  /** Defaults to 2 when omitted. */
  shortAnswerCount?: number;
}

export interface UpdateQuizInput {
  title?: string;
  quiz?: QuizContent;
}

export interface QuizzesService {
  generate(userId: string, input: CreateQuizInput, signal?: AbortSignal): Promise<Quiz>;
  list(userId: string): Promise<Quiz[]>;
  get(userId: string, id: string): Promise<Quiz>;
  update(userId: string, id: string, input: UpdateQuizInput): Promise<Quiz>;
  remove(userId: string, id: string): Promise<void>;
}

export interface QuizzesServiceDeps {
  repository: QuizzesRepository;
  gateway: Pick<AiGateway, "generateStructured">;
  quota?: GenerationQuota;
}

const notFound = () => new AppError("NOT_FOUND", { message: "Quiz not found." });

/** Answer key with marks, numbered in the order the questions are shown. */
export function buildMarkingGuide(quiz: QuizContent): MarkingGuide {
  const multipleChoice = quiz.multipleChoice.map((item, index) => ({
    number: index + 1,
    answer: item.answer,
    marks: MULTIPLE_CHOICE_MARKS,
  }));
  const shortAnswer = quiz.shortAnswer.map((item, index) => ({
    number: multipleChoice.length + index + 1,
    modelAnswer: item.answer,
    marks: SHORT_ANSWER_MARKS,
  }));
  return {
    totalMarks:
      multipleChoice.length * MULTIPLE_CHOICE_MARKS + shortAnswer.length * SHORT_ANSWER_MARKS,
    multipleChoice,
    shortAnswer,
  };
}

/**
 * Keeps at most the requested number of each kind. A model that returns fewer
 * is kept as returned: every question is still usable and the teacher can edit.
 */
export function limitQuiz(
  quiz: QuizContent,
  counts: { multipleChoice: number; shortAnswer: number },
): QuizContent {
  return {
    multipleChoice: quiz.multipleChoice.slice(0, counts.multipleChoice),
    shortAnswer: quiz.shortAnswer.slice(0, counts.shortAnswer),
  };
}

function toQuiz(row: QuizRow): Quiz {
  const parsed = QuizContentSchema.safeParse(row.quiz);
  const quiz: QuizContent = parsed.success ? parsed.data : { multipleChoice: [], shortAnswer: [] };
  return {
    id: row.id,
    title: row.title,
    curriculum: row.curriculum,
    subject: row.subject,
    classLevel: row.classLevel,
    topic: row.topic,
    language: row.language,
    quiz,
    markingGuide: buildMarkingGuide(quiz),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toQuizError(cause: unknown): AppError {
  if (cause instanceof Error && "code" in cause && cause.code === "INVALID_OUTPUT") {
    return new AppError("PROVIDER_UNAVAILABLE", {
      message: "The quiz could not be generated. Please try again.",
      cause,
    });
  }
  return toGenerationError(cause);
}

export function createQuizzesService(deps: QuizzesServiceDeps): QuizzesService {
  const { repository, gateway } = deps;
  const quota = deps.quota ?? unlimitedQuota;

  return {
    async generate(userId, input, signal) {
      const reservation = await quota.reserve(userId, "quiz");
      if (reservation === null) {
        throw new AppError("QUOTA_EXCEEDED", {
          message: "You've used all your quizzes this month.",
        });
      }
      try {
        const counts = {
          multipleChoice: input.multipleChoiceCount ?? DEFAULT_MULTIPLE_CHOICE_COUNT,
          shortAnswer: input.shortAnswerCount ?? DEFAULT_SHORT_ANSWER_COUNT,
        };
        const { data: generated } = await gateway.generateStructured(
          "quiz",
          QuizContentSchema,
          buildQuizRequest({
            lessonContent: input.lessonContent,
            language: input.language,
            counts,
          }),
          { promptVersion: QUIZ_PROMPT_VERSION, userId, signal },
        );
        const data = limitQuiz(generated, counts);
        const row = await repository.insert(userId, {
          title: input.title ?? `${input.topic ?? input.subject} quiz`,
          curriculum: input.curriculum ?? null,
          subject: input.subject,
          classLevel: input.classLevel,
          topic: input.topic ?? null,
          language: input.language,
          quiz: data,
        });
        await reservation.commit();
        return toQuiz(row);
      } catch (cause) {
        await reservation.release();
        throw toQuizError(cause);
      }
    },

    async list(userId) {
      return (await repository.list(userId)).map(toQuiz);
    },

    async get(userId, id) {
      const row = await repository.find(userId, id);
      if (row === undefined) throw notFound();
      return toQuiz(row);
    },

    async update(userId, id, input) {
      const row = await repository.update(userId, id, input);
      if (row === undefined) throw notFound();
      return toQuiz(row);
    },

    async remove(userId, id) {
      if (!(await repository.remove(userId, id))) throw notFound();
    },
  };
}

/** Gateway from `config/env.ts`, built on first use so imports need no keys. */
export function createDefaultQuizGateway(): Pick<AiGateway, "generateStructured"> {
  let gateway: AiGateway | undefined;
  return {
    generateStructured: (task, schema, request, options) => {
      gateway ??= createAiGateway({
        providers: createProviders({
          geminiApiKey: getEnv().GEMINI_API_KEY,
          openaiApiKey: getEnv().OPENAI_API_KEY,
        }),
      });
      return gateway.generateStructured(task, schema, request, options);
    },
  };
}

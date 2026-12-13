import { getEnv } from "../../config/env.js";
import { AppError } from "../../core/errors.js";
import { isAiError } from "../../ai/errors.js";
import { createAiGateway, type AiGateway } from "../../ai/gateway.js";
import { createImageGateway, type ImageGateway } from "../../ai/images.js";
import {
  buildLessonImagePromptList,
  buildLessonRequest,
  LESSON_PROMPT_VERSION,
  type LessonPromptInput,
} from "../../ai/lessons.js";
import { createImageProviders } from "../../ai/providers/images.js";
import { createProviders } from "../../ai/providers/index.js";
import { diffLines, diffStats } from "./lessons.diff.js";
import type { LessonEditRecord, LessonRow, LessonsRepository } from "./lessons.repository.js";
import { unlimitedQuota, type GenerationQuota } from "./lessons.types.js";

export interface Lesson {
  id: string;
  title: string;
  curriculum: string | null;
  subject: string | null;
  classLevel: string | null;
  topic: string | null;
  language: string | null;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLessonInput extends LessonPromptInput {
  title?: string;
}

export interface UpdateLessonInput {
  title?: string;
  content?: string;
}

export interface GenerateLessonOptions {
  /** Each piece of lesson text, in order, as the model writes it. */
  onText: (delta: string) => void;
  signal?: AbortSignal;
}

export interface LessonsService {
  generate(
    userId: string,
    input: CreateLessonInput,
    options: GenerateLessonOptions,
  ): Promise<Lesson>;
  get(userId: string, id: string): Promise<Lesson>;
  update(userId: string, id: string, input: UpdateLessonInput): Promise<Lesson>;
  remove(userId: string, id: string): Promise<void>;
  images(
    userId: string,
    id: string,
    signal?: AbortSignal,
  ): Promise<{ images: Array<string | null> }>;
}

export interface LessonsServiceDeps {
  repository: LessonsRepository;
  gateway: Pick<AiGateway, "stream">;
  imageGateway: ImageGateway;
  quota?: GenerationQuota;
}

const notFound = () => new AppError("NOT_FOUND", { message: "Lesson not found." });

export function toLesson(row: LessonRow): Lesson {
  return {
    id: row.id,
    title: row.title,
    curriculum: row.curriculum,
    subject: row.subject,
    classLevel: row.classLevel,
    topic: row.topic,
    language: row.language,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Maps a gateway failure to the API error catalogue without its internal message. */
export function toGenerationError(cause: unknown): AppError {
  if (cause instanceof AppError) return cause;
  if (isAiError(cause) && cause.code === "TIMEOUT")
    return new AppError("REQUEST_TIMEOUT", { cause });
  return new AppError("PROVIDER_UNAVAILABLE", { cause });
}

export function createLessonsService(deps: LessonsServiceDeps): LessonsService {
  const { repository, gateway, imageGateway } = deps;
  const quota = deps.quota ?? unlimitedQuota;

  return {
    async generate(userId, input, options) {
      const reservation = await quota.reserve(userId, "lesson");
      if (reservation === null) {
        throw new AppError("QUOTA_EXCEEDED", {
          message: "You've used all your lesson notes this month.",
        });
      }

      try {
        const { task, request } = buildLessonRequest(input);
        const result = await gateway.stream(task, request, {
          promptVersion: LESSON_PROMPT_VERSION,
          userId,
          signal: options.signal,
          onText: options.onText,
        });
        const online = input.environment === "online";
        const row = await repository.insert(userId, {
          title: input.title ?? `${input.subject}: ${input.topic}`,
          curriculum: online ? null : (input.curriculum ?? null),
          subject: input.subject,
          classLevel: online ? (input.ageGroup ?? null) : (input.classLevel ?? null),
          topic: input.topic,
          language: input.language,
          content: result.text,
        });
        await reservation.commit();
        return toLesson(row);
      } catch (cause) {
        await reservation.release();
        throw toGenerationError(cause);
      }
    },

    async get(userId, id) {
      const row = await repository.find(userId, id);
      if (row === undefined) throw notFound();
      return toLesson(row);
    },

    async update(userId, id, input) {
      const current = await repository.find(userId, id);
      if (current === undefined) throw notFound();

      let edit: LessonEditRecord | undefined;
      if (input.content !== undefined && input.content !== current.content) {
        const diff = diffLines(current.content, input.content);
        const stats = diffStats(diff);
        const earlier = await repository.countEdits(userId, id);
        edit = {
          beforeSource: earlier === 0 ? "ai" : "teacher",
          diff,
          insertedLines: stats.inserted,
          deletedLines: stats.deleted,
        };
      }

      const row = await repository.update(userId, id, input, edit);
      if (row === undefined) throw notFound();
      return toLesson(row);
    },

    async remove(userId, id) {
      if (!(await repository.remove(userId, id))) throw notFound();
    },

    async images(userId, id, signal) {
      const row = await repository.find(userId, id);
      if (row === undefined) throw notFound();
      const prompts = buildLessonImagePromptList({
        subject: row.subject ?? "",
        classLevel: row.classLevel ?? "",
        topic: row.topic ?? row.title,
        curriculum: row.curriculum ?? "",
      });
      let images: Array<string | null>;
      try {
        images = await imageGateway.generateImages("lesson-images", prompts, { signal });
      } catch (cause) {
        throw toGenerationError(cause);
      }
      if (images.every((image) => image === null)) {
        throw new AppError("PROVIDER_UNAVAILABLE", {
          message: "No diagram could be made. Please try again.",
        });
      }
      return { images };
    },
  };
}

/** Text and image gateways from `config/env.ts`, built on first use so imports need no keys. */
export function createDefaultLessonGateways(): {
  gateway: Pick<AiGateway, "stream">;
  imageGateway: ImageGateway;
} {
  let text: AiGateway | undefined;
  let images: ImageGateway | undefined;
  const keys = () => ({
    geminiApiKey: getEnv().GEMINI_API_KEY,
    openaiApiKey: getEnv().OPENAI_API_KEY,
  });
  return {
    gateway: {
      stream: (task, request, options) => {
        text ??= createAiGateway({ providers: createProviders(keys()) });
        return text.stream(task, request, options);
      },
    },
    imageGateway: {
      generateImages: (task, prompts, options) => {
        images ??= createImageGateway({ providers: createImageProviders(keys()) });
        return images.generateImages(task, prompts, options);
      },
    },
  };
}

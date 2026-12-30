import type { z } from "zod";
import { getEnv } from "../../config/env.js";
import { AppError } from "../../core/errors.js";
import { createAiGateway, type AiGateway } from "../../ai/gateway.js";
import { createImageGateway, type ImageGateway } from "../../ai/images.js";
import { createImageProviders } from "../../ai/providers/images.js";
import { createProviders } from "../../ai/providers/index.js";
import { normalizeWorksheet } from "../../ai/repairs/worksheet.js";
import {
  buildResourceRequest,
  buildSlideImagePrompt,
  limitWorksheetFormats,
  RESOURCE_PROMPT_VERSION,
} from "../../ai/resources.js";
import {
  toGenerationError,
  unlimitedQuota,
  type GenerationKind,
  type GenerationQuota,
} from "../lessons/index.js";
import type { ResourceRow, ResourcesRepository } from "./resources.repository.js";
import {
  RESOURCE_KINDS,
  RESOURCE_SCHEMAS,
  WorksheetSchema,
  type ResourceContent,
  type ResourceKind,
} from "./resources.schemas.js";

export interface Resource {
  id: string;
  kind: string;
  title: string;
  content: ResourceContent | null;
  metadata: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface CreateResourceInput {
  kind: ResourceKind;
  topic: string;
  subject?: string;
  level?: string;
  details?: string;
  notes?: string;
  audience: "k12" | "higher-ed";
  title?: string;
}

export interface UpdateResourceInput {
  title?: string;
  content?: Record<string, unknown>;
}

export interface ResourceImagesInput {
  prompts: string[];
  topic: string;
  style: "slides" | "worksheet";
}

export interface ResourcesService {
  generate(userId: string, input: CreateResourceInput, signal?: AbortSignal): Promise<Resource>;
  images(
    userId: string,
    input: ResourceImagesInput,
    signal?: AbortSignal,
  ): Promise<{ images: Array<string | null> }>;
  list(userId: string, kind?: ResourceKind): Promise<Resource[]>;
  get(userId: string, id: string): Promise<Resource>;
  update(userId: string, id: string, input: UpdateResourceInput): Promise<Resource>;
  remove(userId: string, id: string): Promise<void>;
}

export interface ResourcesServiceDeps {
  repository: ResourcesRepository;
  gateway: Pick<AiGateway, "generateStructured">;
  imageGateway: ImageGateway;
  quota?: GenerationQuota;
}

/** Rubrics use no monthly allowance, as before. */
const QUOTA_KIND: Record<ResourceKind, GenerationKind | null> = {
  worksheet: "worksheet",
  slides: "slides",
  rubric: null,
};

const notFound = () => new AppError("NOT_FOUND", { message: "Resource not found." });

function isKind(kind: string): kind is ResourceKind {
  return (RESOURCE_KINDS as readonly string[]).includes(kind);
}

function toResource(row: ResourceRow): Resource {
  let content: ResourceContent | null = null;
  if (row.content && isKind(row.kind)) {
    try {
      const parsed = RESOURCE_SCHEMAS[row.kind].safeParse(JSON.parse(row.content));
      content = parsed.success ? parsed.data : null;
    } catch {
      content = null;
    }
  }
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    content,
    metadata: (row.metadata ?? {}) as Record<string, string>,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toResourceError(cause: unknown): AppError {
  if (cause instanceof Error && "code" in cause && cause.code === "INVALID_OUTPUT") {
    return new AppError("PROVIDER_UNAVAILABLE", {
      message: "The resource could not be generated. Please try again.",
      cause,
    });
  }
  return toGenerationError(cause);
}

async function generateContent(
  gateway: ResourcesServiceDeps["gateway"],
  userId: string,
  input: CreateResourceInput,
  signal: AbortSignal | undefined,
): Promise<ResourceContent> {
  const { task, request } = buildResourceRequest(input);
  const options = { promptVersion: RESOURCE_PROMPT_VERSION, userId, signal };
  if (input.kind === "worksheet") {
    const { data } = await gateway.generateStructured(task, WorksheetSchema, request, {
      ...options,
      repair: normalizeWorksheet,
    });
    return limitWorksheetFormats(data, input.details);
  }
  const schema: z.ZodType<ResourceContent> =
    input.kind === "slides" ? RESOURCE_SCHEMAS.slides : RESOURCE_SCHEMAS.rubric;
  const { data } = await gateway.generateStructured(task, schema, request, options);
  return data;
}

export function createResourcesService(deps: ResourcesServiceDeps): ResourcesService {
  const { repository, gateway, imageGateway } = deps;
  const quota = deps.quota ?? unlimitedQuota;

  return {
    async generate(userId, input, signal) {
      const quotaKind = QUOTA_KIND[input.kind];
      const reservation = quotaKind === null ? null : await quota.reserve(userId, quotaKind);
      if (quotaKind !== null && reservation === null) {
        throw new AppError("QUOTA_EXCEEDED", {
          message: `You've used all your ${input.kind === "slides" ? "slide decks" : "worksheets"} this month.`,
        });
      }
      try {
        const content = await generateContent(gateway, userId, input, signal);
        const metadata: Record<string, string> = { topic: input.topic, audience: input.audience };
        if (input.subject) metadata.subject = input.subject;
        if (input.level) metadata.level = input.level;
        const row = await repository.insert(userId, {
          kind: input.kind,
          title: input.title ?? (content.title || input.topic),
          content: JSON.stringify(content),
          metadata,
        });
        await reservation?.commit();
        return toResource(row);
      } catch (cause) {
        await reservation?.release();
        throw toResourceError(cause);
      }
    },

    async images(_userId, input, signal) {
      const prompts = input.prompts.map((prompt) =>
        buildSlideImagePrompt(prompt, input.topic, input.style),
      );
      let images: Array<string | null>;
      try {
        images = await imageGateway.generateImages("slide-images", prompts, { signal });
      } catch (cause) {
        throw toGenerationError(cause);
      }
      if (images.every((image) => image === null)) {
        throw new AppError("PROVIDER_UNAVAILABLE", {
          message: "No picture could be made. Please try again.",
        });
      }
      return { images };
    },

    async list(userId, kind) {
      return (await repository.list(userId, kind)).map(toResource);
    },

    async get(userId, id) {
      const row = await repository.find(userId, id);
      if (row === undefined) throw notFound();
      return toResource(row);
    },

    async update(userId, id, input) {
      const current = await repository.find(userId, id);
      if (current === undefined) throw notFound();

      const patch: { title?: string; content?: string } = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.content !== undefined) {
        if (!isKind(current.kind)) {
          throw new AppError("VALIDATION_FAILED", {
            message: "This resource's content cannot be edited here.",
          });
        }
        const parsed = RESOURCE_SCHEMAS[current.kind].safeParse(input.content);
        if (!parsed.success) {
          throw new AppError("VALIDATION_FAILED", {
            message: `The content does not match a ${current.kind}.`,
          });
        }
        patch.content = JSON.stringify(parsed.data);
      }

      const row = await repository.update(userId, id, patch);
      if (row === undefined) throw notFound();
      return toResource(row);
    },

    async remove(userId, id) {
      if (!(await repository.remove(userId, id))) throw notFound();
    },
  };
}

/** Gateways from `config/env.ts`, built on first use so imports need no keys. */
export function createDefaultResourceGateways(): {
  gateway: Pick<AiGateway, "generateStructured">;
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
      generateStructured: (task, schema, request, options) => {
        text ??= createAiGateway({ providers: createProviders(keys()) });
        return text.generateStructured(task, schema, request, options);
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

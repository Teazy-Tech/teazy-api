import { AiError, toAiError } from "./errors.js";
import type { ModelRef, ProviderName } from "./types.js";

/**
 * Image generation (AI-10 lesson diagrams, AI-12 slide pictures). Images are
 * not text calls, so they have their own provider interface and route table.
 * Like the legacy functions, one failed picture becomes `null` and the rest
 * of the set is still returned.
 */

export type ImageTask = "lesson-images" | "slide-images";

export interface ImageRequest {
  model: string;
  prompt: string;
  /** For example "1536x1024". Providers that size by aspect ratio ignore it. */
  size?: string;
  signal: AbortSignal;
}

export interface GeneratedImage {
  mimeType: string;
  dataBase64: string;
}

export interface ImageProvider {
  readonly name: ProviderName;
  generateImage(request: ImageRequest): Promise<GeneratedImage>;
}

export interface ImageRoute {
  primary: ModelRef;
  fallback: ModelRef;
  size?: string;
  /** Per image, per attempt. */
  timeoutMs: number;
}

export const IMAGE_ROUTES: Record<ImageTask, ImageRoute> = {
  "lesson-images": {
    primary: { provider: "gemini", model: "gemini-2.5-flash-image" },
    fallback: { provider: "openai", model: "gpt-image-2.5-sunburst" },
    timeoutMs: 60_000,
  },
  "slide-images": {
    primary: { provider: "openai", model: "gpt-image-2.5-sunburst" },
    fallback: { provider: "gemini", model: "gemini-2.5-flash-image" },
    size: "1536x1024",
    timeoutMs: 60_000,
  },
};

export interface ImageAttemptEvent {
  task: ImageTask;
  provider: ProviderName;
  model: string;
  role: "primary" | "fallback";
  ok: boolean;
  durationMs: number;
  errorCode?: AiError["code"];
}

export interface ImageGatewayDeps {
  providers: Partial<Record<ProviderName, ImageProvider>>;
  routes?: Record<ImageTask, ImageRoute>;
  onAttempt?: (event: ImageAttemptEvent) => void;
  now?: () => number;
}

export interface ImageGenerateOptions {
  signal?: AbortSignal;
}

export interface ImageGateway {
  /** One data URL per prompt, in order; `null` where both models failed for that prompt. */
  generateImages(
    task: ImageTask,
    prompts: readonly string[],
    options?: ImageGenerateOptions,
  ): Promise<Array<string | null>>;
}

export function toDataUrl(image: GeneratedImage): string {
  return `data:${image.mimeType};base64,${image.dataBase64}`;
}

export function createImageGateway(deps: ImageGatewayDeps): ImageGateway {
  const routes = deps.routes ?? IMAGE_ROUTES;
  const now = deps.now ?? (() => Date.now());

  async function attempt(
    provider: ImageProvider,
    ref: ModelRef,
    route: ImageRoute,
    prompt: string,
    outer: AbortSignal | undefined,
  ): Promise<GeneratedImage> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new AiError("TIMEOUT", `${ref.provider}/${ref.model} timed out`, ref)),
      route.timeoutMs,
    );
    const onOuterAbort = () =>
      controller.abort(new AiError("ABORTED", "request cancelled by caller", ref));
    if (outer?.aborted) onOuterAbort();
    outer?.addEventListener("abort", onOuterAbort, { once: true });
    try {
      return await Promise.race([
        provider.generateImage({
          model: ref.model,
          prompt,
          size: route.size,
          signal: controller.signal,
        }),
        new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener("abort", () => reject(controller.signal.reason), {
            once: true,
          });
        }),
      ]);
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onOuterAbort);
    }
  }

  async function one(
    task: ImageTask,
    prompt: string,
    options: ImageGenerateOptions,
  ): Promise<string | null> {
    const route = routes[task];
    const candidates = [
      { ref: route.primary, role: "primary" as const },
      { ref: route.fallback, role: "fallback" as const },
    ];
    for (const { ref, role } of candidates) {
      const provider = deps.providers[ref.provider];
      const started = now();
      try {
        if (!provider)
          throw new AiError("NOT_CONFIGURED", `${ref.provider} is not configured`, ref);
        const image = await attempt(provider, ref, route, prompt, options.signal);
        deps.onAttempt?.({ task, ...ref, role, ok: true, durationMs: now() - started });
        return toDataUrl(image);
      } catch (err) {
        const error = toAiError(err, ref);
        deps.onAttempt?.({
          task,
          ...ref,
          role,
          ok: false,
          durationMs: now() - started,
          errorCode: error.code,
        });
        if (error.code === "ABORTED") throw error;
      }
    }
    return null;
  }

  return {
    async generateImages(task, prompts, options = {}) {
      return Promise.all(prompts.map((prompt) => one(task, prompt, options)));
    },
  };
}

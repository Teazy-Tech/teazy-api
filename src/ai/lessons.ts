import { buildLessonSystemPrompt } from "./prompts/lesson-classroom/v1.js";
import { buildLessonImagePrompts } from "./prompts/lesson-images/v1.js";
import { buildOnlineSystemPrompt } from "./prompts/lesson-online/v1.js";
import type { AiTask } from "./routes.config.js";
import type { GenerateRequest } from "./types.js";

/** Lesson generation requests (AI-10), built from the v1 prompts. */

export const LESSON_PROMPT_VERSION = "v1";

export interface LessonPromptInput {
  environment: "classroom" | "online";
  curriculum?: string;
  subject: string;
  classLevel?: string;
  topic: string;
  duration?: string;
  teachingStyle?: string;
  objectives?: string;
  additionalInstructions?: string;
  language: string;
  ageGroup?: string;
  platform?: string;
}

export interface LessonRequest {
  task: Extract<AiTask, "lesson-classroom" | "lesson-online">;
  request: GenerateRequest;
}

function optionalLines(input: LessonPromptInput): string {
  return [
    input.teachingStyle ? `- Teaching Style: ${input.teachingStyle}` : "",
    input.objectives ? `- Teacher-provided objectives (use these): ${input.objectives}` : "",
    input.additionalInstructions
      ? `- Additional instructions: ${input.additionalInstructions}`
      : "",
  ].join("\n");
}

/** The legacy `generate-lesson` system and user prompts for either environment. */
export function buildLessonRequest(input: LessonPromptInput): LessonRequest {
  const language = input.language;
  if (input.environment === "online") {
    const ageGroup = input.ageGroup ?? "";
    const platform = input.platform ?? "";
    const system = buildOnlineSystemPrompt({
      subject: input.subject,
      ageGroup,
      platform,
      language,
      topic: input.topic,
      teachingStyle: input.teachingStyle,
    });
    const user = `Write the virtual lesson plan for:
- Subject: ${input.subject}
- Topic: ${input.topic}
- Age Group: ${ageGroup}
- Platform: ${platform}
- Duration: ${input.duration || "45 minutes"}
${optionalLines(input)}
- Language: ${language}`;
    return { task: "lesson-online", request: messages(system, user) };
  }

  const curriculum = input.curriculum ?? "Nigeria (NERDC)";
  const system = buildLessonSystemPrompt({
    curriculum,
    subject: input.subject,
    language,
    teachingStyle: input.teachingStyle,
    classLevel: input.classLevel,
  });
  const user = `Write the classroom-ready lesson note for:
- Subject: ${input.subject}
- Class: ${input.classLevel ?? ""}
- Topic: ${input.topic}
- Curriculum: ${curriculum}
- Duration: ${input.duration || "40 minutes"}
${optionalLines(input)}
- Language: ${language}`;
  return { task: "lesson-classroom", request: messages(system, user) };
}

function messages(system: string, user: string): GenerateRequest {
  return {
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  };
}

/** Three subject-aware diagram prompts for a lesson (legacy `generate-lesson-images`). */
export function buildLessonImagePromptList(lesson: {
  subject: string;
  classLevel: string;
  topic: string;
  curriculum: string;
}): string[] {
  return buildLessonImagePrompts(
    lesson.subject,
    lesson.classLevel,
    lesson.topic,
    lesson.curriculum,
  );
}

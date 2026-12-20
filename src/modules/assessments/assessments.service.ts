import { getEnv } from "../../config/env.js";
import { AppError } from "../../core/errors.js";
import { createAiGateway, type AiGateway } from "../../ai/gateway.js";
import { createProviders } from "../../ai/providers/index.js";
import {
  ASSESS_SCRIPT_PROMPT_VERSION,
  AssessScriptOutputSchema,
  buildAssessScriptRequest,
  gradeFromPercent,
  type MarkingStyle,
} from "../../ai/assess.js";
import {
  createDocumentsService,
  createSecondReader,
  type DocumentsService,
  type SecondReader,
  type UploadedDocument,
} from "../documents/index.js";
import { toGenerationError } from "../lessons/index.js";
import { compareScript, type ScriptComparison } from "./assessments.compare.js";
import { compareReadings, type ReviewFlag } from "./assessments.flags.js";
import { checkMarking, normaliseQuestionId } from "./assessments.marking.js";
import { checkPageOrder } from "./assessments.pageOrder.js";
import { imageSize, photoQualityFlags } from "./assessments.photo.js";
import type {
  AssessmentsRepository,
  FlagRow,
  HumanMarksRow,
  PageRow,
  ReviewRow,
  ScriptRow,
  StateChange,
} from "./assessments.repository.js";
import {
  applyMarkChanges,
  transition,
  type MarkChange,
  type ScriptEvent,
  type ScriptState,
} from "./assessments.state.js";

/** A monthly allowance of marked scripts: reserve before marking, release on failure. */
export interface MarkingQuota {
  reserve(userId: string): Promise<{ commit(): Promise<void>; release(): Promise<void> } | null>;
}

const unlimitedMarking: MarkingQuota = {
  async reserve() {
    return { commit: async () => undefined, release: async () => undefined };
  },
};

export interface AssessmentsServiceDeps {
  repository: AssessmentsRepository;
  documents: Pick<DocumentsService, "readDocument">;
  secondReader: SecondReader;
  gateway: Pick<AiGateway, "generateStructured">;
  quota?: MarkingQuota;
}

export interface CreateAssessmentInput {
  subject: string;
  classLevel: string;
  curriculum?: string;
  subjectProfile?: string;
  assessmentType?: string;
  markingStyle: MarkingStyle;
  language: string;
  studentName?: string;
  title?: string;
  folderId?: string;
  questionPaper?: string;
  markingScheme?: string;
  schemeAllocations?: Record<string, number>;
}

export interface StoredQuestion {
  questionId: string;
  number: string;
  awarded: number;
  max: number;
  studentAnswer: string | null;
  feedback: string | null;
}

export interface StoredMarking {
  total: number;
  maxTotal: number;
  percentage: number;
  grade: string;
  confidence: number;
  manualReviewRecommended: boolean;
  summary: string;
  perQuestion: StoredQuestion[];
  strengths: string[];
  improvements: string[];
  teacherComment: string;
}

const notFound = () => new AppError("NOT_FOUND", { message: "Assessment not found." });
const conflict = (message: string, state: string) =>
  new AppError("CONFLICT", { message, details: { state } });

const BEFORE_CONFIRM: ScriptState[] = ["uploaded", "ocr_pending", "ocr_failed", "ocr_done"];

/** The events that take a script from `state` to the state its pages call for. */
export function pageEvents(state: ScriptState, pages: Pick<PageRow, "status">[]): StateChange[] {
  if (pages.length === 0) return [];
  const anyUnreadable = pages.some((page) => page.status === "unreadable");
  const allRead = pages.every((page) => page.status === "read");
  const events: ScriptEvent[] = [];
  let current = state;
  if (current !== "ocr_pending") events.push("OCR_STARTED");
  if (anyUnreadable) events.push("OCR_FAILED");
  else if (allRead) events.push("OCR_SUCCEEDED");
  const changes: StateChange[] = [];
  for (const event of events) {
    const next = transition(current, event);
    if (!next.ok) throw next.error;
    changes.push({ from: current, to: next.value, event });
    current = next.value;
  }
  return changes;
}

function step(state: ScriptState, event: ScriptEvent): StateChange {
  const next = transition(state, event);
  if (!next.ok) throw next.error;
  return { from: state, to: next.value, event };
}

function pageFlags(pages: PageRow[]): ReviewFlag[] {
  const read = pages.filter((page) => page.status === "read");
  const flags = [
    ...compareReadings(
      read.map((page) => ({
        page: page.position,
        primary: page.ocrText ?? "",
        second: page.secondReading,
      })),
    ),
    ...pages.flatMap((page) =>
      photoQualityFlags(
        page.position,
        page.width !== null && page.height !== null
          ? { width: page.width, height: page.height }
          : undefined,
      ),
    ),
  ];
  if (read.length === pages.length && pages.length > 1) {
    flags.push(
      ...checkPageOrder(read.map((page) => ({ page: page.position, text: page.ocrText ?? "" })))
        .flags,
    );
  }
  return flags;
}

function pageText(page: PageRow): string | null {
  return page.confirmedText ?? page.ocrText;
}

function toPage(page: PageRow) {
  return {
    id: page.id,
    position: page.position,
    uploadPosition: page.uploadPosition,
    status: page.status as "pending" | "read" | "unreadable",
    mimeType: page.mimeType,
    text: pageText(page),
    unreadableReason: page.unreadableReason as
      "EMPTY_FILE" | "UNRECOGNISED_CONTENT" | "NO_READABLE_TEXT" | null,
    width: page.width,
    height: page.height,
  };
}

function toFlag(flag: FlagRow) {
  return {
    id: flag.id,
    kind: flag.kind as ReviewFlag["kind"],
    source: flag.source as ReviewFlag["source"],
    page: flag.page,
    question: flag.question,
    excerpt: flag.excerpt,
    reason: flag.reason,
  };
}

function storedMarking(script: ScriptRow): StoredMarking | null {
  return (script.marking as StoredMarking | null) ?? null;
}

function agreement(marking: StoredMarking | null, human: HumanMarksRow): ScriptComparison {
  return compareScript(
    (marking?.perQuestion ?? []).map((q) => ({
      questionId: q.questionId,
      awarded: q.awarded,
      max: q.max,
    })),
    { total: human.total, perQuestion: human.perQuestion },
  );
}

function toAssessment(
  script: ScriptRow,
  details: { pages: PageRow[]; flags: FlagRow[]; reviews: ReviewRow[]; humanMarks?: HumanMarksRow },
) {
  const state = script.state as ScriptState;
  const marking = storedMarking(script);
  const allRead = details.pages.length > 0 && details.pages.every((page) => page.status === "read");
  let pageOrder: { inOrder: boolean; suggestedOrder: string[] | null } | null = null;
  if (allRead && BEFORE_CONFIRM.includes(state)) {
    const check = checkPageOrder(
      details.pages.map((page) => ({ page: page.position, text: page.ocrText ?? "" })),
    );
    const byPosition = new Map(details.pages.map((page) => [page.position, page.id]));
    pageOrder = {
      inOrder: check.inOrder,
      suggestedOrder: check.suggestedOrder?.map((position) => byPosition.get(position)!) ?? null,
    };
  }
  return {
    id: script.id,
    title: script.title,
    studentName: script.studentName,
    subject: script.subject,
    classLevel: script.classLevel,
    curriculum: script.curriculum,
    assessmentType: script.assessmentType,
    markingStyle: script.markingStyle as MarkingStyle,
    language: script.language,
    state,
    pages: details.pages.map(toPage),
    pageOrder,
    flags: details.flags.map(toFlag),
    marking,
    reviews: details.reviews.map((review) => ({
      questionId: review.questionId,
      reviewerId: review.reviewerId,
      changedAt: review.createdAt.toISOString(),
      oldAwarded: review.oldAwarded,
      newAwarded: review.newAwarded,
      reason: review.reason,
    })),
    humanMarks:
      details.humanMarks === undefined
        ? null
        : {
            examiner: details.humanMarks.examiner,
            agreement: agreement(marking, details.humanMarks),
          },
    reviewedAt: script.reviewedAt?.toISOString() ?? null,
    releasedAt: script.releasedAt?.toISOString() ?? null,
    createdAt: script.createdAt.toISOString(),
    updatedAt: script.updatedAt.toISOString(),
  };
}

export type Assessment = ReturnType<typeof toAssessment>;

export function createAssessmentsService(deps: AssessmentsServiceDeps) {
  const { repository, documents, secondReader, gateway } = deps;
  const quota = deps.quota ?? unlimitedMarking;

  async function load(userId: string, id: string): Promise<ScriptRow> {
    const script = await repository.findScript(userId, id);
    if (script === undefined) throw notFound();
    return script;
  }

  async function view(userId: string, id: string): Promise<Assessment> {
    const script = await load(userId, id);
    return toAssessment(script, await repository.findDetails(userId, id));
  }

  async function readPage(userId: string, upload: UploadedDocument, signal?: AbortSignal) {
    const [first, second] = await Promise.all([
      documents.readDocument(userId, upload, { signal }),
      secondReader.readSecondReading(userId, upload, { signal }),
    ]);
    const size = imageSize(upload.bytes, upload.mimeType.split(";")[0]!.trim().toLowerCase());
    if (first.ok) {
      return {
        status: "read" as const,
        mimeType: first.value.mimeType,
        ocrText: first.value.text,
        secondReading: second,
        unreadableReason: null,
        width: size?.width ?? null,
        height: size?.height ?? null,
      };
    }
    if (first.error.code !== "UNREADABLE_UPLOAD") throw first.error;
    const details = first.error.details as { reason?: string } | undefined;
    return {
      status: "unreadable" as const,
      mimeType: upload.mimeType,
      ocrText: null,
      secondReading: null,
      unreadableReason: details?.reason ?? "NO_READABLE_TEXT",
      width: size?.width ?? null,
      height: size?.height ?? null,
    };
  }

  function requireBeforeConfirm(script: ScriptRow) {
    if (!BEFORE_CONFIRM.includes(script.state as ScriptState)) {
      throw conflict(
        "Pages can only change before the script is confirmed for marking.",
        script.state,
      );
    }
  }

  async function savePage(
    userId: string,
    id: string,
    upload: UploadedDocument,
    replacePageId?: string,
    signal?: AbortSignal,
  ) {
    const script = await load(userId, id);
    requireBeforeConfirm(script);
    const existing = await repository.listPages(userId, id);
    if (replacePageId !== undefined && !existing.some((page) => page.id === replacePageId)) {
      throw new AppError("NOT_FOUND", { message: "No such page on this script." });
    }
    const page = await readPage(userId, upload, signal);
    const after = [
      ...existing.filter((p) => p.id !== replacePageId).map((p) => ({ status: p.status })),
      { status: page.status },
    ];
    const saved = await repository.savePage({
      userId,
      scriptId: id,
      page,
      replacePageId,
      changes: pageEvents(script.state as ScriptState, after),
      flags: pageFlags,
    });
    if (saved === null) {
      throw conflict("The script changed while the page was read. Please try again.", script.state);
    }
    return toPage(saved.page);
  }

  return {
    async create(userId: string, input: CreateAssessmentInput): Promise<Assessment> {
      const script = await repository.insertScript(userId, {
        title: input.title ?? `${input.subject} script`,
        studentName: input.studentName ?? null,
        subject: input.subject,
        classLevel: input.classLevel,
        curriculum: input.curriculum ?? null,
        assessmentType: input.assessmentType ?? null,
        markingStyle: input.markingStyle,
        language: input.language,
        folderId: input.folderId ?? null,
        questionPaper: input.questionPaper ?? null,
        markingScheme: input.markingScheme ?? null,
        schemeAllocations: input.schemeAllocations ?? null,
        subjectProfile: input.subjectProfile ?? null,
      });
      return toAssessment(script, { pages: [], flags: [], reviews: [] });
    },

    async list(userId: string) {
      return (await repository.listScripts(userId)).map(({ script, flagCount }) => ({
        id: script.id,
        title: script.title,
        studentName: script.studentName,
        subject: script.subject,
        classLevel: script.classLevel,
        state: script.state as ScriptState,
        createdAt: script.createdAt.toISOString(),
        updatedAt: script.updatedAt.toISOString(),
        total: script.total,
        maxTotal: script.maxTotal,
        flagCount,
      }));
    },

    get: view,

    async remove(userId: string, id: string): Promise<void> {
      if (!(await repository.deleteScript(userId, id))) throw notFound();
    },

    addPage(userId: string, id: string, upload: UploadedDocument, signal?: AbortSignal) {
      return savePage(userId, id, upload, undefined, signal);
    },

    replacePage(
      userId: string,
      id: string,
      pageId: string,
      upload: UploadedDocument,
      signal?: AbortSignal,
    ) {
      return savePage(userId, id, upload, pageId, signal);
    },

    async removePage(userId: string, id: string, pageId: string): Promise<void> {
      const script = await load(userId, id);
      requireBeforeConfirm(script);
      const removed = await repository.removePage({
        userId,
        scriptId: id,
        pageId,
        changes: (remaining) => pageEvents(script.state as ScriptState, remaining),
        flags: pageFlags,
      });
      if (!removed) throw new AppError("NOT_FOUND", { message: "No such page on this script." });
    },

    async confirm(
      userId: string,
      id: string,
      input: { pageOrder: string[]; corrections?: { pageId: string; text: string }[] },
    ): Promise<Assessment> {
      const script = await load(userId, id);
      if (script.state !== "ocr_done") {
        throw conflict("Every page must be read before the script is confirmed.", script.state);
      }
      const pages = await repository.listPages(userId, id);
      const ids = new Set(pages.map((page) => page.id));
      const order = input.pageOrder;
      if (
        order.length !== pages.length ||
        new Set(order).size !== order.length ||
        !order.every((p) => ids.has(p))
      ) {
        throw new AppError("VALIDATION_FAILED", {
          details: { fields: { pageOrder: ["List every page of the script once."] } },
        });
      }
      const corrections = input.corrections ?? [];
      if (!corrections.every((c) => ids.has(c.pageId))) {
        throw new AppError("VALIDATION_FAILED", {
          details: { fields: { corrections: ["Correct only pages of this script."] } },
        });
      }
      const moved = await repository.confirm({
        userId,
        scriptId: id,
        pageOrder: order,
        corrections,
        changes: [step("ocr_done", "TEXT_CONFIRMED")],
      });
      if (!moved) throw conflict("The script changed meanwhile. Please reload it.", script.state);
      return view(userId, id);
    },

    async mark(userId: string, id: string, signal?: AbortSignal): Promise<Assessment> {
      const script = await load(userId, id);
      if (script.state !== "teacher_checked") {
        throw conflict("Only a confirmed script can be marked.", script.state);
      }
      const reservation = await quota.reserve(userId);
      if (reservation === null) {
        throw new AppError("QUOTA_EXCEEDED", {
          message: "You've used all your marked scripts for this period.",
        });
      }
      const started = await repository.changeState({
        userId,
        scriptId: id,
        changes: [step("teacher_checked", "MARKING_STARTED")],
        actorId: userId,
      });
      if (!started) {
        await reservation.release();
        throw conflict("This script is already being marked.", script.state);
      }
      try {
        const pages = await repository.listPages(userId, id);
        const studentScript = pages
          .map((page) => `--- Page ${page.position} ---\n${pageText(page) ?? ""}`)
          .join("\n\n");
        const { data } = await gateway.generateStructured(
          "assess-script",
          AssessScriptOutputSchema,
          buildAssessScriptRequest({
            curriculum: script.curriculum ?? "Nigeria (NERDC)",
            subject: script.subject,
            subjectProfile: script.subjectProfile ?? undefined,
            classLevel: script.classLevel,
            assessmentType: script.assessmentType ?? undefined,
            markingStyle: script.markingStyle as MarkingStyle,
            language: script.language,
            questionPaper: script.questionPaper ?? undefined,
            markingScheme: script.markingScheme ?? undefined,
            studentScript,
          }),
          { promptVersion: ASSESS_SCRIPT_PROMPT_VERSION, userId, signal },
        );
        const checked = checkMarking(data, script.schemeAllocations ?? undefined);
        const byId = new Map(data.perQuestion.map((q) => [normaliseQuestionId(q.number), q]));
        const marking: StoredMarking = {
          total: checked.total,
          maxTotal: checked.maxTotal,
          percentage: checked.percentage,
          grade: data.grade || gradeFromPercent(checked.percentage),
          confidence: Math.round(data.confidence),
          manualReviewRecommended: checked.manualReviewRecommended,
          summary: data.summary,
          perQuestion: checked.perQuestion.map((q) => ({
            ...q,
            number: byId.get(q.questionId)?.number ?? q.questionId,
            studentAnswer: byId.get(q.questionId)?.studentAnswer ?? null,
            feedback: byId.get(q.questionId)?.feedback ?? null,
          })),
          strengths: data.strengths,
          improvements: data.improvements,
          teacherComment: data.teacherComment,
        };
        const saved = await repository.changeState({
          userId,
          scriptId: id,
          changes: [step("marking", "MARKING_SUCCEEDED")],
          actorId: null,
          set: {
            marking,
            total: marking.total,
            maxTotal: marking.maxTotal,
            confidence: marking.confidence,
            manualReviewRecommended: marking.manualReviewRecommended,
          },
          markingFlags: checked.flags,
        });
        if (!saved) throw conflict("The script changed while it was marked.", "marking");
        await reservation.commit();
        return view(userId, id);
      } catch (cause) {
        await reservation.release();
        await repository.changeState({
          userId,
          scriptId: id,
          changes: [step("marking", "MARKING_FAILED")],
          actorId: null,
        });
        if (cause instanceof Error && "code" in cause && cause.code === "INVALID_OUTPUT") {
          throw new AppError("PROVIDER_UNAVAILABLE", {
            message: "The script could not be marked. Please try again.",
            cause,
          });
        }
        throw toGenerationError(cause);
      }
    },

    async updateMarks(userId: string, id: string, changes: MarkChange[]): Promise<Assessment> {
      const script = await load(userId, id);
      const marking = storedMarking(script);
      const applied = applyMarkChanges({
        state: script.state as ScriptState,
        marks: (marking?.perQuestion ?? []).map((q) => ({
          questionId: q.questionId,
          awarded: q.awarded,
          max: q.max,
        })),
        changes: changes.map((c) => ({ ...c, questionId: normaliseQuestionId(c.questionId) })),
        reviewerId: userId,
        now: new Date(),
      });
      if (!applied.ok) throw applied.error;
      if (marking === null) throw conflict("This script has no marks yet.", script.state);
      const awarded = new Map(applied.value.marks.map((m) => [m.questionId, m.awarded]));
      const next: StoredMarking = {
        ...marking,
        total: applied.value.total,
        percentage:
          marking.maxTotal === 0
            ? 0
            : Math.round((applied.value.total / marking.maxTotal) * 10_000) / 100,
        perQuestion: marking.perQuestion.map((q) => ({
          ...q,
          awarded: awarded.get(q.questionId) ?? q.awarded,
        })),
      };
      const saved = await repository.saveMarkChanges({
        userId,
        scriptId: id,
        state: script.state,
        marking: next,
        total: next.total,
        entries: applied.value.entries,
      });
      if (!saved) throw conflict("The script changed meanwhile. Please reload it.", script.state);
      return view(userId, id);
    },

    async approve(userId: string, id: string): Promise<Assessment> {
      const script = await load(userId, id);
      const change = step(script.state as ScriptState, "REVIEW_APPROVED");
      const moved = await repository.changeState({
        userId,
        scriptId: id,
        changes: [change],
        actorId: userId,
        set: { reviewedAt: new Date(), reviewedBy: userId },
      });
      if (!moved) throw conflict("The script changed meanwhile. Please reload it.", script.state);
      return view(userId, id);
    },

    async release(userId: string, id: string): Promise<Assessment> {
      const script = await load(userId, id);
      const change = step(script.state as ScriptState, "RELEASED");
      const moved = await repository.changeState({
        userId,
        scriptId: id,
        changes: [change],
        actorId: userId,
        set: { releasedAt: new Date() },
      });
      if (!moved) throw conflict("The script changed meanwhile. Please reload it.", script.state);
      return view(userId, id);
    },

    async setHumanMarks(
      userId: string,
      id: string,
      input: {
        examiner?: string;
        total: number;
        perQuestion: { questionId: string; awarded: number }[];
      },
    ): Promise<Assessment> {
      const script = await load(userId, id);
      if (!["marked", "reviewed", "released"].includes(script.state)) {
        throw conflict("Mark the script before adding an examiner's marks.", script.state);
      }
      await repository.upsertHumanMarks(userId, id, {
        examiner: input.examiner ?? null,
        total: input.total,
        perQuestion: input.perQuestion,
      });
      return view(userId, id);
    },
  };
}

export type AssessmentsService = ReturnType<typeof createAssessmentsService>;

/** The service the app uses: AI clients are built from `config/env.ts` on first use. */
export function createDefaultAssessmentsService(
  repository: AssessmentsRepository,
  quota?: MarkingQuota,
): AssessmentsService {
  let gateway: AiGateway | undefined;
  const ai = () =>
    (gateway ??= createAiGateway({
      providers: createProviders({
        geminiApiKey: getEnv().GEMINI_API_KEY,
        openaiApiKey: getEnv().OPENAI_API_KEY,
      }),
    }));
  const lazy: Pick<AiGateway, "generate" | "generateStructured"> = {
    generate: (...args) => ai().generate(...args),
    generateStructured: (...args) => ai().generateStructured(...args),
  };
  return createAssessmentsService({
    repository,
    documents: createDocumentsService({ gateway: lazy }),
    secondReader: createSecondReader({ gateway: lazy }),
    gateway: lazy,
    quota,
  });
}

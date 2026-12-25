import { randomUUID } from "node:crypto";
import type { ReviewFlag } from "./assessments.flags.js";
import type {
  AssessmentsRepository,
  FlagRow,
  HumanMarksRow,
  PageRow,
  ReviewRow,
  ScriptRow,
  StateChange,
} from "./assessments.repository.js";

/**
 * In-memory stand-in for the repository, for service tests. It keeps the same
 * rules as the real one: user scoping and state changes only from the state
 * the caller read. The real repository is covered by the integration tests.
 */
export function createFakeAssessmentsRepository() {
  const scripts = new Map<string, ScriptRow>();
  let pages: PageRow[] = [];
  let flags: FlagRow[] = [];
  const reviews: ReviewRow[] = [];
  const human = new Map<string, HumanMarksRow>();
  const images = new Map<string, { userId: string; mimeType: string; bytes: Uint8Array }>();
  let clock = Date.now();
  const tick = () => new Date((clock += 1000));
  const transitions: (StateChange & { scriptId: string; actorId: string | null })[] = [];

  const own = (userId: string, id: string) => {
    const script = scripts.get(id);
    return script?.userId === userId ? script : undefined;
  };
  const scriptPages = (userId: string, scriptId: string) =>
    pages
      .filter((p) => p.scriptId === scriptId && p.userId === userId)
      .sort((a, b) => a.position - b.position);

  function apply(
    userId: string,
    scriptId: string,
    changes: StateChange[],
    actorId: string | null,
    set: Partial<ScriptRow> = {},
  ): boolean {
    const script = own(userId, scriptId);
    if (script === undefined) return false;
    const first = changes[0];
    if (first !== undefined && script.state !== first.from) return false;
    Object.assign(script, set, {
      state: changes.at(-1)?.to ?? script.state,
      updatedAt: new Date(),
    });
    transitions.push(...changes.map((c) => ({ ...c, scriptId, actorId })));
    return true;
  }

  function setFlags(userId: string, scriptId: string, sources: string[], next: ReviewFlag[]) {
    flags = flags.filter(
      (f) => !(f.scriptId === scriptId && f.userId === userId && sources.includes(f.source)),
    );
    flags.push(
      ...next.map((f) => ({
        ...f,
        id: randomUUID(),
        scriptId,
        userId,
        resolvedAt: null,
        createdAt: new Date(),
      })),
    );
  }

  const repository: AssessmentsRepository = {
    async insertScript(userId, input) {
      const now = new Date();
      const row = {
        id: randomUUID(),
        userId,
        folderId: null,
        studentName: null,
        curriculum: null,
        subjectProfile: null,
        assessmentType: null,
        markingStyle: "standard",
        language: "English",
        questionPaper: null,
        markingScheme: null,
        schemeAllocations: null,
        marking: null,
        markingError: null,
        total: null,
        maxTotal: null,
        confidence: null,
        manualReviewRecommended: false,
        pageOrderConfirmedAt: null,
        reviewedAt: null,
        reviewedBy: null,
        releasedAt: null,
        ...input,
        state: "uploaded",
        createdAt: tick(),
        updatedAt: now,
      } as ScriptRow;
      scripts.set(row.id, row);
      return row;
    },
    async listScripts(userId, options) {
      const sorted = [...scripts.values()]
        .filter((s) => s.userId === userId)
        .filter((s) => options.state === undefined || s.state === options.state)
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
        )
        .filter(
          (s) =>
            options.cursor === undefined ||
            s.createdAt.getTime() < options.cursor.createdAt.getTime() ||
            (s.createdAt.getTime() === options.cursor.createdAt.getTime() &&
              s.id < options.cursor.id),
        );
      return {
        rows: sorted.slice(0, options.limit).map((script) => ({
          script,
          flagCount: flags.filter((f) => f.scriptId === script.id && f.resolvedAt === null).length,
        })),
        hasMore: sorted.length > options.limit,
      };
    },
    async findScript(userId, id) {
      return own(userId, id);
    },
    async deleteScript(userId, id) {
      if (own(userId, id) === undefined) return false;
      scripts.delete(id);
      pages = pages.filter((p) => p.scriptId !== id);
      return true;
    },
    async findDetails(userId, scriptId) {
      return {
        pages: scriptPages(userId, scriptId),
        flags: flags.filter(
          (f) => f.scriptId === scriptId && f.userId === userId && f.resolvedAt === null,
        ),
        reviews: reviews.filter((r) => r.scriptId === scriptId && r.userId === userId),
        humanMarks: human.get(scriptId),
      };
    },
    async listPages(userId, scriptId) {
      return scriptPages(userId, scriptId);
    },
    async addPendingPages(input) {
      const { userId, scriptId } = input;
      const script = own(userId, scriptId);
      if (script === undefined) return null;
      const existing = scriptPages(userId, scriptId);
      const created: PageRow[] = input.pages.map((page, index) => {
        const now = tick();
        return {
          id: randomUUID(),
          scriptId,
          userId,
          position: existing.length + index + 1,
          uploadPosition: Math.max(0, ...existing.map((p) => p.uploadPosition)) + index + 1,
          status: "pending",
          mimeType: page.mimeType,
          ocrText: null,
          secondReading: null,
          confirmedText: null,
          unreadableReason: null,
          readError: null,
          sourcePage: page.sourcePage,
          width: page.width,
          height: page.height,
          createdAt: now,
          updatedAt: now,
        };
      });
      pages.push(...created);
      created.forEach((row, i) =>
        images.set(row.id, { userId, mimeType: row.mimeType, bytes: input.pages[i]!.bytes }),
      );
      const all = scriptPages(userId, scriptId);
      if (!apply(userId, scriptId, input.changes(script.state, all), userId)) return null;
      setFlags(userId, scriptId, ["reading", "photo", "page_order"], input.flags(all));
      return created;
    },
    async resetPage(input) {
      const { userId, scriptId } = input;
      const script = own(userId, scriptId);
      const page = scriptPages(userId, scriptId).find((p) => p.id === input.pageId);
      if (script === undefined || page === undefined) return null;
      Object.assign(page, {
        status: "pending",
        mimeType: input.page.mimeType,
        sourcePage: input.page.sourcePage,
        width: input.page.width,
        height: input.page.height,
        ocrText: null,
        secondReading: null,
        confirmedText: null,
        unreadableReason: null,
        readError: null,
        updatedAt: tick(),
      });
      images.set(page.id, { userId, mimeType: page.mimeType, bytes: input.page.bytes });
      const all = scriptPages(userId, scriptId);
      if (!apply(userId, scriptId, input.changes(script.state, all), userId)) return null;
      setFlags(userId, scriptId, ["reading", "photo", "page_order"], input.flags(all));
      return page;
    },
    async saveReading(input) {
      const { userId, scriptId } = input;
      const script = own(userId, scriptId);
      const page = scriptPages(userId, scriptId).find((p) => p.id === input.pageId);
      if (script === undefined || page === undefined) return false;
      if (page.status !== "pending" || page.updatedAt.getTime() !== input.since.getTime()) {
        return false;
      }
      if ("readError" in input.reading) page.readError = input.reading.readError;
      else Object.assign(page, input.reading, { readError: null });
      page.updatedAt = tick();
      const all = scriptPages(userId, scriptId);
      apply(userId, scriptId, input.changes(script.state, all), null);
      setFlags(userId, scriptId, ["reading", "photo", "page_order"], input.flags(all));
      return true;
    },
    async failStalePages(input) {
      const stale = scriptPages(input.userId, input.scriptId).filter(
        (p) =>
          p.status === "pending" &&
          p.readError === null &&
          p.updatedAt.getTime() < input.before.getTime(),
      );
      for (const page of stale) page.readError = input.error;
      return stale.length;
    },
    async pageImage(userId, scriptId, pageId) {
      const page = scriptPages(userId, scriptId).find((p) => p.id === pageId);
      const image = images.get(pageId);
      if (page === undefined || image === undefined || image.userId !== userId) return undefined;
      return { mimeType: image.mimeType, bytes: image.bytes };
    },
    async removePage(input) {
      const { userId, scriptId } = input;
      const before = scriptPages(userId, scriptId);
      if (!before.some((p) => p.id === input.pageId)) return false;
      pages = pages.filter((p) => p.id !== input.pageId);
      const remaining = scriptPages(userId, scriptId);
      remaining.forEach((p, i) => (p.position = i + 1));
      apply(userId, scriptId, input.changes(remaining), userId);
      setFlags(userId, scriptId, ["reading", "photo", "page_order"], input.flags(remaining));
      return true;
    },
    async confirm(input) {
      const { userId, scriptId } = input;
      const list = scriptPages(userId, scriptId);
      if (!apply(userId, scriptId, input.changes, userId, { pageOrderConfirmedAt: new Date() })) {
        return false;
      }
      input.pageOrder.forEach((id, i) => {
        const page = list.find((p) => p.id === id);
        if (page) page.position = i + 1;
      });
      for (const c of input.corrections) {
        const page = list.find((p) => p.id === c.pageId);
        if (page) page.confirmedText = c.text;
      }
      for (const f of flags) {
        if (f.scriptId === scriptId && f.source === "page_order") f.resolvedAt = new Date();
      }
      return true;
    },
    async changeState(input) {
      const moved = apply(
        input.userId,
        input.scriptId,
        input.changes,
        input.actorId,
        (input.set ?? {}) as Partial<ScriptRow>,
      );
      if (moved && input.markingFlags !== undefined) {
        setFlags(input.userId, input.scriptId, ["marking"], input.markingFlags);
      }
      return moved;
    },
    async saveMarkChanges(input) {
      const script = own(input.userId, input.scriptId);
      if (script === undefined || script.state !== input.state) return false;
      script.marking = input.marking;
      script.total = input.total;
      reviews.push(
        ...input.entries.map((e) => ({
          id: randomUUID(),
          scriptId: input.scriptId,
          userId: input.userId,
          reviewerId: e.reviewerId,
          questionId: e.questionId,
          oldAwarded: e.oldAwarded,
          newAwarded: e.newAwarded,
          reason: e.reason,
          createdAt: new Date(e.changedAt),
        })),
      );
      return true;
    },
    async upsertHumanMarks(userId, scriptId, marks) {
      const now = new Date();
      const row = {
        id: human.get(scriptId)?.id ?? randomUUID(),
        scriptId,
        userId,
        ...marks,
        createdAt: now,
        updatedAt: now,
      };
      human.set(scriptId, row);
      return row;
    },
  };

  return { repository, scripts, transitions, reviews };
}

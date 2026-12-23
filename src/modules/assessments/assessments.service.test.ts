import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "../../core/errors.js";
import { err, ok } from "../../core/result.js";
import { createFakeAssessmentsRepository } from "./assessments.fakeRepository.js";
import {
  createAssessmentsService,
  JOB_STALE_MS,
  pageEvents,
  type MarkingQuota,
} from "./assessments.service.js";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const upload = (text: string) => ({
  bytes: new TextEncoder().encode(text),
  mimeType: "image/jpeg",
});

const markerReply = {
  overallScore: 9,
  maxScore: 10,
  percentage: 90,
  grade: "A",
  confidence: 88,
  manualReviewRecommended: false,
  summary: "Synthetic summary.",
  perQuestion: [
    { number: "Q1", awarded: 3, max: 4, feedback: "Good method." },
    { number: "Q2", awarded: 5, max: 6, feedback: "One slip." },
  ],
  strengths: ["Clear working"],
  improvements: ["Check units"],
  teacherComment: "Well done.",
};

function setup(
  options: { reply?: unknown; secondReading?: string | null; quota?: MarkingQuota } = {},
) {
  const fake = createFakeAssessmentsRepository();
  // The fake "OCR" reads the bytes as text; "UNREADABLE" stands for a page it can't read.
  const readDocument = vi.fn(async (_userId: string, file: { bytes: Uint8Array }) => {
    const text = new TextDecoder().decode(file.bytes);
    if (text === "UNREADABLE") {
      return err(new AppError("UNREADABLE_UPLOAD", { details: { reason: "NO_READABLE_TEXT" } }));
    }
    return ok({
      status: "ready" as const,
      text,
      mimeType: "image/jpeg" as const,
      characters: text.length,
      pageCount: 1,
    });
  });
  const readSecondReading = vi.fn(async (_userId: string, file: { bytes: Uint8Array }) =>
    options.secondReading === undefined
      ? new TextDecoder().decode(file.bytes)
      : options.secondReading,
  );
  const generateStructured = vi.fn(async () => {
    if (options.reply instanceof Error) throw options.reply;
    return { data: options.reply ?? markerReply } as never;
  });
  // Background jobs (reading, marking) are collected so a test can wait for them.
  const jobs: Promise<void>[] = [];
  // `crash` drops background jobs, as a restart would; `later` moves the clock on.
  const sim = { crash: false, laterMs: 0 };
  const service = createAssessmentsService({
    repository: fake.repository,
    documents: { readDocument } as never,
    secondReader: { readSecondReading },
    gateway: { generateStructured } as never,
    quota: options.quota,
    background: (job) => {
      if (!sim.crash) jobs.push(job());
    },
    now: () => new Date(Date.now() + sim.laterMs),
  });
  const settle = async () => {
    while (jobs.length > 0) await jobs.shift();
  };
  /** Uploads one photo, waits for its reading, and returns the page as read. */
  const addRead = async (
    userId: string,
    id: string,
    file: { bytes: Uint8Array; mimeType: string },
  ) => {
    const [page] = await service.addPage(userId, id, file);
    await settle();
    return (await service.get(userId, id)).pages.find((p) => p.id === page!.id)!;
  };
  return { service, fake, generateStructured, readDocument, settle, addRead, sim };
}

const base = {
  subject: "Mathematics",
  classLevel: "JSS 2",
  markingStyle: "standard" as const,
  language: "English",
};

async function readyToMark(s: ReturnType<typeof setup>) {
  const created = await s.service.create("teacher-a", {
    ...base,
    schemeAllocations: { "1": 4, "2": 6 },
  });
  const p1 = await s.addRead("teacher-a", created.id, upload("Page 1\n1. x = 4"));
  const p2 = await s.addRead("teacher-a", created.id, upload("Page 2\n2. y = 7"));
  await s.service.confirm("teacher-a", created.id, { pageOrder: [p1.id, p2.id] });
  return created.id;
}

describe("pageEvents", () => {
  it("moves a new script through reading to ocr_done", () => {
    expect(pageEvents("uploaded", [{ status: "read" }]).map((c) => c.to)).toEqual([
      "ocr_pending",
      "ocr_done",
    ]);
  });

  it("sends a script with an unreadable page to ocr_failed, and back when it is fixed", () => {
    expect(pageEvents("ocr_done", [{ status: "read" }, { status: "unreadable" }]).at(-1)?.to).toBe(
      "ocr_failed",
    );
    expect(pageEvents("ocr_failed", [{ status: "read" }]).at(-1)?.to).toBe("ocr_done");
  });
});

describe("assessments service", () => {
  it("reads pages twice, keeps an unreadable page, and lets it be replaced", async () => {
    const s = setup();
    const created = await s.service.create("teacher-a", base);
    await s.addRead("teacher-a", created.id, upload("1. answer"));
    const [pending] = await s.service.addPage("teacher-a", created.id, upload("UNREADABLE"));
    expect(pending).toMatchObject({ status: "pending", text: null });
    await s.settle();
    const bad = (await s.service.get("teacher-a", created.id)).pages[1]!;
    expect(bad).toMatchObject({ status: "unreadable", unreadableReason: "NO_READABLE_TEXT" });
    expect((await s.service.get("teacher-a", created.id)).state).toBe("ocr_failed");

    const retry = await s.service.replacePage("teacher-a", created.id, bad.id, upload("2. answer"));
    expect(retry).toMatchObject({ id: bad.id, status: "pending" });
    await s.settle();
    const view = await s.service.get("teacher-a", created.id);
    expect(view.pages[1]).toMatchObject({ id: bad.id, status: "read", position: 2 });
    expect(view.state).toBe("ocr_done");
  });

  it("flags a page the second reader read differently", async () => {
    const s = setup({ secondReading: "1. something else" });
    const created = await s.service.create("teacher-a", base);
    await s.addRead("teacher-a", created.id, upload("1. answer"));
    const view = await s.service.get("teacher-a", created.id);
    expect(view.flags.map((f) => f.kind)).toContain("reading_disagreement");
  });

  it("suggests a page order and applies the teacher's order on confirm", async () => {
    const s = setup();
    const created = await s.service.create("teacher-a", base);
    const a = await s.addRead("teacher-a", created.id, upload("Page 2\n2. b"));
    const b = await s.addRead("teacher-a", created.id, upload("Page 1\n1. a"));
    const before = await s.service.get("teacher-a", created.id);
    expect(before.pageOrder).toEqual({ inOrder: false, suggestedOrder: [b.id, a.id] });

    const confirmed = await s.service.confirm("teacher-a", created.id, {
      pageOrder: [b.id, a.id],
      corrections: [{ pageId: a.id, text: "Page 2\n2. b (corrected)" }],
    });
    expect(confirmed.state).toBe("teacher_checked");
    expect(confirmed.pages.map((p) => p.id)).toEqual([b.id, a.id]);
    expect(confirmed.pages[1]?.text).toBe("Page 2\n2. b (corrected)");
    expect(confirmed.flags.filter((f) => f.kind === "page_order")).toEqual([]);
  });

  it("refuses to confirm with pages missing from the order", async () => {
    const s = setup();
    const created = await s.service.create("teacher-a", base);
    const a = await s.addRead("teacher-a", created.id, upload("1. a"));
    await s.addRead("teacher-a", created.id, upload("2. b"));
    await expect(
      s.service.confirm("teacher-a", created.id, { pageOrder: [a.id] }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("marks a confirmed script with checked totals and the scheme's allocations", async () => {
    const s = setup();
    const id = await readyToMark(s);
    expect((await s.service.mark("teacher-a", id)).state).toBe("marking");
    await s.settle();
    const marked = await s.service.get("teacher-a", id);

    expect(marked.state).toBe("marked");
    expect(marked.markingError).toBeNull();
    expect(marked.marking).toMatchObject({ total: 8, maxTotal: 10, grade: "A" });
    expect(marked.flags.map((f) => f.kind)).toContain("total_mismatch");
    const prompt = JSON.stringify((s.generateStructured.mock.calls[0] as unknown[])[2]);
    expect(prompt).toContain("--- Page 1 ---");
  });

  it("uses no quota and goes back to teacher_checked when marking fails", async () => {
    const release = vi.fn(async () => undefined);
    const commit = vi.fn(async () => undefined);
    const s = setup({
      reply: new Error("down"),
      quota: { reserve: async () => ({ commit, release }) },
    });
    const id = await readyToMark(s);
    expect((await s.service.mark("teacher-a", id)).state).toBe("marking");
    await s.settle();
    expect(release).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
    const view = await s.service.get("teacher-a", id);
    expect(view.state).toBe("teacher_checked");
    expect(view.markingError).toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
  });

  it("refuses marking with no allowance left", async () => {
    const s = setup({ quota: { reserve: async () => null } });
    const id = await readyToMark(s);
    await expect(s.service.mark("teacher-a", id)).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect((await s.service.get("teacher-a", id)).state).toBe("teacher_checked");
  });

  it("logs each mark change, recomputes the total, and releases only after review", async () => {
    const s = setup();
    const id = await readyToMark(s);
    await s.service.mark("teacher-a", id);
    await s.settle();

    await expect(s.service.release("teacher-a", id)).rejects.toMatchObject({ code: "CONFLICT" });

    const changed = await s.service.updateMarks("teacher-a", id, [
      { questionId: "Q2", awarded: 6, reason: "Full marks: units were given" },
    ]);
    expect(changed.marking?.total).toBe(9);
    expect(changed.reviews).toEqual([
      expect.objectContaining({
        questionId: "2",
        oldAwarded: 5,
        newAwarded: 6,
        reviewerId: "teacher-a",
      }),
    ]);

    expect((await s.service.approve("teacher-a", id)).state).toBe("reviewed");
    const released = await s.service.release("teacher-a", id);
    expect(released.state).toBe("released");
    await expect(
      s.service.updateMarks("teacher-a", id, [{ questionId: "1", awarded: 1, reason: "Appeal" }]),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("compares the AI's marks with an examiner's", async () => {
    const s = setup();
    const id = await readyToMark(s);
    await s.service.mark("teacher-a", id);
    await s.settle();
    const view = await s.service.setHumanMarks("teacher-a", id, {
      examiner: "Head of maths",
      total: 7,
      perQuestion: [
        { questionId: "Q1", awarded: 3 },
        { questionId: "Q2", awarded: 4 },
      ],
    });
    expect(view.humanMarks?.agreement).toMatchObject({
      aiTotal: 8,
      humanTotal: 7,
      totalDifference: 1,
      exactQuestions: 1,
    });
  });

  it("never shows one teacher's script to another", async () => {
    const s = setup();
    const created = await s.service.create("teacher-a", base);
    await expect(s.service.get("teacher-b", created.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      s.service.addPage("teacher-b", created.id, { bytes: JPEG, mimeType: "image/jpeg" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await s.service.list("teacher-b", { limit: 20 })).toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(s.service.pageImage("teacher-b", created.id, created.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("splits a PDF into one pending page per PDF page and serves each page's file", async () => {
    const s = setup();
    const created = await s.service.create("teacher-a", base);
    const doc = await PDFDocument.create();
    for (let i = 0; i < 3; i += 1) doc.addPage([300, 400]);
    const pages = await s.service.addPage("teacher-a", created.id, {
      bytes: await doc.save(),
      mimeType: "application/pdf",
    });
    expect(pages.map((p) => [p.position, p.sourcePage, p.status])).toEqual([
      [1, 1, "pending"],
      [2, 2, "pending"],
      [3, 3, "pending"],
    ]);
    const image = await s.service.pageImage("teacher-a", created.id, pages[1]!.id);
    expect(image.mimeType).toBe("application/pdf");
    expect((await PDFDocument.load(image.bytes)).getPageCount()).toBe(1);
  });

  it("refuses a PDF over 20 pages, and a multi-page PDF as a replacement", async () => {
    const s = setup();
    const created = await s.service.create("teacher-a", base);
    const doc = await PDFDocument.create();
    for (let i = 0; i < 21; i += 1) doc.addPage([300, 400]);
    const long = { bytes: await doc.save(), mimeType: "application/pdf" };
    await expect(s.service.addPage("teacher-a", created.id, long)).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    const page = await s.addRead("teacher-a", created.id, upload("1. a"));
    await expect(
      s.service.replacePage("teacher-a", created.id, page.id, long),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("keeps a page pending with readError when every reader fails", async () => {
    const s = setup();
    s.readDocument.mockResolvedValueOnce(err(new AppError("PROVIDER_UNAVAILABLE")) as never);
    const created = await s.service.create("teacher-a", base);
    const page = await s.addRead("teacher-a", created.id, upload("1. a"));
    expect(page).toMatchObject({ status: "pending", readError: { code: "PROVIDER_UNAVAILABLE" } });
    expect((await s.service.get("teacher-a", created.id)).state).toBe("ocr_pending");
  });

  it("lets a page whose reading was cut off be retried", async () => {
    const s = setup();
    const created = await s.service.create("teacher-a", base);
    s.sim.crash = true;
    const [page] = await s.service.addPage("teacher-a", created.id, upload("1. a"));

    // Still within the window: the reading may yet arrive.
    expect((await s.service.get("teacher-a", created.id)).pages[0]?.readError).toBeNull();

    s.sim.laterMs = JOB_STALE_MS + 60_000;
    const view = await s.service.get("teacher-a", created.id);
    expect(view.pages[0]).toMatchObject({
      id: page!.id,
      status: "pending",
      readError: { code: "INTERNAL" },
    });

    s.sim.crash = false;
    s.sim.laterMs = 0;
    await s.service.replacePage("teacher-a", created.id, page!.id, upload("1. a"));
    await s.settle();
    const fixed = await s.service.get("teacher-a", created.id);
    expect(fixed.pages[0]).toMatchObject({ status: "read", readError: null });
    expect(fixed.state).toBe("ocr_done");
  });

  it("returns a script whose marking was cut off to teacher_checked, using no quota", async () => {
    const commit = vi.fn(async () => undefined);
    const s = setup({
      quota: { reserve: async () => ({ commit, release: async () => undefined }) },
    });
    const id = await readyToMark(s);
    s.sim.crash = true;
    expect((await s.service.mark("teacher-a", id)).state).toBe("marking");
    expect((await s.service.get("teacher-a", id)).state).toBe("marking");

    s.sim.laterMs = JOB_STALE_MS + 60_000;
    const view = await s.service.get("teacher-a", id);
    expect(view.state).toBe("teacher_checked");
    expect(view.markingError).toMatchObject({ code: "INTERNAL" });
    expect(commit).not.toHaveBeenCalled();

    s.sim.crash = false;
    s.sim.laterMs = 0;
    await s.service.mark("teacher-a", id);
    await s.settle();
    const marked = await s.service.get("teacher-a", id);
    expect(marked.state).toBe("marked");
    expect(marked.markingError).toBeNull();
  });

  it("lists scripts newest first, a page at a time, filtered by state", async () => {
    const s = setup();
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) ids.push((await s.service.create("teacher-a", base)).id);
    const first = await s.service.list("teacher-a", { limit: 2 });
    expect(first.items.map((i) => i.id)).toEqual([ids[2], ids[1]]);
    expect(first.nextCursor).not.toBeNull();
    const second = await s.service.list("teacher-a", { limit: 2, cursor: first.nextCursor! });
    expect(second).toMatchObject({ items: [{ id: ids[0] }], nextCursor: null });
    expect((await s.service.list("teacher-a", { limit: 20, state: "marked" })).items).toEqual([]);
    await expect(
      s.service.list("teacher-a", { limit: 20, cursor: "not-a-cursor" }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

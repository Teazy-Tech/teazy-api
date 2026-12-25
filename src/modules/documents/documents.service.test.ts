import { describe, expect, it, vi } from "vitest";
import {
  createDocumentsService,
  createSecondReader,
  type DocumentsServiceDeps,
} from "./documents.service.js";

type Gateway = DocumentsServiceDeps["gateway"];

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

/** A minimal PDF with `pages` page objects and one page tree. */
function pdfWithPages(pages: number): Uint8Array {
  const objects = Array.from(
    { length: pages },
    (_, i) => `${i + 3} 0 obj << /Type /Page >> endobj`,
  );
  return new TextEncoder().encode(
    `%PDF-1.7\n2 0 obj << /Type /Pages /Count ${pages} >> endobj\n${objects.join("\n")}\n%%EOF`,
  );
}

/** A gateway that answers with `reply`, or throws it when it is an Error. */
function fakeGateway(reply: string | Error) {
  const generate = vi.fn<Gateway["generate"]>(async (task) => {
    if (reply instanceof Error) throw reply;
    return {
      text: reply,
      task,
      provider: "gemini",
      model: "gemini-2.5-flash",
      usedFallback: false,
      failures: [],
      cached: false,
    };
  });
  return { generate };
}

function setup(reply: string | Error) {
  const gateway = fakeGateway(reply);
  return { service: createDocumentsService({ gateway }), gateway };
}

describe("documents service: readDocument", () => {
  it("returns a ready document for a readable upload", async () => {
    const { service } = setup("  Synthetic essay about rivers.  ");
    const result = await service.readDocument("user-a", { bytes: JPEG, mimeType: "image/jpg" });

    expect(result).toEqual({
      ok: true,
      value: {
        status: "ready",
        text: "Synthetic essay about rivers.",
        mimeType: "image/jpeg",
        characters: 29,
        pageCount: 1,
      },
    });
  });

  it("asks the OCR task with the encoded file, the user and the prompt version", async () => {
    const { service, gateway } = setup("Some text");
    const controller = new AbortController();
    await service.readDocument(
      "user-a",
      { bytes: JPEG, mimeType: "image/jpeg" },
      { signal: controller.signal },
    );

    expect(gateway.generate).toHaveBeenCalledTimes(1);
    const [task, request, options] = gateway.generate.mock.calls[0]!;
    expect(task).toBe("ocr-handwriting");
    expect(options).toEqual({ promptVersion: "v1", userId: "user-a", signal: controller.signal });
    expect(request.messages[1]?.content).toContainEqual({
      type: "inline",
      mimeType: "image/jpeg",
      dataBase64: Buffer.from(JPEG).toString("base64"),
    });
  });

  it("returns UNREADABLE_UPLOAD, never a ready document, when the model cannot read it", async () => {
    const { service } = setup("[UNREADABLE]");
    const result = await service.readDocument("user-a", { bytes: JPEG, mimeType: "image/jpeg" });

    if (result.ok) throw new Error("expected UNREADABLE_UPLOAD");
    expect(result.error.code).toBe("UNREADABLE_UPLOAD");
    expect(result.error.status).toBe(422);
    expect(result.error.details).toEqual({ reason: "NO_READABLE_TEXT" });
  });

  it("returns UNREADABLE_UPLOAD for a blank reply", async () => {
    const { service } = setup("   ");
    const result = await service.readDocument("user-a", { bytes: JPEG, mimeType: "image/jpeg" });
    expect(!result.ok && result.error.code).toBe("UNREADABLE_UPLOAD");
  });

  it("returns UNREADABLE_UPLOAD for an empty file without calling a model", async () => {
    const { service, gateway } = setup("text");
    const result = await service.readDocument("user-a", {
      bytes: new Uint8Array(),
      mimeType: "image/png",
    });

    expect(!result.ok && result.error.code).toBe("UNREADABLE_UPLOAD");
    expect(!result.ok && result.error.details).toEqual({ reason: "EMPTY_FILE" });
    expect(gateway.generate).not.toHaveBeenCalled();
  });

  it("returns UNREADABLE_UPLOAD for damaged content without calling a model", async () => {
    const { service, gateway } = setup("text");
    const result = await service.readDocument("user-a", {
      bytes: new TextEncoder().encode("renamed text file"),
      mimeType: "application/pdf",
    });

    expect(!result.ok && result.error.code).toBe("UNREADABLE_UPLOAD");
    expect(!result.ok && result.error.details).toEqual({ reason: "UNRECOGNISED_CONTENT" });
    expect(gateway.generate).not.toHaveBeenCalled();
  });

  it("returns VALIDATION_FAILED for a type outside the allowlist", async () => {
    const { service, gateway } = setup("text");
    const result = await service.readDocument("user-a", { bytes: JPEG, mimeType: "image/gif" });

    expect(!result.ok && result.error.code).toBe("VALIDATION_FAILED");
    expect(!result.ok && result.error.details).toEqual({
      fields: { file: ["Upload a JPEG, PNG, WebP, HEIC or PDF file."] },
    });
    expect(gateway.generate).not.toHaveBeenCalled();
  });

  it("returns PROVIDER_UNAVAILABLE when the gateway fails, without its message", async () => {
    const { service } = setup(new Error("every model for ocr-handwriting failed"));
    const result = await service.readDocument("user-a", { bytes: JPEG, mimeType: "image/jpeg" });

    expect(!result.ok && result.error.code).toBe("PROVIDER_UNAVAILABLE");
    expect(!result.ok && result.error.message).not.toContain("ocr-handwriting");
  });

  it("returns the page count of a PDF", async () => {
    const { service } = setup("Page one.\n\nPage two.");
    const result = await service.readDocument("user-a", {
      bytes: pdfWithPages(2),
      mimeType: "application/pdf",
    });

    expect(result.ok && result.value.pageCount).toBe(2);
    expect(result.ok && result.value.mimeType).toBe("application/pdf");
  });

  it("returns a null page count when the PDF does not show its pages", async () => {
    const { service } = setup("Some text");
    const bytes = new TextEncoder().encode("%PDF-1.7\n1 0 obj << /Type /ObjStm >> endobj\n%%EOF");
    const result = await service.readDocument("user-a", { bytes, mimeType: "application/pdf" });

    expect(result.ok && result.value.pageCount).toBeNull();
  });

  it("accepts a PDF of exactly 20 pages", async () => {
    const { service, gateway } = setup("Some text");
    const result = await service.readDocument("user-a", {
      bytes: pdfWithPages(20),
      mimeType: "application/pdf",
    });

    expect(result.ok).toBe(true);
    expect(gateway.generate).toHaveBeenCalledTimes(1);
  });

  it("returns VALIDATION_FAILED for a PDF over 20 pages without calling a model", async () => {
    const { service, gateway } = setup("Some text");
    const result = await service.readDocument("user-a", {
      bytes: pdfWithPages(21),
      mimeType: "application/pdf",
    });

    expect(!result.ok && result.error.code).toBe("VALIDATION_FAILED");
    expect(!result.ok && result.error.details).toEqual({
      fields: {
        file: ["A PDF can have at most 20 pages. Split it, or upload the pages as photos."],
      },
    });
    expect(gateway.generate).not.toHaveBeenCalled();
  });
});

describe("second reader: readSecondReading", () => {
  it("reads the page with its own task and prompt version", async () => {
    const gateway = fakeGateway("  def f(x):\n      return x  ");
    const reader = createSecondReader({ gateway });
    const text = await reader.readSecondReading("user-a", { bytes: JPEG, mimeType: "image/jpeg" });

    expect(text).toBe("def f(x):\n      return x");
    const [task, request, options] = gateway.generate.mock.calls[0]!;
    expect(task).toBe("ocr-second-reading");
    expect(options).toMatchObject({ promptVersion: "v1", userId: "user-a" });
    expect(JSON.stringify(request.messages[0])).toContain("indentation");
  });

  it("returns null, never an error, when the call fails or nothing is readable", async () => {
    const failing = createSecondReader({ gateway: fakeGateway(new Error("down")) });
    const unreadable = createSecondReader({ gateway: fakeGateway("[UNREADABLE]") });
    const upload = { bytes: JPEG, mimeType: "image/jpeg" };

    await expect(failing.readSecondReading("user-a", upload)).resolves.toBeNull();
    await expect(unreadable.readSecondReading("user-a", upload)).resolves.toBeNull();
  });

  it("returns null for a file that fails the checks, without calling a model", async () => {
    const gateway = fakeGateway("text");
    const reader = createSecondReader({ gateway });
    await expect(
      reader.readSecondReading("user-a", { bytes: new Uint8Array(), mimeType: "image/jpeg" }),
    ).resolves.toBeNull();
    expect(gateway.generate).not.toHaveBeenCalled();
  });
});

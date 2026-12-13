import { describe, expect, it } from "vitest";
import { createMemoryCallStore } from "./decorators/stores.js";
import { AiError } from "./errors.js";
import { createAiGateway } from "./gateway.js";
import { buildOcrRequest, OCR_PROMPT_VERSION, ocrMediaPart, readOcrText } from "./ocr.js";
import { createFakeProvider } from "./providers/fake.js";

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const instantRetry = { extraAttempts: 0, baseDelayMs: 0, sleep: async () => undefined };

function ocrRequest() {
  const media = ocrMediaPart(JPEG, "image/jpeg");
  if (!media.ok) throw new Error("expected a JPEG part");
  return buildOcrRequest(media.part);
}

describe("ocr-handwriting through the gateway", () => {
  it("falls back to OpenAI with the same document part and meters one row", async () => {
    const meter = createMemoryCallStore();
    const gemini = createFakeProvider("gemini", [
      new AiError("UNAVAILABLE", "down", { status: 503 }),
    ]);
    const openai = createFakeProvider("openai", ["Synthetic handwriting"]);
    const gateway = createAiGateway({ providers: { gemini, openai }, meter, retry: instantRetry });

    const result = await gateway.generate("ocr-handwriting", ocrRequest(), {
      promptVersion: OCR_PROMPT_VERSION,
      userId: "user-a",
    });

    expect(readOcrText(result.text)).toEqual({ readable: true, text: "Synthetic handwriting" });
    expect(result.usedFallback).toBe(true);
    expect(openai.calls[0]?.messages).toEqual(gemini.calls[0]?.messages);
    const rows = await meter.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      task: "ocr-handwriting",
      userId: "user-a",
      promptVersion: "v1",
    });
    expect(JSON.stringify(rows)).not.toContain("Synthetic handwriting");
  });
});

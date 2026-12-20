import { describe, expect, it } from "vitest";
import { imageSize, MIN_SHORT_SIDE_PX, photoQualityFlags } from "./assessments.photo.js";

function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(24);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}

function jpeg(width: number, height: number): Uint8Array {
  // SOI, an APP0 segment of length 16, then SOF0 with the size.
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...new Array<number>(14).fill(0)];
  const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff];
  return Uint8Array.from([0xff, 0xd8, ...app0, ...sof0, 0, 0, 0, 0]);
}

function webpVp8x(width: number, height: number): Uint8Array {
  const b = new Uint8Array(30);
  b.set(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8X"));
  const w = width - 1;
  const h = height - 1;
  b.set(
    [w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff],
    24,
  );
  return b;
}

describe("imageSize", () => {
  it("reads PNG, JPEG and WebP headers", () => {
    expect(imageSize(png(1200, 1600), "image/png")).toEqual({ width: 1200, height: 1600 });
    expect(imageSize(jpeg(640, 480), "image/jpeg")).toEqual({ width: 640, height: 480 });
    expect(imageSize(webpVp8x(3000, 4000), "image/webp")).toEqual({ width: 3000, height: 4000 });
  });

  it("returns undefined for PDFs and unknown bytes", () => {
    expect(imageSize(new Uint8Array(40), "application/pdf")).toBeUndefined();
    expect(imageSize(new Uint8Array(4), "image/png")).toBeUndefined();
  });
});

describe("photoQualityFlags", () => {
  it("flags a photo whose short side is under the minimum", () => {
    const flags = photoQualityFlags(3, { width: 640, height: 480 });
    expect(flags).toEqual([
      expect.objectContaining({ kind: "photo_quality", source: "photo", page: 3 }),
    ]);
  });

  it("passes a large enough photo and an unknown size", () => {
    expect(photoQualityFlags(1, { width: MIN_SHORT_SIDE_PX, height: 2000 })).toEqual([]);
    expect(photoQualityFlags(1, undefined)).toEqual([]);
  });
});

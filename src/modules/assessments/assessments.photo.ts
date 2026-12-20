import type { ReviewFlag } from "./assessments.flags.js";

/**
 * Upload-time photo check (marker spec §1, "photo quality"). Reads the image
 * size from the file header, with no image library, and flags pages too small
 * for handwriting to be read reliably. Blur and lighting need the pixels and
 * a decoding library, which the repo doesn't have yet.
 */

/** Shortest side, in pixels, below which a page photo is flagged. A starting value to tune on real scripts. */
export const MIN_SHORT_SIDE_PX = 1000;

export interface ImageSize {
  width: number;
  height: number;
}

const u16be = (b: Uint8Array, i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u16le = (b: Uint8Array, i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
const u24le = (b: Uint8Array, i: number) => u16le(b, i) | ((b[i + 2] ?? 0) << 16);
const u32be = (b: Uint8Array, i: number) => u16be(b, i) * 0x10000 + u16be(b, i + 2);

function pngSize(b: Uint8Array): ImageSize | undefined {
  if (b.length < 24) return undefined;
  return { width: u32be(b, 16), height: u32be(b, 20) };
}

function jpegSize(b: Uint8Array): ImageSize | undefined {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1]!;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) return { height: u16be(b, i + 5), width: u16be(b, i + 7) };
    i += 2 + u16be(b, i + 2);
  }
  return undefined;
}

function webpSize(b: Uint8Array): ImageSize | undefined {
  if (b.length < 30) return undefined;
  const chunk = String.fromCharCode(...b.subarray(12, 16));
  if (chunk === "VP8X") return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  if (chunk === "VP8 ") return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  if (chunk === "VP8L") {
    const bits = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  return undefined;
}

/** The image's size from its header, or undefined for PDFs, HEIC and anything unrecognised. */
export function imageSize(bytes: Uint8Array, mimeType: string): ImageSize | undefined {
  switch (mimeType) {
    case "image/png":
      return pngSize(bytes);
    case "image/jpeg":
      return jpegSize(bytes);
    case "image/webp":
      return webpSize(bytes);
    default:
      return undefined;
  }
}

export function photoQualityFlags(page: number, size: ImageSize | undefined): ReviewFlag[] {
  if (size === undefined) return [];
  const shortSide = Math.min(size.width, size.height);
  if (shortSide >= MIN_SHORT_SIDE_PX) return [];
  return [
    {
      kind: "photo_quality",
      source: "photo",
      page,
      question: null,
      excerpt: null,
      reason: `This photo is ${size.width} by ${size.height} pixels, which may be too small to read handwriting reliably. A closer or sharper photo may help.`,
    },
  ];
}

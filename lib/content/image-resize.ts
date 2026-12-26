// Browser-only image resize helper (AC11).
// No imports from server modules — this file is intentionally pure (no secrets, no DB).
// Called by the editor upload hook before getImageUploadLink (S-055).

import { maxBytesForWidth } from "@/lib/media/variantCaps";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type AllowedType = (typeof ALLOWED_TYPES)[number];

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB (AC11, EC6)
const MAX_PIXELS = 6000;                // 6000 px in either dimension (AC11, EC6)
const TARGET_WIDTHS = [480, 1200];      // Design widths (content design 14.1, N6c)
// First step is the normal quality; the lower ones are only for images over the size cap.
const QUALITY_STEPS = [0.85, 0.75, 0.65, 0.55, 0.45];

export type ResizedVariant = {
  blob: Blob;
  width: number;
  height: number;
  mimeType: AllowedType;
};

/**
 * Resizes a File to WebP copies at the target widths and returns them.
 * Never returns the full-size original (AC11).
 * Encodes JPEG instead when the browser cannot produce WebP (EC5).
 * Lowers the quality until each copy is within its size cap.
 * Throws on type, size, or dimension violations, or when a copy cannot fit its cap.
 */
export async function resizeImage(file: File): Promise<ResizedVariant[]> {
  // Type check (AC11)
  if (!(ALLOWED_TYPES as readonly string[]).includes(file.type)) {
    throw new Error(`Unsupported file type: ${file.type}`);
  }

  // Size check (AC11)
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`File exceeds 5 MB limit (${file.size} bytes)`);
  }

  // Decode and check pixel dimensions (EC6)
  const bitmap = await createImageBitmap(file);
  const origWidth = bitmap.width;
  const origHeight = bitmap.height;

  if (origWidth > MAX_PIXELS || origHeight > MAX_PIXELS) {
    bitmap.close();
    throw new Error(
      `Image dimensions ${origWidth}×${origHeight} exceed the 6000 px limit`
    );
  }

  // Determine which widths to produce (never enlarge, never return original)
  const widthsToProduce = TARGET_WIDTHS.filter((w) => w < origWidth);
  // If the image is narrower than the smallest target, produce one copy at original width
  if (widthsToProduce.length === 0) {
    widthsToProduce.push(origWidth);
  }

  const results: ResizedVariant[] = [];

  try {
    for (const targetW of widthsToProduce) {
      const scale = targetW / origWidth;
      const targetH = Math.round(origHeight * scale);

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;

      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D context unavailable");
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);

      let mimeType: AllowedType = "image/webp";
      let blob = await _toBlob(canvas, mimeType, QUALITY_STEPS[0]!);
      // A browser without WebP support silently returns PNG, which is usually over the cap
      if (blob.type !== mimeType) {
        mimeType = "image/jpeg";
        // JPEG has no transparency: paint white, then the image again on top
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
        blob = await _toBlob(canvas, mimeType, QUALITY_STEPS[0]!);
      }

      const maxBytes = maxBytesForWidth(targetW);
      for (const quality of QUALITY_STEPS.slice(1)) {
        if (blob.size <= maxBytes) break;
        blob = await _toBlob(canvas, mimeType, quality);
      }
      if (blob.size > maxBytes) {
        throw new Error(
          `Image is too detailed to fit the ${maxBytes / 1024} KB limit at ${targetW} px wide`
        );
      }

      results.push({ blob, width: targetW, height: targetH, mimeType });
    }
  } finally {
    bitmap.close();
  }

  return results;
}

function _toBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas toBlob returned null"))),
      type,
      quality
    );
  });
}

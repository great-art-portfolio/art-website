import { isNoop, outputSize, warp, type PhotoFix } from "./photo-fix";

/** Keep zoom detail in the upload. Normal pages still use smaller variants. */
export const MAX_SIDE = 4000;
export const JPEG_QUALITY = 0.85;

/**
 * Output-size math for drawPrepared, kept pure so rotation and downscaling
 * can be unit-tested without a DOM.
 */
export function scaleFor(
  naturalWidth: number,
  naturalHeight: number,
  rotationDeg: 0 | 90 | 180 | 270,
  maxSide = MAX_SIDE,
): { width: number; height: number } {
  const rotated = rotationDeg === 90 || rotationDeg === 270;
  const srcW = rotated ? naturalHeight : naturalWidth;
  const srcH = rotated ? naturalWidth : naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  return { width: Math.round(srcW * scale), height: Math.round(srcH * scale) };
}

type Surface = HTMLCanvasElement | OffscreenCanvas;
export interface PhotoJob {
  rotation: 0 | 90 | 180 | 270;
  fix: PhotoFix | null;
  dims: { widthIn: number | null; heightIn: number | null };
}

/** Use the same colour space for drawing, pixel reads and corrected
 * pixels. Some browsers ignore the request and use sRGB throughout. */
export function photoContext(canvas: Surface) {
  let ctx;
  try {
    ctx = canvas.getContext("2d", { colorSpace: "display-p3" });
  } catch {
    // Older engines may reject an unknown colour space.
  }
  ctx ??= canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser");
  return ctx;
}

export function readPixels(canvas: Surface) {
  const ctx = photoContext(canvas);
  return ctx.getImageData(0, 0, canvas.width, canvas.height, {
    colorSpace:
      "getContextAttributes" in ctx
        ? (ctx.getContextAttributes().colorSpace ?? "srgb")
        : "display-p3",
  });
}

export function drawPrepared<T extends Surface>(
  img: HTMLImageElement | ImageBitmap,
  rotationDeg: PhotoJob["rotation"],
  maxSide: number,
  make: () => T,
) {
  const { width, height } = scaleFor(
    "naturalWidth" in img ? img.naturalWidth : img.width,
    "naturalHeight" in img ? img.naturalHeight : img.height,
    rotationDeg,
    maxSide,
  );
  const canvas = make();
  canvas.width = width;
  canvas.height = height;
  const ctx = photoContext(canvas);
  ctx.translate(width / 2, height / 2);
  ctx.rotate((rotationDeg * Math.PI) / 180);
  const drawW = rotationDeg % 180 === 0 ? width : height;
  const drawH = rotationDeg % 180 === 0 ? height : width;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  return canvas;
}

/** Worker and main-thread fallback share the exact same transform. */
export function renderPhoto<T extends Surface>(
  img: HTMLImageElement | ImageBitmap,
  { rotation, fix, dims }: PhotoJob,
  make: () => T,
) {
  const canvas = drawPrepared(img, rotation, MAX_SIDE, make);
  if (!fix || isNoop(fix)) return canvas;
  const pixels = readPixels(canvas);
  canvas.width = 0;
  const { width, height } = outputSize(
    fix.quad,
    pixels.width,
    pixels.height,
    MAX_SIDE,
    dims,
  );
  const out = warp(pixels, fix.quad, width, height, fix.tone);
  canvas.width = width;
  canvas.height = height;
  photoContext(canvas).putImageData(
    new ImageData(out, width, height, { colorSpace: pixels.colorSpace }),
    0,
    0,
  );
  return canvas;
}
